import test from "node:test";
import assert from "node:assert/strict";
import {
  appendBlockItemSet,
  isListBlock,
  normalizeBlockForRead,
  normalizeBlocksForSave,
  normalizeBlockType,
  removeBlockItemSet,
  sampleAthletes,
  sampleExercises,
  setBlockType,
  type Block,
  type Workout,
} from "./training";
import { safeParseBlocks } from "./supabase-mappers";
import { resolveBlockTimer, sessionSteps } from "./session-timer";
import { calculateWorkload } from "./strength-workload-adapter";
import { serializeWorkoutToText } from "./workoutBuilderParser";

const makeBaseBlock = (overrides: Record<string, unknown> = {}): Block =>
  ({
    id: "b1",
    title: "Main Block",
    exercise: "Back Squat",
    percent: 75,
    effort: "RE",
    roundInterval: 180,
    sets: [
      { reps: 5, weight: null, workSeconds: 20, interval: 60, restIntervalSec: 60, done: false },
      { reps: 5, weight: null, workSeconds: 20, interval: 60, restIntervalSec: 60, done: false },
    ],
    ...overrides,
  }) as Block;

test("normalizeBlockType maps legacy superset and unknown values to circuit", () => {
  assert.equal(normalizeBlockType("superset"), "circuit");
  assert.equal(normalizeBlockType("SUPERSET"), "circuit");
  assert.equal(normalizeBlockType("circuit"), "circuit");
  assert.equal(normalizeBlockType("list"), "list");
  assert.equal(normalizeBlockType("  List "), "list");
  assert.equal(normalizeBlockType(undefined), "circuit");
  assert.equal(normalizeBlockType(null), "circuit");
  assert.equal(normalizeBlockType("unknown"), "circuit");
});

test("safeParseBlocks normalizes legacy superset and strips legacy rounds/interval keys on list blocks", () => {
  const raw = JSON.stringify([
    makeBaseBlock({ id: "legacy-1", blockType: "superset" }),
    makeBaseBlock({ id: "legacy-2", block_type: "superset", blockType: undefined }),
    makeBaseBlock({ id: "legacy-3", blockType: undefined }),
    makeBaseBlock({
      id: "list-1",
      blockType: "list",
      roundInterval: 180,
      rounds: 4,
      round_count: 4,
      interval_seconds: 120,
      interval: 120,
    }),
    makeBaseBlock({ id: "bad-1", blockType: "giant_set" }),
  ]);
  const parsed = safeParseBlocks(raw);
  assert.equal(parsed.length, 5);
  assert.equal(parsed[0]?.blockType, "circuit");
  assert.equal(parsed[1]?.blockType, "circuit");
  assert.equal("block_type" in parsed[1]!, false);
  assert.equal(parsed[2]?.blockType, "circuit");
  assert.equal(parsed[3]?.blockType, "list");
  assert.equal("roundInterval" in parsed[3]!, false);
  assert.equal("rounds" in parsed[3]!, false);
  assert.equal("round_count" in parsed[3]!, false);
  assert.equal("interval_seconds" in parsed[3]!, false);
  assert.equal("interval" in parsed[3]!, false);
  assert.equal(parsed[4]?.blockType, "circuit");
});

test("normalizeBlocksForSave and setBlockType omit roundInterval and legacy keys for list blocks", () => {
  const switched = setBlockType(
    makeBaseBlock({
      id: "sw1",
      blockType: "circuit",
      roundInterval: 240,
      rounds: 5,
      round_count: 5,
      interval_seconds: 180,
      interval: 180,
    }),
    "list",
  );
  assert.equal(switched.blockType, "list");
  assert.equal("roundInterval" in switched, false);
  assert.equal("rounds" in switched, false);
  assert.equal("round_count" in switched, false);
  assert.equal("interval_seconds" in switched, false);
  assert.equal("interval" in switched, false);

  const saved = normalizeBlocksForSave([
    normalizeBlockForRead(makeBaseBlock({ id: "s1", blockType: "superset" })),
    makeBaseBlock({ id: "s2", blockType: "list", roundInterval: 240, rounds: 3, interval: 90 }),
    makeBaseBlock({ id: "s3", blockType: undefined, roundInterval: 180 }),
  ]);
  assert.equal(saved[0]?.blockType, "circuit");
  assert.equal(saved[0]?.roundInterval, 180);
  assert.equal(saved[1]?.blockType, "list");
  assert.equal("roundInterval" in saved[1]!, false);
  assert.equal("rounds" in saved[1]!, false);
  assert.equal("interval" in saved[1]!, false);
  assert.equal(saved[2]?.blockType, "circuit");
  assert.equal(saved[2]?.roundInterval, 180);
});

test("serializeWorkoutToText omits rounds and interval header for list blocks", () => {
  const workout: Workout = {
    id: "w-ser",
    name: "Export test",
    category: "Strength",
    blocks: [
      makeBaseBlock({ id: "b-list", title: "Accessories", blockType: "list", roundInterval: 180 }),
      makeBaseBlock({ id: "b-circ", title: "Conditioning", blockType: "circuit", roundInterval: 120 }),
    ],
  };
  const text = serializeWorkoutToText(workout);
  assert.match(text, /Accessories \[list\]/);
  assert.doesNotMatch(text, /Accessories \d+x/);
  assert.match(text, /Conditioning 2x2m/);
});

