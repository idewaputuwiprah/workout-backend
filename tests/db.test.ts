import { neon } from "@neondatabase/serverless";
import { and, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/createApp.ts";
import { mondayOfToday } from "../src/domain/model/week.ts";
import { DrizzleProgressRepository } from "../src/infrastructure/persistence/DrizzleProgressRepository.ts";
import { dayProgress } from "../src/infrastructure/persistence/schema.ts";

const databaseUrl = process.env.DATABASE_URL?.trim();

describe("T16: DrizzleProgressRepository integration", () => {
  it.skipIf(!databaseUrl)("upserts, filters completed=false, and deletes per device+week", async () => {
    const repo = new DrizzleProgressRepository(databaseUrl!);
    const app = createApp({ repo });
    const db = drizzle(neon(databaseUrl!));

    const deviceA = `test_db_a_${Date.now()}`;
    const deviceB = `test_db_b_${Date.now()}`;
    const weekStart = mondayOfToday();

    try {
      const healthRes = await app.request("/health");
      expect(healthRes.status).toBe(200);
      expect(await healthRes.json()).toEqual({ status: "ok", storage: "postgres" });

      // Two identical PUTs leave exactly one row
      for (let i = 0; i < 2; i++) {
        const res = await app.request("/api/v1/progress/a-senin", {
          method: "PUT",
          headers: { "X-Device-Id": deviceA, "Content-Type": "application/json" },
          body: JSON.stringify({ weekStart, completed: true }),
        });
        expect(res.status).toBe(200);
      }

      const rowsAfterTrue = await db
        .select()
        .from(dayProgress)
        .where(and(eq(dayProgress.deviceId, deviceA), eq(dayProgress.weekStart, weekStart)));
      expect(rowsAfterTrue).toHaveLength(1);
      expect(rowsAfterTrue[0]?.completed).toBe(true);

      const getAfterTrue = await app.request(`/api/v1/progress?weekStart=${weekStart}`, {
        headers: { "X-Device-Id": deviceA },
      });
      expect(await getAfterTrue.json()).toEqual({
        weekStart,
        completedDayIds: ["a-senin"],
      });

      // PUT false omits on GET while direct select still shows the row
      const putFalse = await app.request("/api/v1/progress/a-senin", {
        method: "PUT",
        headers: { "X-Device-Id": deviceA, "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart, completed: false }),
      });
      expect(putFalse.status).toBe(200);

      const getAfterFalse = await app.request(`/api/v1/progress?weekStart=${weekStart}`, {
        headers: { "X-Device-Id": deviceA },
      });
      expect(await getAfterFalse.json()).toEqual({ weekStart, completedDayIds: [] });

      const rowsAfterFalse = await db
        .select()
        .from(dayProgress)
        .where(and(eq(dayProgress.deviceId, deviceA), eq(dayProgress.weekStart, weekStart)));
      expect(rowsAfterFalse).toHaveLength(1);
      expect(rowsAfterFalse[0]?.completed).toBe(false);

      // Device B writes, DELETE clears only device A
      await app.request("/api/v1/progress/b-rabu", {
        method: "PUT",
        headers: { "X-Device-Id": deviceB, "Content-Type": "application/json" },
        body: JSON.stringify({ weekStart, completed: true }),
      });

      const delRes = await app.request(`/api/v1/progress?weekStart=${weekStart}`, {
        method: "DELETE",
        headers: { "X-Device-Id": deviceA },
      });
      expect(delRes.status).toBe(200);

      const rowsA = await db
        .select()
        .from(dayProgress)
        .where(and(eq(dayProgress.deviceId, deviceA), eq(dayProgress.weekStart, weekStart)));
      expect(rowsA).toHaveLength(0);

      const rowsB = await db
        .select()
        .from(dayProgress)
        .where(and(eq(dayProgress.deviceId, deviceB), eq(dayProgress.weekStart, weekStart)));
      expect(rowsB).toHaveLength(1);
    } finally {
      await repo.clearWeek(deviceA, weekStart);
      await repo.clearWeek(deviceB, weekStart);
    }
  });
});
