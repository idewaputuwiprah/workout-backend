import { Hono } from "hono";
import type { ProgressRepository } from "./domain/port/ProgressRepository.ts";
import { createWorkoutRoutes } from "./presentation/routes/workoutRoutes.ts";
import { ApiError } from "./presentation/validation.ts";

export function createApp({ repo }: { repo: ProgressRepository }): Hono {
  const app = new Hono();

  app.route("/", createWorkoutRoutes(repo));

  app.notFound((c) => {
    return c.json({ error: { code: "NOT_FOUND", message: "Route not found" } }, 404);
  });

  app.onError((err, c) => {
    if (err instanceof ApiError) {
      return c.json({ error: { code: err.code, message: err.message } }, err.status);
    }
    console.error(err);
    return c.json({ error: { code: "INTERNAL", message: "Internal server error" } }, 500);
  });

  return app;
}
