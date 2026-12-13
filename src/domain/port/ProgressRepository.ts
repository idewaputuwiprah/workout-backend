export interface ProgressRepository {
  /** Completed day ids for one device + week. Empty array when none. */
  completedDayIds(deviceId: string, weekStart: string): Promise<string[]>;
  /** Idempotent upsert of one day's flag. */
  setCompleted(
    deviceId: string,
    weekStart: string,
    dayId: string,
    completed: boolean,
  ): Promise<void>;
  /** Deletes every day in the week for one device. */
  clearWeek(deviceId: string, weekStart: string): Promise<void>;
  /** Cheap liveness check for /health: `select 1` on Postgres, no-op in memory. */
  ping(): Promise<void>;
  readonly storage: "postgres" | "memory";
}
