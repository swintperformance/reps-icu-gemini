import test from "node:test";
import assert from "node:assert/strict";
import {
  applyCompletedStepToWorkout,
  buildIntervalQueue,
  computeBlockDurationSec,
  computeOutsideBlockRestSec,
  computeWorkoutDurationSec,
  firstIncompleteStepIndex,
  resolveAutoScrollTarget,
  resolveBlockTimer,
  sessionSteps,
} from "./session-timer";
import { newRestBlock, newRestSubExercise, type Block, type Scheduled, type Workout } from "./training";

function makeListBlock(): Block {
  const restMid = newRestSubExercise(30);
  restMid.id = "rest-mid";
  return {
    id: "blk-list",
    title: "Movement Prep",
    blockType: "list",
    exercise: "Cat-Cow",
    percent: null,
    effort: "MP",
    effortMode: "MP",
    roundInterval: null,
    sets: [
      { reps: 1, weight: null, weightSource: null, done: false, interval: 45, intervalSec: 45, workSeconds: 0 },
    ],
    subExercises: [
      restMid,
      {
        id: "ex-b",
        kind: "exercise",
        exercise: "Dead Bug",
        percent: null,
        effort: "MP",
        effortMode: "MP",
        sets: [
          { reps: 1, weight: null, weightSource: null, done: false, interval: 60, intervalSec: 60, workSeconds: 0 },
        ],
      },
    ],
  };
}

test("LIST block sequences in-block rest items in exact position between exercises", () => {
  const block = makeListBlock();
  const workout: Workout = {
    id: "w-rest-order",
    name: "Rest Order",
    category: "Movement",
    blocks: [block],
  };

  const steps = sessionSteps(workout);
  assert.equal(steps.length, 3);
  assert.equal(steps[0]?.intervalKind, "exercise");
  assert.equal(steps[0]?.exerciseName, "Cat-Cow");
  assert.equal(steps[0]?.baseSeconds, 45);
  assert.equal(steps[1]?.intervalKind, "rest");
  assert.equal(steps[1]?.restItemId, "rest-mid");
  assert.equal(steps[1]?.baseSeconds, 30);
  assert.equal(steps[2]?.intervalKind, "exercise");
  assert.equal(steps[2]?.exerciseName, "Dead Bug");
  assert.equal(steps[2]?.baseSeconds, 60);

  const queue = buildIntervalQueue(workout);
  assert.deepEqual(
    queue.map((q) => ({ phase: q.phase, seconds: q.seconds })),
    [
      { phase: "Work", seconds: 45 },
      { phase: "Rest", seconds: 30 },
      { phase: "Work", seconds: 60 },
    ],
  );
});

test("in-block rest items do not break Priority 1 timer resolution", () => {
  const intervalBlock = makeListBlock();
  assert.equal(resolveBlockTimer(intervalBlock).mode, "interval");
  assert.equal(resolveBlockTimer(intervalBlock).reason, "all_interval");

  const workRestBlock: Block = {
    id: "blk-wr",
    blockType: "list",
    exercise: "Hollow Hold",
    percent: null,
    effort: "MP",
    effortMode: "MP",
    roundInterval: null,
    sets: [
      {
        reps: 1,
        weight: null,
        weightSource: null,
        done: false,
        interval: 45,
        workSeconds: 30,
        workIntervalSec: 30,
        restIntervalSec: 15,
      },
    ],
    subExercises: [
      newRestSubExercise(20),
      {
        id: "ex-plank",
        kind: "exercise",
        exercise: "Forearm Plank",
        percent: null,
        effort: "MP",
        effortMode: "MP",
        sets: [
          {
            reps: 1,
            weight: null,
            weightSource: null,
            done: false,
            interval: 50,
            workSeconds: 40,
            workIntervalSec: 40,
            restIntervalSec: 10,
          },
        ],
      },
    ],
  };
  assert.equal(resolveBlockTimer(workRestBlock).mode, "work_rest");
  assert.equal(resolveBlockTimer(workRestBlock).reason, "all_work_rest");
});

test("duration math counts in-block rests in block total and between-block rests in outside-block rest total", () => {
  const block1 = makeListBlock(); // 45 + 30 + 60 = 135
  const betweenRest = newRestBlock(60, "Rest");
  const block2: Block = {
    id: "blk-2",
    blockType: "list",
    exercise: "Glute Bridge",
    percent: null,
    effort: "MP",
    effortMode: "MP",
    roundInterval: null,
    sets: [
      { reps: 1, weight: null, weightSource: null, done: false, interval: 40, intervalSec: 40, workSeconds: 0 },
    ],
  };
  const workout: Workout = {
    id: "w-dur",
    name: "Duration Split",
    category: "Movement",
    blocks: [block1, betweenRest, block2],
  };

  assert.equal(computeBlockDurationSec(block1), 135);
  assert.equal(computeBlockDurationSec(betweenRest), 60);
  assert.equal(computeBlockDurationSec(block2), 40);
  assert.equal(computeOutsideBlockRestSec(workout), 60);
  assert.equal(computeWorkoutDurationSec(workout), 235);
});

