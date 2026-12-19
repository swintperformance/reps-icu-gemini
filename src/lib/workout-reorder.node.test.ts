import test from "node:test";
import assert from "node:assert/strict";
import {
  blockItems,
  cloneWorkout,
  moveExerciseWithinWorkout,
  moveWorkoutBlock,
  parseClockSeconds,
  removeBlockItem,
  resizeBlockRounds,
  sampleAthletes,
  sampleExercises,
  sampleWorkouts,
  updateBlockItemSet,
} from "./training";
import { calcSetNeuromuscularStress } from "./strengthWorkload";
import { calculateWorkload } from "./strength-workload-adapter";

test("moveWorkoutBlock slides blocks vertically up and down without duplicating or dropping", () => {
  const workout = cloneWorkout(sampleWorkouts[1]!);
  const names = (blocks: typeof workout.blocks) => blocks.map((b) => b.exercise);

  assert.deepEqual(names(workout.blocks), ["Bench press", "Pull-up", "Overhead press"]);

  const movedDown = moveWorkoutBlock(workout.blocks, 0, 2);
  assert.deepEqual(names(movedDown), ["Pull-up", "Bench press", "Overhead press"]);

  const movedTop = moveWorkoutBlock(workout.blocks, 2, 0);
  assert.deepEqual(names(movedTop), ["Overhead press", "Bench press", "Pull-up"]);

  const noOp = moveWorkoutBlock(workout.blocks, 1, 2);
  assert.equal(noOp, workout.blocks);
});

test("moveExerciseWithinWorkout reorders inside the same block and promotes primary cleanly", () => {
  const workout = cloneWorkout(sampleWorkouts[0]!);
  const reordered = moveExerciseWithinWorkout(workout.blocks, 0, 1, {
    kind: "in-block",
    blockIndex: 0,
    insertItemIndex: 0,
  });

  assert.equal(reordered.length, 2);
  assert.deepEqual(
    blockItems(reordered[0]!).map((i) => i.exercise),
    ["Single-Leg RDL", "Back Squat", "Hip Flexor Stretch"],
  );
  assert.equal(reordered[0]!.exercise, "Single-Leg RDL");
  assert.equal(reordered[0]!.percent, 75);
});

test("moveExerciseWithinWorkout moves an exercise into another block and cleans up emptied source block", () => {
  const workout = cloneWorkout(sampleWorkouts[1]!);

  const merged = moveExerciseWithinWorkout(workout.blocks, 1, 0, {
    kind: "in-block",
    blockIndex: 0,
    insertItemIndex: 1,
  });

  assert.equal(merged.length, 2);
  assert.deepEqual(
    blockItems(merged[0]!).map((i) => i.exercise),
    ["Bench press", "Pull-up", "3-Pt Row", "Lat Stretch"],
  );
  assert.equal(merged[1]!.exercise, "Overhead press");
});

test("moveExerciseWithinWorkout extracts an exercise out as a standalone block above or below target blocks and preserves workload", () => {
  const workout = cloneWorkout(sampleWorkouts[0]!);
  const beforeWorkload = calculateWorkload(workout, sampleAthletes[0]!, "planned", sampleExercises);

  const above = moveExerciseWithinWorkout(workout.blocks, 0, 1, {
    kind: "standalone",
    insertBlockIndex: 0,
  });

  assert.equal(above.length, 3);
  assert.equal(above[0]!.exercise, "Single-Leg RDL");
  assert.equal(above[0]!.title, "Single-Leg RDL");
  assert.equal(above[0]!.subExercises, undefined);
  assert.deepEqual(
    blockItems(above[1]!).map((i) => i.exercise),
    ["Back Squat", "Hip Flexor Stretch"],
  );

  const afterWorkload = calculateWorkload(
    { ...workout, blocks: above },
    sampleAthletes[0]!,
    "planned",
    sampleExercises,
  );
  assert.equal(afterWorkload.S_mech.toFixed(3), beforeWorkload.S_mech.toFixed(3));

  const below = moveExerciseWithinWorkout(workout.blocks, 0, 0, {
    kind: "standalone",
    insertBlockIndex: 2,
  });

  assert.equal(below.length, 3);
  assert.equal(below[0]!.exercise, "Single-Leg RDL");
  assert.equal(below[1]!.exercise, "Bench Press");
  assert.equal(below[2]!.exercise, "Back Squat");
  assert.equal(below[2]!.percent, 75);
});

