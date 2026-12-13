import { boolean, date, pgTable, primaryKey, text, timestamp } from "drizzle-orm/pg-core";

export const dayProgress = pgTable(
  "day_progress",
  {
    deviceId: text("device_id").notNull(),
    weekStart: date("week_start", { mode: "string" }).notNull(),
    dayId: text("day_id").notNull(),
    completed: boolean("completed").notNull().default(false),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [primaryKey({ columns: [t.deviceId, t.weekStart, t.dayId] })],
);
