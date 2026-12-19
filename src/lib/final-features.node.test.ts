import test from "node:test";
import assert from "node:assert/strict";
import {
  STOCK_EXERCISES,
  assignProgram,
  buildPendingOneRmProposal,
  calculateEstimated1RM,
  cloneWorkout,
  createCustomExerciseRecord,
  createSavedBlockTemplate,
  deriveOneRmUpdateFromSet,
  detectOneRmAnomalies,
  duplicateSavedBlockTemplate,
  instantiateSavedBlock,
  isFinalWorkingSet,
  isSetRirManual,
  newBlock,
  resolveAutoProjectedRir,
  resolveFinalSetRir,
  resolveSetTestMode,
  sampleAthletes,
  samplePrograms,
  sampleSavedBlocks,
  sampleWorkouts,
  setExerciseMax,
  syncAthleteScheduledWeights,
  updateBlockItemSet,
  upsertExerciseInLibrary,
  upsertPendingOneRmReview,
  type Program,
} from "./training";
import { applyEffortPresetToBlockItem } from "./workoutBuilderParser";

test("calculateEstimated1RM returns exact weight for 1 rep and Epley for >1 rep", () => {
  assert.equal(calculateEstimated1RM(315, 1), 315);
  assert.equal(calculateEstimated1RM(200, 5), 233.3);
  assert.equal(calculateEstimated1RM(200, 5, 5), 235);
  assert.equal(calculateEstimated1RM(0, 5), null);
  assert.equal(calculateEstimated1RM(200, 0), null);
});

test("updateBlockItemSet switches NT/Reps/Load test modes and clears/overrides final-set RIR cleanly", () => {
  const block = newBlock("Back Squat");
  block.percent = 85;
  block.effortMode = "ME";
  block.sets = [
    {
      reps: 3,
      weight: null,
      weightSource: null,
      done: false,
      interval: 180,
      workSeconds: 0,
      percent: 85,
    },
    {
      reps: 3,
      weight: null,
      weightSource: null,
      done: false,
      interval: 180,
      workSeconds: 0,
      percent: 90,
    },
  ];

  assert.equal(isFinalWorkingSet(block.sets, 0), false);
  assert.equal(isFinalWorkingSet(block.sets, 1), true);
  assert.equal(resolveSetTestMode(block.sets[1]), "none");
  assert.equal(resolveSetTestMode({ isTestSet: true }), "rep_max");

  // Auto-projected RIR when rir is omitted
  const projected = resolveFinalSetRir(block.sets[1]!, "ME", 90);
  assert.equal(projected, 1.5);

  const repOut = updateBlockItemSet(block, 0, 1, { testMode: "rep_out", rir: 0 });
  assert.equal(repOut.sets[1]?.testMode, "rep_out");
  assert.equal(repOut.sets[1]?.isTestSet, true);
  assert.equal(repOut.sets[1]?.rir, 0);

  const repMax = updateBlockItemSet(repOut, 0, 1, { testMode: "rep_max" });
  assert.equal(repMax.sets[1]?.testMode, "rep_max");
  assert.equal(repMax.sets[1]?.isTestSet, true);

  const cleared = updateBlockItemSet(repMax, 0, 1, { clearRir: true, testMode: "none" });
  assert.equal(cleared.sets[1]?.testMode, undefined);
  assert.equal(cleared.sets[1]?.isTestSet, undefined);
  assert.equal(cleared.sets[1]?.rir, undefined);
  assert.equal(resolveSetTestMode(cleared.sets[1]), "none");
});

