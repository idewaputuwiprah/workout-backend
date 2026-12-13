import { describe, expect, it } from "vitest";
import { createApp } from "../src/createApp.ts";
import { mondayOfToday } from "../src/domain/model/week.ts";
import type { ProgressRepository } from "../src/domain/port/ProgressRepository.ts";
import { InMemoryProgressRepository } from "../src/infrastructure/persistence/InMemoryProgressRepository.ts";

const DEVICE_A = "device_alpha_123456";
const DEVICE_B = "device_bravo_123456";

function addDaysIso(isoDate: string, days: number): string {
  const ms = Date.parse(`${isoDate}T00:00:00Z`) + days * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

function makeApp() {
  return createApp({ repo: new InMemoryProgressRepository() });
}

describe("workout-backend HTTP routes", () => {
  it("T1: GET /health returns 200 ok in memory, and 503 degraded when postgres ping rejects", async () => {
    const app = makeApp();
    const res = await app.request("/health");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ status: "ok", storage: "memory" });

    const failingRepo: ProgressRepository = {
      storage: "postgres",
      async completedDayIds() {
        return [];
      },
      async setCompleted() {},
      async clearWeek() {},
      async ping() {
        throw new Error("connection refused");
      },
    };
    const degradedApp = createApp({ repo: failingRepo });
    const degradedRes = await degradedApp.request("/health");
    expect(degradedRes.status).toBe(503);
    expect(await degradedRes.json()).toEqual({
      status: "degraded",
      storage: "postgres",
      db: "down",
    });
  });

  it("T2: GET /api/v1/plans returns 2 plans x 7 days with exact labels", async () => {
    const app = makeApp();
    const res = await app.request("/api/v1/plans");
    expect(res.status).toBe(200);
    const body = (await res.json()) as {
      plans: Array<{ id: string; label: string; days: unknown[] }>;
    };
    expect(body.plans).toHaveLength(2);
    expect(body.plans[0]?.label).toBe("Plan A: Rabu Tanpa Lari (Hujan)");
    expect(body.plans[0]?.days).toHaveLength(7);
    expect(body.plans[1]?.label).toBe("Plan B: Rabu Jadi Lari (Cerah)");
    expect(body.plans[1]?.days).toHaveLength(7);
  });

  it("T4: GET progress for fresh device returns empty completedDayIds", async () => {
    const app = makeApp();
    const weekStart = mondayOfToday();
    const res = await app.request(`/api/v1/progress?weekStart=${weekStart}`, {
      headers: { "X-Device-Id": DEVICE_A },
    });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ weekStart, completedDayIds: [] });
  });

  it("T5: PUT true then GET contains the dayId", async () => {
    const app = makeApp();
    const weekStart = mondayOfToday();
    const putRes = await app.request("/api/v1/progress/a-senin", {
      method: "PUT",
      headers: { "X-Device-Id": DEVICE_A, "Content-Type": "application/json" },
      body: JSON.stringify({ weekStart, completed: true }),
    });
    expect(putRes.status).toBe(200);
    expect(await putRes.json()).toEqual({ weekStart, dayId: "a-senin", completed: true });

    const getRes = await app.request(`/api/v1/progress?weekStart=${weekStart}`, {
      headers: { "X-Device-Id": DEVICE_A },
    });
    expect(getRes.status).toBe(200);
    expect(await getRes.json()).toEqual({ weekStart, completedDayIds: ["a-senin"] });
  });

  it("T6: PUT true twice leaves exactly one entry", async () => {
    const app = makeApp();
    const weekStart = mondayOfToday();
    for (let i = 0; i < 2; i++) {
      const res = await app.request("/api/v1/progress/a-senin", {
        method: "PUT",
        headers: { "X-Device-Id": DEVICE_A, "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart, completed: true }),
      });
      expect(res.status).toBe(200);
    }
    const getRes = await app.request(`/api/v1/progress?weekStart=${weekStart}`, {
      headers: { "X-Device-Id": DEVICE_A },
    });
    const body = (await getRes.json()) as { completedDayIds: string[] };
    expect(body.completedDayIds).toEqual(["a-senin"]);
  });

  it("T7: PUT true then false omits dayId on GET", async () => {
    const app = makeApp();
    const weekStart = mondayOfToday();
    await app.request("/api/v1/progress/a-senin", {
      method: "PUT",
      headers: { "X-Device-Id": DEVICE_A, "Content-Type": "application/json" },
      body: JSON.stringify({ weekStart, completed: true }),
    });
    const uncheckRes = await app.request("/api/v1/progress/a-senin", {
      method: "PUT",
      headers: { "X-Device-Id": DEVICE_A, "Content-Type": "application/json" },
      body: JSON.stringify({ weekStart, completed: false }),
    });
    expect(uncheckRes.status).toBe(200);
    expect(await uncheckRes.json()).toEqual({ weekStart, dayId: "a-senin", completed: false });

    const getRes = await app.request(`/api/v1/progress?weekStart=${weekStart}`, {
      headers: { "X-Device-Id": DEVICE_A },
    });
    expect(await getRes.json()).toEqual({ weekStart, completedDayIds: [] });
  });

  it("T8: Device isolation", async () => {
    const app = makeApp();
    const weekStart = mondayOfToday();
    await app.request("/api/v1/progress/a-senin", {
      method: "PUT",
      headers: { "X-Device-Id": DEVICE_A, "Content-Type": "application/json" },
      body: JSON.stringify({ weekStart, completed: true }),
    });
    const getB = await app.request(`/api/v1/progress?weekStart=${weekStart}`, {
      headers: { "X-Device-Id": DEVICE_B },
    });
    expect(getB.status).toBe(200);
    expect(await getB.json()).toEqual({ weekStart, completedDayIds: [] });
  });

  it("T9: Week isolation", async () => {
    const app = makeApp();
    const thisWeek = mondayOfToday();
    const lastWeek = addDaysIso(thisWeek, -7);

    await app.request("/api/v1/progress/a-senin", {
      method: "PUT",
      headers: { "X-Device-Id": DEVICE_A, "Content-Type": "application/json" },
      body: JSON.stringify({ weekStart: thisWeek, completed: true }),
    });

    const getLast = await app.request(`/api/v1/progress?weekStart=${lastWeek}`, {
      headers: { "X-Device-Id": DEVICE_A },
    });
    expect(getLast.status).toBe(200);
    expect(await getLast.json()).toEqual({ weekStart: lastWeek, completedDayIds: [] });
  });

  it("T10: Missing or malformed X-Device-Id returns 400 INVALID_DEVICE_ID and writes nothing", async () => {
    const repo = new InMemoryProgressRepository();
    const app = createApp({ repo });
    const weekStart = mondayOfToday();

    const missing = await app.request(`/api/v1/progress?weekStart=${weekStart}`);
    expect(missing.status).toBe(400);
    expect(((await missing.json()) as { error: { code: string } }).error.code).toBe(
      "INVALID_DEVICE_ID",
    );

    const shortPut = await app.request("/api/v1/progress/a-senin", {
      method: "PUT",
      headers: { "X-Device-Id": "too-short", "Content-Type": "application/json" },
      body: JSON.stringify({ weekStart, completed: true }),
    });
    expect(shortPut.status).toBe(400);
    expect(((await shortPut.json()) as { error: { code: string } }).error.code).toBe(
      "INVALID_DEVICE_ID",
    );
    expect(await repo.completedDayIds("too-short", weekStart)).toEqual([]);
  });

  it("T11: Invalid and out-of-window weekStart values return 400 INVALID_WEEK_START", async () => {
    const app = makeApp();
    const thisMonday = mondayOfToday();
    const badDates = [
      "2026-12-08", // Tuesday
      "2026-02-30", // rolls over to Monday
      "2026-13-01", // invalid month
      addDaysIso(thisMonday, -63), // before window
      addDaysIso(thisMonday, 21), // after window
    ];

    for (const bad of badDates) {
      const getRes = await app.request(`/api/v1/progress?weekStart=${bad}`, {
        headers: { "X-Device-Id": DEVICE_A },
      });
      expect(getRes.status).toBe(400);
      expect(((await getRes.json()) as { error: { code: string } }).error.code).toBe(
        "INVALID_WEEK_START",
      );
    }

    for (const outOfWindow of [addDaysIso(thisMonday, -63), addDaysIso(thisMonday, 21)]) {
      const putRes = await app.request("/api/v1/progress/a-senin", {
        method: "PUT",
        headers: { "X-Device-Id": DEVICE_A, "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart: outOfWindow, completed: true }),
      });
      expect(putRes.status).toBe(400);
      expect(((await putRes.json()) as { error: { code: string } }).error.code).toBe(
        "INVALID_WEEK_START",
      );
    }
  });

  it("T12: PUT /api/v1/progress/a-foo returns 400 UNKNOWN_DAY", async () => {
    const app = makeApp();
    const res = await app.request("/api/v1/progress/a-foo", {
      method: "PUT",
      headers: { "X-Device-Id": DEVICE_A, "Content-Type": "application/json" },
      body: JSON.stringify({ weekStart: mondayOfToday(), completed: true }),
    });
    expect(res.status).toBe(400);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe("UNKNOWN_DAY");
  });

  it("T13: PUT with wrong field type or unparsable JSON returns 400 INVALID_BODY", async () => {
    const app = makeApp();
    const wrongType = await app.request("/api/v1/progress/a-senin", {
      method: "PUT",
      headers: { "X-Device-Id": DEVICE_A, "Content-Type": "application/json" },
      body: JSON.stringify({ weekStart: mondayOfToday(), completed: "yes" }),
    });
    expect(wrongType.status).toBe(400);
    expect(((await wrongType.json()) as { error: { code: string } }).error.code).toBe(
      "INVALID_BODY",
    );

    const badJson = await app.request("/api/v1/progress/a-senin", {
      method: "PUT",
      headers: { "X-Device-Id": DEVICE_A, "Content-Type": "application/json" },
      body: "{",
    });
    expect(badJson.status).toBe(400);
    expect(((await badJson.json()) as { error: { code: string } }).error.code).toBe("INVALID_BODY");
  });

  it("T14: DELETE clears only the requesting device's week", async () => {
    const app = makeApp();
    const weekStart = mondayOfToday();

    await app.request("/api/v1/progress/a-senin", {
      method: "PUT",
      headers: { "X-Device-Id": DEVICE_A, "Content-Type": "application/json" },
      body: JSON.stringify({ weekStart, completed: true }),
    });
    await app.request("/api/v1/progress/b-rabu", {
      method: "PUT",
      headers: { "X-Device-Id": DEVICE_B, "Content-Type": "application/json" },
      body: JSON.stringify({ weekStart, completed: true }),
    });

    const delRes = await app.request(`/api/v1/progress?weekStart=${weekStart}`, {
      method: "DELETE",
      headers: { "X-Device-Id": DEVICE_A },
    });
    expect(delRes.status).toBe(200);
    expect(await delRes.json()).toEqual({ weekStart });

    const getA = await app.request(`/api/v1/progress?weekStart=${weekStart}`, {
      headers: { "X-Device-Id": DEVICE_A },
    });
    expect(await getA.json()).toEqual({ weekStart, completedDayIds: [] });

    const getB = await app.request(`/api/v1/progress?weekStart=${weekStart}`, {
      headers: { "X-Device-Id": DEVICE_B },
    });
    expect(await getB.json()).toEqual({ weekStart, completedDayIds: ["b-rabu"] });
  });

  it("T15: Unknown path returns 404 NOT_FOUND in standard error envelope", async () => {
    const app = makeApp();
    const res = await app.request("/api/v1/does-not-exist");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({
      error: { code: "NOT_FOUND", message: "Route not found" },
    });
  });
});
