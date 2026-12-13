export type PlanId = "A" | "B";
export type Load = "bodyweight" | "light" | "medium" | "heavy";
export type DayKind = "strength" | "run" | "rest";

export type ExerciseId =
  | "bicepcurl"
  | "calfraises"
  | "deadbug"
  | "floorpress"
  | "gobletsquat"
  | "jumpingjacks"
  | "lateralraise"
  | "mountainclimbers"
  | "plank"
  | "pushup"
  | "rdl"
  | "reverselunge"
  | "row"
  | "shoulderpress"
  | "sideplank"
  | "swing"
  | "thruster"
  | "tricepext";

export interface Amount {
  min: number;
  max: number;
  unit: "reps" | "seconds";
  perSide: boolean;
}

export interface Exercise {
  id: ExerciseId;
  name: string;
  cue: string;
  load: Load;
  loadLabel: string;
  sets: number | null;
  amount: Amount | null;
  prescription: string;
  restSeconds: number;
}

export interface RoundCount {
  min: number;
  max: number;
}

export interface DayWorkout {
  id: string;
  weekday: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  name: string;
  label: string;
  timeLabel: string;
  minutes: number | null;
  kind: DayKind;
  summary: string | null;
  footer: string | null;
  rounds: RoundCount | null;
  exercises: Exercise[];
}

export interface WorkoutPlan {
  id: PlanId;
  label: string;
  days: DayWorkout[];
}

export interface WeekProgress {
  weekStart: string;
  completedDayIds: string[];
}