test("NT never triggers a 1RM review proposal; Reps/Load queue Pending 1RM Reviews with anomaly warnings", () => {
  const baseAthlete = structuredClone(sampleAthletes[4]!); // Emma Wilson (no saved 1RMs)
  const w = cloneWorkout(sampleWorkouts[0]!);
  w.blocks[0]!.sets[2]!.testMode = "rep_out";
  w.blocks[0]!.sets[3]!.testMode = "rep_max";

  const program: Program = {
    id: "p-1rm-hook",
    name: "1RM Sync Test",
    weeks: 2,
    blockLength: 4,
    category: "Strength",
    days: [
      { day: 0, workout: cloneWorkout(w) },
      { day: 7, workout: cloneWorkout(w) },
    ],
  };

  const assigned = assignProgram(program, baseAthlete, "2026-11-23", "sync");
  assert.equal(assigned[0]?.blocks[0]?.sets[0]?.weight, null);
  assert.equal(assigned[1]?.blocks[0]?.sets[0]?.weight, null);

  // Normal working set (NT / testMode: "none") even with Final-Set RIR does NOT trigger a 1RM proposal
  const loggedNormalSet = {
    reps: 5,
    weight: 200,
    weightSource: "manual" as const,
    done: true,
    interval: 0,
    workSeconds: 0,
    rir: 0,
  };
  assert.equal(
    deriveOneRmUpdateFromSet({
      exercise: "Back Squat",
      set: loggedNormalSet,
    }),
    null,
  );
  assert.equal(
    buildPendingOneRmProposal({
      athlete: baseAthlete,
      workout: assigned[0]!,
      blockId: assigned[0]!.blocks[0]!.id,
      itemId: assigned[0]!.blocks[0]!.id,
      setIndex: 0,
      exercise: "Back Squat",
      set: loggedNormalSet,
    }),
    null,
  );

  // Reps (AMRAP) test set with >12 reps emits proposed e1RM + high_reps anomaly warning
  const loggedRepOut = {
    ...assigned[0]!.blocks[0]!.sets[2]!,
    weight: 185,
    weightSource: "manual" as const,
    reps: 15,
    done: true,
  };
  const repOutProposal = buildPendingOneRmProposal({
    athlete: { ...baseAthlete, maxes: { "Back Squat": 200 } },
    workout: assigned[0]!,
    blockId: assigned[0]!.blocks[0]!.id,
    itemId: assigned[0]!.blocks[0]!.id,
    setIndex: 2,
    exercise: "Back Squat",
    set: loggedRepOut,
  });
  assert.ok(repOutProposal);
  assert.equal(repOutProposal.testMode, "rep_out");
  assert.equal(repOutProposal.proposedOneRM, 280); // 185 * (1 + 15/30) = 277.5 -> rounded to 5 = 280
  assert.ok(repOutProposal.warnings.some((warn) => warn.code === "high_reps"));
  assert.ok(repOutProposal.warnings.some((warn) => warn.code === "large_jump"));

  // Load (Rep-Max) test set -> exact 250 lb x 1 rep proposal
  const loggedLoadMax = {
    ...assigned[0]!.blocks[0]!.sets[3]!,
    weight: 250,
    weightSource: "manual" as const,
    reps: 1,
    done: true,
  };
  const loadProposal = buildPendingOneRmProposal({
    athlete: baseAthlete,
    workout: assigned[0]!,
    blockId: assigned[0]!.blocks[0]!.id,
    itemId: assigned[0]!.blocks[0]!.id,
    setIndex: 3,
    exercise: "Back Squat",
    set: loggedLoadMax,
  });
  assert.ok(loadProposal);
  assert.equal(loadProposal.testMode, "rep_max");
  assert.equal(loadProposal.proposedOneRM, 250);
  assert.equal(loadProposal.status, "pending");

  const queue = upsertPendingOneRmReview([], loadProposal);
  assert.equal(queue.length, 1);

  // Coach approval updates athlete maxes and downstream %1RM sessions
  const updatedAthlete = {
    ...baseAthlete,
    maxes: setExerciseMax(baseAthlete.maxes, loadProposal.exercise, loadProposal.proposedOneRM),
  };
  const synced = syncAthleteScheduledWeights(assigned, updatedAthlete);
  // 75% of 250 rounded to 5 = 190
  assert.equal(synced[1]?.blocks[0]?.sets[0]?.weight, 190);
  assert.equal(synced[1]?.blocks[0]?.sets[0]?.weightSource, "1rm");

  // Direct anomaly helper check for extreme load & drop
  const dropAnomalies = detectOneRmAnomalies({
    loggedWeight: 1600,
    loggedReps: 1,
    proposedOneRM: 160,
    previousOneRM: 250,
  });
  assert.ok(dropAnomalies.some((a) => a.code === "extreme_load"));
  assert.ok(dropAnomalies.some((a) => a.code === "drop_vs_saved"));
});

test("inline custom exercise creation preserves defaults and merges cleanly into library", () => {
  const created = createCustomExerciseRecord(
    {
      name: "Jefferson Curl",
      category: "Mobility/Isometric",
      defaultEffort: "Isometric / Mobility",
      loadBasis: "time_only",
      videoUrl: "https://example.com/jefferson-curl",
    },
    STOCK_EXERCISES,
  );
  assert.equal(created.isStock, false);
  assert.equal(created.category, "Mobility/Isometric");
  assert.equal(created.defaultEffort, "Isometric / Mobility");
  assert.equal(created.loadBasis, "time_only");
  assert.equal(created.videoUrl, "https://example.com/jefferson-curl");

  const merged = upsertExerciseInLibrary(STOCK_EXERCISES, created);
  assert.ok(merged.some((e) => e.id === created.id && e.name === "Jefferson Curl"));
});

