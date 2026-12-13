import { Hono } from "hono";
import {
  clearWeekProgress,
  getPlans,
  getWeekProgress,
  setDayCompletion,
} from "../../application/workoutService.ts";
import type { ProgressRepository } from "../../domain/port/ProgressRepository.ts";
import {
  ApiError,
  parsePutProgressBody,
  requireDeviceId,
  requireKnownDayId,
  requireWeekStart,
} from "../validation.ts";

export function createWorkoutRoutes(repo: ProgressRepository): Hono {
  const routes = new Hono();

  routes.get("/health", async (c) => {
    if (repo.storage === "postgres") {
      try {
        await repo.ping();
      } catch {
        return c.json({ status: "degraded", storage: "postgres", db: "down" }, 503);
      }
    }
    return c.json({ status: "ok", storage: repo.storage }, 200);
  });

  routes.get("/api/v1/plans", (c) => {
    return c.json({ plans: getPlans() }, 200);
  });

  routes.get("/api/v1/progress", async (c) => {
    const deviceId = requireDeviceId(c.req.header("X-Device-Id"));
    const weekStart = requireWeekStart(c.req.query("weekStart"), { enforceWindow: true });
    const progress = await getWeekProgress(repo)(deviceId, weekStart);
    return c.json(progress, 200);
  });

  routes.put("/api/v1/progress/:dayId", async (c) => {
    const deviceId = requireDeviceId(c.req.header("X-Device-Id"));
    const dayId = requireKnownDayId(c.req.param("dayId"));

    let rawBody: unknown;
    try {
      rawBody = await c.req.json();
    } catch {
      throw new ApiError(400, "INVALID_BODY", "Body must be valid JSON");
    }

    const { weekStart, completed } = parsePutProgressBody(rawBody);
    await setDayCompletion(repo)(deviceId, weekStart, dayId, completed);
    return c.json({ weekStart, dayId, completed }, 200);
  });

  routes.delete("/api/v1/progress", async (c) => {
    const deviceId = requireDeviceId(c.req.header("X-Device-Id"));
    const weekStart = requireWeekStart(c.req.query("weekStart"), { enforceWindow: false });
    await clearWeekProgress(repo)(deviceId, weekStart);
    return c.json({ weekStart }, 200);
  });

  return routes;
}
