import type { ProgressRepository } from "../../domain/port/ProgressRepository.ts";

export class InMemoryProgressRepository implements ProgressRepository {
  readonly storage = "memory" as const;
  private readonly store = new Map<string, Set<string>>();

  private key(deviceId: string, weekStart: string): string {
    return `${deviceId}|${weekStart}`;
  }

  async completedDayIds(deviceId: string, weekStart: string): Promise<string[]> {
    return [...(this.store.get(this.key(deviceId, weekStart)) ?? [])];
  }

  async setCompleted(
    deviceId: string,
    weekStart: string,
    dayId: string,
    completed: boolean,
  ): Promise<void> {
    const k = this.key(deviceId, weekStart);
    let days = this.store.get(k);
    if (completed) {
      if (!days) {
        days = new Set<string>();
        this.store.set(k, days);
      }
      days.add(dayId);
    } else if (days) {
      days.delete(dayId);
      if (days.size === 0) {
        this.store.delete(k);
      }
    }
  }

  async clearWeek(deviceId: string, weekStart: string): Promise<void> {
    this.store.delete(this.key(deviceId, weekStart));
  }

  async ping(): Promise<void> {
    // No-op for in-memory storage.
  }
}