test("resizeBlockRounds adds matching trailing sets and removes extra trailing sets across every exercise in a block", () => {
  const block = cloneWorkout(sampleWorkouts[0]!).blocks[0]!;
  assert.equal(block.sets.length, 4);

  const expanded = resizeBlockRounds(block, 5);
  assert.equal(expanded.sets.length, 5);
  assert.equal(expanded.sets[4]!.reps, expanded.sets[3]!.reps);
  assert.equal(expanded.sets[4]!.percent, expanded.sets[3]!.percent);
  for (const sub of expanded.subExercises ?? []) {
    if (sub.kind !== "rest") {
      assert.equal(sub.sets.length, 5);
      assert.equal(sub.sets[4]!.reps, sub.sets[3]!.reps);
      assert.equal(sub.sets[4]!.workSeconds, sub.sets[3]!.workSeconds);
    }
  }

  const shrunk = resizeBlockRounds(expanded, 2);
  assert.equal(shrunk.sets.length, 2);
  for (const sub of shrunk.subExercises ?? []) {
    if (sub.kind !== "rest") {
      assert.equal(sub.sets.length, 2);
    }
  }

  const clampedMin = resizeBlockRounds(shrunk, 0);
  assert.equal(clampedMin.sets.length, 1);
});

test("parseClockSeconds parses mm:ss, seconds, and h:mm:ss cleanly", () => {
  assert.equal(parseClockSeconds("00:40"), 40);
  assert.equal(parseClockSeconds("04:00"), 240);
  assert.equal(parseClockSeconds("4:00"), 240);
  assert.equal(parseClockSeconds("45"), 45);
  assert.equal(parseClockSeconds("45s"), 45);
  assert.equal(parseClockSeconds("00:00"), 0);
  assert.equal(parseClockSeconds(""), 0);
  assert.equal(parseClockSeconds("1:75"), null);
  assert.equal(parseClockSeconds("abc"), null);
});

test("removeBlockItem promotes sub-exercise when primary is deleted and returns null when empty", () => {
  const block = cloneWorkout(sampleWorkouts[0]!).blocks[0]!;
  const afterPrimaryDelete = removeBlockItem(block, 0);
  assert.ok(afterPrimaryDelete);
  assert.equal(afterPrimaryDelete.exercise, "Single-Leg RDL");
  assert.deepEqual(
    blockItems(afterPrimaryDelete).map((i) => i.exercise),
    ["Single-Leg RDL", "Hip Flexor Stretch"],
  );

  const oneLeft = removeBlockItem(afterPrimaryDelete, 1);
  assert.ok(oneLeft);
  assert.equal(blockItems(oneLeft).length, 1);

  const empty = removeBlockItem(oneLeft, 0);
  assert.equal(empty, null);
});

test("updateBlockItemSet edits %1RM, external lb/kg weights, Open loads, reps, and workSeconds inline", () => {
  const block = cloneWorkout(sampleWorkouts[0]!).blocks[0]!;

  // Edit %1RM on primary exercise Set 1
  const pctEdited = updateBlockItemSet(block, 0, 0, { weightText: "82.5%", reps: 5 });
  assert.equal(pctEdited.sets[0]!.percent, 82.5);
  assert.equal(pctEdited.sets[0]!.reps, 5);
  assert.equal(pctEdited.percent, 82.5);

  // Switch Set 1 on sub-exercise to external kg load
  const extEdited = updateBlockItemSet(pctEdited, 1, 0, { weightText: "60kg" });
  assert.equal(extEdited.subExercises![0]!.sets[0]!.weight, 60);
  assert.equal(extEdited.subExercises![0]!.sets[0]!.externalUnit, "kg");
  assert.equal(extEdited.subExercises![0]!.sets[0]!.weightSource, "manual");
  assert.equal(extEdited.subExercises![0]!.sets[0]!.percent, null);

  // Clear Set 1 back to Open
  const cleared = updateBlockItemSet(extEdited, 0, 0, { weightText: "Open" });
  assert.equal(cleared.sets[0]!.weight, null);
  assert.equal(cleared.sets[0]!.percent, null);

  // Edit timed stretch duration
  const timed = updateBlockItemSet(cleared, 2, 1, { workSeconds: 45 });
  assert.equal(timed.subExercises![1]!.sets[1]!.workSeconds, 45);
  assert.equal(timed.subExercises![1]!.sets[1]!.reps, 1);
});

test("calcSetNeuromuscularStress computes positive Calibrated v2 S_neuro for ME sets and workouts", () => {
  const neuro = calcSetNeuromuscularStress({
    effortMode: "ME",
    eTier: 1.4,
    mTier: 1.35,
    reps: 5,
    percent1RM: 0.8,
  });
  assert.ok(neuro > 1);
  const load = calculateWorkload(
    sampleWorkouts[0]!,
    sampleAthletes[0]!,
    "planned",
    sampleExercises,
  );
  assert.ok(load.S_neuro > 0);
});
