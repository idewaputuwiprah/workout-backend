import { workoutProgram } from "../domain/content/workoutProgram.ts";
import type { WeekProgress, WorkoutPlan } from "../domain/model/workout.ts";
import type { ProgressRepository } from "../domain/port/ProgressRepository.ts";

export const getPlans = (): WorkoutPlan[] => workoutProgram;

export const getWeekProgress =
  (repo: ProgressRepository) =>
  async (deviceId: string, weekStart: string): Promise<WeekProgress> => ({
    weekStart,
    completedDayIds: await repo.completedDayIds(deviceId, weekStart),
  });

export const setDayCompletion =
  (repo: ProgressRepository) =>
  (deviceId: string, weekStart: string, dayId: string, completed: boolean): Promise<void> =>
    repo.setCompleted(deviceId, weekStart, dayId, completed);

export const clearWeekProgress =
  (repo: ProgressRepository) =>
  (deviceId: string, weekStart: string): Promise<void> =>
    repo.clearWeek(deviceId, weekStart);