test("resolveAutoScrollTarget handles Tier 1, Tier 2, Tier 3, and rest steps", () => {
  const tier1Block = makeListBlock();
  const tier2Circuit: Block = {
    id: "blk-circuit",
    blockType: "circuit",
    exercise: "Back Squat",
    percent: 75,
    effort: "RPE 8",
    roundInterval: 120,
    sets: [
      { reps: 5, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
    ],
    subExercises: [
      {
        id: "ex-rdl",
        kind: "exercise",
        exercise: "RDL",
        percent: null,
        effort: "RPE 7",
        sets: [
          { reps: 8, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
        ],
      },
    ],
  };
  const tier3Manual: Block = {
    id: "blk-manual",
    blockType: "list",
    exercise: "Curl",
    percent: null,
    effort: "RE",
    roundInterval: null,
    sets: [
      { reps: 10, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
    ],
    subExercises: [
      {
        id: "ex-tricep",
        kind: "exercise",
        exercise: "Tricep Extension",
        percent: null,
        effort: "RE",
        sets: [
          { reps: 12, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
        ],
      },
    ],
  };
  const betweenRest = newRestBlock(60, "Rest");
  const workout: Workout = {
    id: "w-scroll-tiers",
    name: "Scroll Tiers",
    category: "Strength",
    blocks: [tier1Block, betweenRest, tier2Circuit, tier3Manual],
  };
  const steps = sessionSteps(workout);

  // Tier 1: Dead Bug (ex-b)
  const deadBugIdx = steps.findIndex((s) => s.exerciseId === "ex-b");
  assert.deepEqual(resolveAutoScrollTarget(workout, steps, deadBugIdx), {
    kind: "exercise",
    blockIndex: 0,
    exerciseId: "ex-b",
  });

  // In-block rest
  const inBlockRestIdx = steps.findIndex((s) => s.restItemId === "rest-mid");
  assert.deepEqual(resolveAutoScrollTarget(workout, steps, inBlockRestIdx), {
    kind: "rest-item",
    blockIndex: 0,
    restItemId: "rest-mid",
  });

  // Between-block rest banner
  const betweenRestIdx = steps.findIndex((s) => s.blockIndex === 1 && s.intervalKind === "rest");
  assert.deepEqual(resolveAutoScrollTarget(workout, steps, betweenRestIdx), {
    kind: "rest-banner",
    blockIndex: 1,
    stepIndex: betweenRestIdx,
  });

  // Tier 2 (Circuit): first exercise in that block
  const circuitIdx = steps.findIndex((s) => s.blockIndex === 2);
  assert.deepEqual(resolveAutoScrollTarget(workout, steps, circuitIdx), {
    kind: "exercise",
    blockIndex: 2,
    exerciseId: "blk-circuit",
  });

  // Tier 3 (Count-up manual): active exercise (ex-tricep)
  const tricepIdx = steps.findIndex((s) => s.exerciseId === "ex-tricep");
  assert.deepEqual(resolveAutoScrollTarget(workout, steps, tricepIdx), {
    kind: "exercise",
    blockIndex: 3,
    exerciseId: "ex-tricep",
  });
});

test("rest steps never create fake exercise check-offs or block progression", () => {
  const block1 = makeListBlock();
  const workout: Scheduled = {
    id: "sched-rest",
    name: "Rest Check-off Guard",
    category: "Movement",
    date: "2026-12-28",
    athleteId: "a1",
    completed: false,
    blocks: [block1, newRestBlock(60, "Rest")],
  };
  const steps = sessionSteps(workout);
  const inBlockRestStep = steps.find((s) => s.restItemId === "rest-mid")!;
  const afterRest = applyCompletedStepToWorkout(
    workout,
    { step: inBlockRestStep, baseSeconds: 30, pausedSeconds: 0, addedSeconds: 0, actualRestSeconds: 30 },
    undefined,
  );
  assert.equal(afterRest.blocks[0]!.sets[0]!.done, false);
  assert.equal(afterRest.blocks[0]!.subExercises![1]!.sets[0]!.done, false);

  // Mark Cat-Cow done -> next incomplete should jump over the in-block rest to Dead Bug
  afterRest.blocks[0]!.sets[0]!.done = true;
  const nextIdx = firstIncompleteStepIndex(afterRest);
  assert.equal(steps[nextIdx]?.exerciseName, "Dead Bug");
});
