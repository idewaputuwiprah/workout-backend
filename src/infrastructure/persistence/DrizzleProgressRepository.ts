import { neon } from "@neondatabase/serverless";
import { and, eq, sql } from "drizzle-orm";
import { drizzle } from "drizzle-orm/neon-http";
import type { ProgressRepository } from "../../domain/port/ProgressRepository.ts";
import { dayProgress } from "./schema.ts";

export class DrizzleProgressRepository implements ProgressRepository {
  readonly storage = "postgres" as const;
  private readonly db: ReturnType<typeof drizzle>;

  constructor(databaseUrl: string) {
    const client = neon(databaseUrl);
    this.db = drizzle(client);
  }

  async completedDayIds(deviceId: string, weekStart: string): Promise<string[]> {
    const rows = await this.db
      .select({ dayId: dayProgress.dayId })
      .from(dayProgress)
      .where(
        and(
          eq(dayProgress.deviceId, deviceId),
          eq(dayProgress.weekStart, weekStart),
          eq(dayProgress.completed, true),
        ),
      );
    return rows.map((r) => r.dayId);
  }

  async setCompleted(
    deviceId: string,
    weekStart: string,
    dayId: string,
    completed: boolean,
  ): Promise<void> {
    await this.db
      .insert(dayProgress)
      .values({ deviceId, weekStart, dayId, completed })
      .onConflictDoUpdate({
        target: [dayProgress.deviceId, dayProgress.weekStart, dayProgress.dayId],
        set: { completed, updatedAt: new Date() },
      });
  }

  async clearWeek(deviceId: string, weekStart: string): Promise<void> {
    await this.db
      .delete(dayProgress)
      .where(and(eq(dayProgress.deviceId, deviceId), eq(dayProgress.weekStart, weekStart)));
  }

  async ping(): Promise<void> {
    await this.db.execute(sql`select 1`);
  }
}
