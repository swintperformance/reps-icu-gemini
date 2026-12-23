import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { canAssignToAthlete } from "./auth";
import { estimateBlockSeconds, estimateWorkoutSeconds } from "./session-timer";
import { assignSavedWorkout, type Athlete, type Block, type Workout } from "./training";

function makeAthlete(id: string, name: string): Athlete {
  return {
    id,
    name,
    initials: name.slice(0, 2).toUpperCase(),
    sport: "Coach",
    dob: "1990-01-01",
    bodyweight: 185,
    unit: "lb",
    roundingIncrement: 5,
    program: "None",
    maxes: { "Back Squat": 300 },
    color: "mint",
  };
}

describe("Reactive block & workout duration math", () => {
  it("sums all exercises and sets in a list block without applying block-level round/interval multipliers", () => {
    const listBlock: Block = {
      id: "list-1",
      title: "Accessory List",
      blockType: "list",
      roundInterval: 240, // legacy/stale circuit interval must be ignored for list
      exercise: "World's Greatest Stretch",
      percent: null,
      effort: "MP",
      effortMode: "MP",
      sets: [
        { reps: 1, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 30, restIntervalSec: 15 },
        { reps: 1, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 30, restIntervalSec: 15 },
      ],
      subExercises: [
        {
          id: "sub-1",
          exercise: "Goblet Squat",
          percent: null,
          effort: "RE",
          effortMode: "RE",
          sets: [
            { reps: 10, weight: 50, weightSource: "manual", done: false, interval: 60, workSeconds: 0 },
            { reps: 10, weight: 50, weightSource: "manual", done: false, interval: 60, workSeconds: 0 },
            { reps: 10, weight: 50, weightSource: "manual", done: false, interval: 60, workSeconds: 0 },
          ],
        },
        {
          id: "sub-2",
          exercise: "Plank",
          percent: null,
          effort: "Time",
          effortMode: "RE",
          sets: [
            { reps: 1, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 40 },
          ],
        },
      ],
    };

    // Exercise 1: 2 * (30 + 15) = 90s
    // Exercise 2: 3 * 60 = 180s
    // Exercise 3: 1 * 40 = 40s
    // Total = 310s (ignores stale roundInterval: 240)
    assert.equal(estimateBlockSeconds(listBlock), 310);

    // Adding a set to sub-2 increases duration reactively by 40s
    const updatedList: Block = {
      ...listBlock,
      subExercises: [
        listBlock.subExercises![0]!,
        {
          ...listBlock.subExercises![1]!,
          sets: [
            ...listBlock.subExercises![1]!.sets,
            { reps: 1, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 40 },
          ],
        },
      ],
    };
    assert.equal(estimateBlockSeconds(updatedList), 350);
  });

  it("does not double-count workSeconds when intervalSec already encompasses workSeconds in circuit MP blocks", () => {
    const mpCircuit: Block = {
      id: "mp-c1",
      title: "Prep",
      blockType: "circuit",
      exercise: "90/90 Hip Switch",
      percent: null,
      effort: "MP",
      effortMode: "MP",
      roundInterval: null,
      sets: [
        { reps: 1, weight: null, weightSource: null, done: false, interval: 45, intervalSec: 45, workSeconds: 30 },
        { reps: 1, weight: null, weightSource: null, done: false, interval: 45, intervalSec: 45, workSeconds: 30 },
      ],
    };
    assert.equal(estimateBlockSeconds(mpCircuit), 90);
  });

  it("sums all blocks dynamically in estimateWorkoutSeconds including list, circuit, and rest transitions", () => {
    const b1: Block = {
      id: "b1",
      title: "Strength Circuit",
      blockType: "circuit",
      roundInterval: 120,
      restAfterSeconds: 60,
      exercise: "Back Squat",
      percent: 80,
      effort: "ME",
      sets: [
        { reps: 5, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
        { reps: 5, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
      ],
    };
    const b2: Block = {
      id: "b2",
      title: "List Finisher",
      blockType: "list",
      exercise: "Dead Bug",
      percent: null,
      effort: "MP",
      sets: [
        { reps: 1, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 30, restIntervalSec: 15 },
      ],
      subExercises: [
        {
          id: "s1",
          exercise: "Calf Stretch",
          percent: null,
          effort: "Time",
          sets: [
            { reps: 1, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 30 },
          ],
        },
      ],
    };
    const workout: Workout = { id: "w-1", name: "Full Day", category: "Strength", blocks: [b1, b2] };
    // b1: 2*120 + 60 = 300; b2: 45 + 30 = 75; total = 375
    assert.equal(estimateWorkoutSeconds(workout), 375);

    // Removing b2 updates total immediately
    assert.equal(estimateWorkoutSeconds({ ...workout, blocks: [b1] }), 240);
  });
});

describe("canAssignToAthlete", () => {
  it("always permits self-assignment and coach assignment to attached athletes, and blocks unattached athletes", () => {
    assert.equal(
      canAssignToAthlete({ userId: "u-1", role: "athlete", targetAthleteId: "u-1" }),
      true,
    );
    assert.equal(
      canAssignToAthlete({ userId: "u-1", role: "coach", targetAthleteId: "u-1" }),
      true,
    );
    assert.equal(
      canAssignToAthlete({
        userId: "u-coach",
        role: "coach",
        targetAthleteId: "u-ath",
        athleteCoachId: "u-coach",
      }),
      true,
    );
    assert.equal(
      canAssignToAthlete({
        userId: "u-coach",
        role: "both",
        targetAthleteId: "u-ath",
        athleteCoachId: "u-coach",
      }),
      true,
    );
    assert.equal(
      canAssignToAthlete({
        userId: "u-coach",
        role: "coach",
        targetAthleteId: "u-other",
        athleteCoachId: "u-someone-else",
      }),
      false,
    );
    assert.equal(
      canAssignToAthlete({ userId: "u-ath", role: "athlete", targetAthleteId: "u-other" }),
      false,
    );
  });
});

describe("assignSavedWorkout copy-on-assign", () => {
  it("creates independent scheduled copies without mutating or removing the reusable workout template", () => {
    const coach = makeAthlete("coach-1", "Coach Alex");
    const athlete = makeAthlete("ath-1", "Taylor");
    const template: Workout = {
      id: "tpl-1",
      name: "Lower A",
      category: "Strength",
      blocks: [
        {
          id: "blk-tpl-1",
          title: "Main",
          blockType: "list",
          exercise: "Back Squat",
          percent: 80,
          effort: "ME",
          sets: [
            { reps: 5, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 80 },
          ],
        },
      ],
    };

    const copy1 = assignSavedWorkout(template, coach, "2026-12-23", "sched-1");
    const copy2 = assignSavedWorkout(template, athlete, "2026-12-25", "sched-2");

    assert.notEqual(copy1.id, template.id);
    assert.notEqual(copy2.id, copy1.id);
    assert.notEqual(copy1.blocks[0]!.id, template.blocks[0]!.id);
    assert.equal(copy1.athleteId, coach.id);
    assert.equal(copy2.athleteId, athlete.id);
    assert.equal(copy1.blocks[0]!.sets[0]!.weight, 240);
    assert.equal(copy1.blocks[0]!.sets[0]!.weightSource, "1rm");

    // Mutate copy1; template and copy2 remain untouched
    copy1.name = "Lower A (edited)";
    copy1.blocks[0]!.sets[0]!.weight = 255;
    copy1.blocks[0]!.sets[0]!.reps = 8;

    assert.equal(template.name, "Lower A");
    assert.equal(template.blocks[0]!.sets[0]!.weight, null);
    assert.equal(template.blocks[0]!.sets[0]!.reps, 5);
    assert.equal(copy2.name, "Lower A");
    assert.equal(copy2.blocks[0]!.sets[0]!.weight, 240);
    assert.equal(copy2.blocks[0]!.sets[0]!.reps, 5);
  });
});