test("SavedBlock duplication & instantiation isolate block IDs and reset completed flags", () => {
  const source = sampleSavedBlocks[2]!;
  const duplicated = duplicateSavedBlockTemplate(source, sampleSavedBlocks);
  assert.notEqual(duplicated.id, source.id);
  assert.equal(duplicated.name, `${source.name} (Copy)`);

  const created = createSavedBlockTemplate(source.block, "Custom Strength Primer", "Strength");
  const instance = instantiateSavedBlock(created);
  assert.notEqual(instance.id, created.block.id);
  assert.equal(instance.title, "Custom Strength Primer");
  assert.equal(
    instance.sets.every((s) => s.done === false),
    true,
  );
});

test("assignProgram deep-clones master program and applies optional dayMapping", () => {
  const program = structuredClone(samplePrograms[0]!);
  const before = structuredClone(program);
  const athlete = structuredClone(sampleAthletes[0]!);

  // Shift Day 0 -> Day 1 (Tue), Day 2 -> Day 3 (Thu), Day 4 -> Day 5 (Sat)
  const assigned = assignProgram(program, athlete, "2026-11-23", "mapped", {
    0: 1,
    2: 3,
    4: 5,
  });

  assert.equal(assigned[0]?.dayOffset, 1);
  assert.equal(assigned[0]?.date, "2026-11-24");
  assert.equal(assigned[1]?.dayOffset, 3);
  assert.equal(assigned[1]?.date, "2026-11-26");

  // Mutating assigned session does not mutate master program
  assigned[0]!.blocks[0]!.sets[0]!.weight = 999;
  assert.deepEqual(program, before);
});

test("changing %1RM, external load (with 1RM), or reps recalculates auto RIR with drift unless manually locked", () => {
  const starter = applyEffortPresetToBlockItem(
    newBlock("Back Squat"),
    0,
    "max_effort",
    STOCK_EXERCISES,
  );
  // All preset sets start in auto mode (rirManual: false)
  assert.equal(isSetRirManual(starter.sets[0]), false);
  const baseFinalRir = resolveFinalSetRir(starter.sets[2]!, "ME", starter.percent, 2);

  // Increasing %1RM on final set immediately drops its projected RIR
  const heavierPct = updateBlockItemSet(starter, 0, 2, { percentText: "95%" });
  assert.equal(isSetRirManual(heavierPct.sets[2]), false);
  assert.ok((heavierPct.sets[2]?.rir ?? 99) < baseFinalRir);

  // Locking set 1 manually prevents %1RM/rep updates from overwriting set 1 while non-manual sets still recalculate
  const lockedSet1 = updateBlockItemSet(heavierPct, 0, 1, { rir: 4 });
  assert.equal(isSetRirManual(lockedSet1.sets[1]), true);
  const editedReps = updateBlockItemSet(lockedSet1, 0, 2, { reps: 1 });
  assert.equal(editedReps.sets[1]?.rir, 4);
  assert.equal(isSetRirManual(editedReps.sets[1]), true);
  assert.ok((editedReps.sets[2]?.rir ?? -1) > (heavierPct.sets[2]?.rir ?? -1));

  // Clearing manual lock returns to live auto-projected RIR
  const autoAgain = updateBlockItemSet(editedReps, 0, 1, { clearRir: true });
  assert.equal(isSetRirManual(autoAgain.sets[1]), false);
  assert.equal(autoAgain.sets[1]?.rir, undefined);
  assert.equal(
    resolveFinalSetRir(autoAgain.sets[1]!, "ME", autoAgain.percent, 1),
    resolveAutoProjectedRir(autoAgain.sets[1]!, "ME", autoAgain.percent, 1),
  );

  // External load with saved 1RM derives %1RM -> RIR; null 1RM uses Calibrated v2 fallback (3 ME / 5 RE)
  const extBlock = applyEffortPresetToBlockItem(
    newBlock("Bench Press"),
    0,
    "repetition_effort",
    STOCK_EXERCISES,
  );
  const withLoadAndMax = updateBlockItemSet(extBlock, 0, 2, {
    externalWeightText: "270lb",
    reps: 3,
    athleteMax: 300,
  });
  assert.equal(resolveFinalSetRir(withLoadAndMax.sets[2]!, "RE", null, 2, 300), 0.5);
  assert.equal(resolveFinalSetRir(withLoadAndMax.sets[2]!, "RE", null, 2, null), 5);
});
