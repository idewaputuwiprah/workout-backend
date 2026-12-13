import type { ContentfulStatusCode } from "hono/utils/http-status";
import { knownDayIds } from "../domain/content/workoutProgram.ts";
import { isIsoMonday, isWithinProgressWindow } from "../domain/model/week.ts";

export type ErrorCode =
  | "INVALID_DEVICE_ID"
  | "INVALID_WEEK_START"
  | "UNKNOWN_DAY"
  | "INVALID_BODY"
  | "NOT_FOUND"
  | "INTERNAL";

export class ApiError extends Error {
  readonly status: ContentfulStatusCode;
  readonly code: ErrorCode;

  constructor(status: ContentfulStatusCode, code: ErrorCode, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const DEVICE_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;

export function requireDeviceId(raw: string | undefined): string {
  if (!raw || !DEVICE_ID_RE.test(raw)) {
    throw new ApiError(
      400,
      "INVALID_DEVICE_ID",
      "X-Device-Id header must be 16-64 characters matching [A-Za-z0-9_-]",
    );
  }
  return raw;
}

export function requireWeekStart(
  raw: string | undefined,
  options: { enforceWindow: boolean },
): string {
  if (!raw || !isIsoMonday(raw)) {
    throw new ApiError(400, "INVALID_WEEK_START", "weekStart must be a Monday in YYYY-MM-DD");
  }
  if (options.enforceWindow && !isWithinProgressWindow(raw)) {
    throw new ApiError(
      400,
      "INVALID_WEEK_START",
      "weekStart must be within 56 days before and 14 days after today (UTC)",
    );
  }
  return raw;
}

export function requireKnownDayId(dayId: string): string {
  if (!knownDayIds.has(dayId)) {
    throw new ApiError(400, "UNKNOWN_DAY", `Unknown dayId: ${dayId}`);
  }
  return dayId;
}

export function parsePutProgressBody(raw: unknown): { weekStart: string; completed: boolean } {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
    throw new ApiError(400, "INVALID_BODY", "Body must be a JSON object");
  }
  const obj = raw as Record<string, unknown>;
  if (typeof obj.weekStart !== "string" || typeof obj.completed !== "boolean") {
    throw new ApiError(
      400,
      "INVALID_BODY",
      "Body must contain weekStart (string) and completed (boolean)",
    );
  }
  const weekStart = requireWeekStart(obj.weekStart, { enforceWindow: true });
  return { weekStart, completed: obj.completed };
}