test("appendBlockItemSet and removeBlockItemSet manage sets per exercise independently", () => {
  const block = makeBaseBlock({
    blockType: "list",
    subExercises: [
      {
        id: "sub-1",
        exercise: "Calf Raise",
        percent: null,
        effort: "RE",
        sets: [{ reps: 12, weight: null, workSeconds: 0, interval: 45, done: false }],
      },
    ],
  });
  const afterAddPrimary = appendBlockItemSet(block, 0);
  assert.equal(afterAddPrimary.sets.length, 3);
  assert.equal(afterAddPrimary.subExercises?.[0]?.sets.length, 1);

  const afterAddSub = appendBlockItemSet(afterAddPrimary, 1);
  assert.equal(afterAddSub.subExercises?.[0]?.sets.length, 2);

  const afterRemoveSub = removeBlockItemSet(afterAddSub, 1, 0);
  assert.equal(afterRemoveSub.subExercises?.[0]?.sets.length, 1);
  // Cannot drop below 1 set
  const afterRemoveLast = removeBlockItemSet(afterRemoveSub, 1, 0);
  assert.equal(afterRemoveLast.subExercises?.[0]?.sets.length, 1);
});

test("session-timer ignores block roundInterval and circuit labeling for list blocks", () => {
  const sub = {
    id: "sub-1",
    exercise: "Romanian Deadlift",
    percent: 65,
    effort: "RE",
    sets: [
      { reps: 8, weight: null, workSeconds: 25, interval: 60, restIntervalSec: 60, done: false },
      { reps: 8, weight: null, workSeconds: 25, interval: 60, restIntervalSec: 60, done: false },
    ],
  };

  const circuitBlock = makeBaseBlock({ blockType: "circuit", subExercises: [sub] });
  const circuitBlockFallback = makeBaseBlock({
    blockType: "circuit",
    subExercises: [
      {
        ...sub,
        sets: [{ reps: 8, weight: null, workSeconds: 0, interval: 0, restIntervalSec: 0, done: false }],
      },
    ],
  });
  const listBlock = makeBaseBlock({ blockType: "list", subExercises: [sub] });

  assert.equal(isListBlock(circuitBlock), false);
  assert.equal(isListBlock(listBlock), true);

  // Priority 1 (exercise-level work+rest) beats Priority 2 (block roundInterval) when all exercises define both
  assert.equal(resolveBlockTimer(circuitBlock).mode, "work_rest");
  assert.equal(resolveBlockTimer(circuitBlock).reason, "all_work_rest");
  // Priority 2 (block roundInterval) applies on circuits when any exercise lacks full work+rest / interval
  assert.equal(resolveBlockTimer(circuitBlockFallback).mode, "interval");
  assert.equal(resolveBlockTimer(circuitBlockFallback).reason, "block_interval");
  assert.equal(resolveBlockTimer(listBlock).reason, "all_work_rest");

  const circuitWorkout: Workout = { id: "w-c", name: "C", category: "Strength", blocks: [circuitBlockFallback] };
  const listWorkout: Workout = { id: "w-l", name: "L", category: "Strength", blocks: [listBlock] };
  assert.match(sessionSteps(circuitWorkout)[0]?.label ?? "", /Round 1/);
  assert.match(sessionSteps(listWorkout)[0]?.label ?? "", /Set 1/);
});

test("calculateWorkload keeps list blocks free of block-level roundInterval multipliers", () => {
  const athlete = sampleAthletes[0]!;
  const circuitBlock = makeBaseBlock({ blockType: "circuit", roundInterval: 240 });
  const listBlockWithStaleInterval = makeBaseBlock({ blockType: "list", roundInterval: 240 });
  const listBlockNoInterval = makeBaseBlock({ blockType: "list", roundInterval: null });

  const circuitLoad = calculateWorkload(
    { id: "wc", name: "Circuit", category: "Strength", blocks: [circuitBlock] },
    athlete,
    "planned",
    sampleExercises,
  );
  const listStaleLoad = calculateWorkload(
    { id: "wl1", name: "List stale", category: "Strength", blocks: [listBlockWithStaleInterval] },
    athlete,
    "planned",
    sampleExercises,
  );
  const listCleanLoad = calculateWorkload(
    { id: "wl2", name: "List clean", category: "Strength", blocks: [listBlockNoInterval] },
    athlete,
    "planned",
    sampleExercises,
  );

  // List block with stale roundInterval produces identical workload to list block with no roundInterval
  assert.equal(listStaleLoad.S_met, listCleanLoad.S_met);
  assert.equal(listStaleLoad.S_mech, listCleanLoad.S_mech);
  assert.equal(listStaleLoad.S_neuro, listCleanLoad.S_neuro);
  // Circuit block with 240s round interval produces different metabolic stress than list block using 60s per-set rest
  assert.notEqual(circuitLoad.S_met, listStaleLoad.S_met);
});
