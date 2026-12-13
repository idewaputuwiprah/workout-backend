import { describe, expect, it } from "vitest";
import { workoutProgram } from "../src/domain/content/workoutProgram.ts";
import type { ExerciseId } from "../src/domain/model/workout.ts";

const VALID_EXERCISE_IDS = new Set<ExerciseId>([
  "bicepcurl",
  "calfraises",
  "deadbug",
  "floorpress",
  "gobletsquat",
  "jumpingjacks",
  "lateralraise",
  "mountainclimbers",
  "plank",
  "pushup",
  "rdl",
  "reverselunge",
  "row",
  "shoulderpress",
  "sideplank",
  "swing",
  "thruster",
  "tricepext",
]);

const EXPECTED_DAY_IDS = [
  "a-jumat",
  "a-kamis",
  "a-minggu",
  "a-rabu",
  "a-sabtu",
  "a-selasa",
  "a-senin",
  "b-jumat",
  "b-kamis",
  "b-minggu",
  "b-rabu",
  "b-sabtu",
  "b-selasa",
  "b-senin",
];

const EXPECTED_PER_SIDE = new Set([
  "a-selasa/reverselunge",
  "b-senin/reverselunge",
  "a-jumat/sideplank",
  "b-selasa/sideplank",
  "a-kamis/deadbug",
  "b-jumat/deadbug",
]);

describe("T3: workoutProgram catalog integrity", () => {
  it("satisfies all structural and transcription invariants", () => {
    expect(workoutProgram).toHaveLength(2);

    const allDayIds = workoutProgram.flatMap((p) => p.days.map((d) => d.id)).sort();
    expect(allDayIds).toEqual(EXPECTED_DAY_IDS);

    const runDays: string[] = [];
    const actualPerSide = new Set<string>();

    for (const plan of workoutProgram) {
      const prefix = plan.id === "A" ? "a-" : "b-";
      const weekdays = plan.days.map((d) => d.weekday).sort((a, b) => a - b);
      expect(weekdays).toEqual([1, 2, 3, 4, 5, 6, 7]);

      for (const day of plan.days) {
        expect(day.id.startsWith(prefix)).toBe(true);

        if (day.kind === "run") {
          runDays.push(day.id);
        }

        if (day.id === "a-kamis") {
          expect(day.rounds).not.toBeNull();
        } else {
          expect(day.rounds).toBeNull();
        }

        if (day.kind === "strength") {
          expect(day.exercises).toHaveLength(5);
          expect(day.footer).not.toBeNull();
          expect(day.summary).toBeNull();
        } else {
          expect(day.exercises).toHaveLength(0);
          expect(day.summary).not.toBeNull();
          expect(day.footer).toBeNull();
        }

        for (const ex of day.exercises) {
          expect(VALID_EXERCISE_IDS.has(ex.id)).toBe(true);
          expect(ex.prescription.length).toBeGreaterThan(0);
          expect(typeof ex.cue).toBe("string");
          expect(ex.restSeconds).toBeGreaterThan(0);

          if (day.rounds !== null) {
            expect(ex.sets).toBeNull();
          } else {
            expect(ex.sets).not.toBeNull();
            expect(ex.sets!).toBeGreaterThanOrEqual(1);
          }

          if (ex.prescription === "6 ronde") {
            expect(ex.sets).toBe(6);
            expect(ex.amount).toBeNull();
          } else {
            const leadingMatch = /^(\d+)\s*×/.exec(ex.prescription);
            if (leadingMatch) {
              expect(ex.sets).toBe(Number(leadingMatch[1]));
            } else {
              expect(ex.sets).toBeNull();
            }

            expect(ex.amount).not.toBeNull();
            const amount = ex.amount!;
            expect(amount.min).toBeLessThanOrEqual(amount.max);
            expect(amount.unit).toBe(ex.prescription.includes("dtk") ? "seconds" : "reps");

            if (amount.perSide) {
              actualPerSide.add(`${day.id}/${ex.id}`);
            }
          }
        }
      }
    }

    expect(runDays.sort()).toEqual(["a-sabtu", "b-rabu", "b-sabtu"]);
    expect(actualPerSide).toEqual(EXPECTED_PER_SIDE);
  });
});
