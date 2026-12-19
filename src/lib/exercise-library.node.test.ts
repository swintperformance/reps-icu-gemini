import test from "node:test";
import assert from "node:assert/strict";
import {
  STOCK_EXERCISES,
  createCustomExerciseRecord,
  duplicateExerciseInLibrary,
  effortLabelToMode,
  extractPersistedExerciseState,
  findExerciseInLibrary,
  inferExerciseDefaultsFromName,
  mergeExerciseLibraryState,
  modeToDefaultEffort,
  removeCustomExerciseFromLibrary,
  updateExerciseDefaultEffortInLibrary,
  upsertExerciseInLibrary,
} from "./exercise-library";
import { calculateWorkload } from "./strength-workload-adapter";
import { resolveExerciseMetadataForBuilder } from "./workoutBuilderParser";
import { sampleAthletes, type Workout } from "./training";

test("STOCK_EXERCISES seeds all required canonical movements across the 4 categories", () => {
  const requiredNames = [
    "Back Squat",
    "Front Squat",
    "Trap Bar Deadlift",
    "Romanian Deadlift",
    "Single-Leg Romanian Deadlift",
    "Bulgarian Split Squat",
    "Bench Press",
    "Incline Dumbbell Press",
    "Overhead Press",
    "Barbell Row",
    "Pull-Up",
    "Bicep Curl",
    "Tricep Pushdown",
    "Squat Jump",
    "Broad Jump",
    "Box Jump",
    "Bounding",
    "Med Ball Slam",
    "Pallof Press",
    "Wide Base Diagonal Chop",
    "Front Plank",
    "Hip Flexor Stretch",
  ];

  for (const name of requiredNames) {
    const found = findExerciseInLibrary(STOCK_EXERCISES, name);
    assert.ok(found, `Expected stock seed to include "${name}"`);
    assert.equal(found.isStock, true);
    assert.ok(found.id.startsWith("stock-"));
    assert.ok(typeof found.eTier === "number");
    assert.ok(typeof found.mTier === "number");
    assert.ok(typeof found.bodyweightFactor === "number");
  }

  const categories = new Set(STOCK_EXERCISES.map((ex) => ex.category));
  assert.deepEqual(
    ["Strength", "Power/Plyo", "Core", "Mobility/Isometric"].every((c) =>
      categories.has(c as never),
    ),
    true,
  );
});

test("effort conversions and smart defaults infer category, loadBasis, tiers, and plyoRating accurately", () => {
  assert.deepEqual(effortLabelToMode("Max Effort (ME)"), { effortMode: "ME", isPrep: false });
  assert.deepEqual(effortLabelToMode("Repetition Effort (RE)"), {
    effortMode: "RE",
    isPrep: false,
  });
  assert.deepEqual(effortLabelToMode("Dynamic Effort (DE)"), { effortMode: "DE", isPrep: false });
  assert.deepEqual(effortLabelToMode("Isometric / Mobility"), { effortMode: "RE", isPrep: true });

  assert.equal(modeToDefaultEffort("ME", false), "Max Effort (ME)");
  assert.equal(modeToDefaultEffort("RE", false), "Repetition Effort (RE)");
  assert.equal(modeToDefaultEffort("DE", false), "Dynamic Effort (DE)");
  assert.equal(modeToDefaultEffort("RE", true), "Isometric / Mobility");

  const squatDefaults = inferExerciseDefaultsFromName("Zercher Squat");
  assert.equal(squatDefaults.category, "Strength");
  assert.equal(squatDefaults.defaultEffort, "Max Effort (ME)");
  assert.equal(squatDefaults.loadBasis, "1rm");
  assert.equal(squatDefaults.eTier, 1.4);

  const jumpDefaults = inferExerciseDefaultsFromName("Lateral Skater Hop");
  assert.equal(jumpDefaults.category, "Power/Plyo");
  assert.equal(jumpDefaults.defaultEffort, "Dynamic Effort (DE)");
  assert.equal(jumpDefaults.deSubType, "DE_plyo");
  assert.ok((jumpDefaults.plyoRating ?? 0) > 0);

  const plankDefaults = inferExerciseDefaultsFromName("Side Plank");
  assert.equal(plankDefaults.category, "Core");
  assert.equal(plankDefaults.defaultEffort, "Isometric / Mobility");
  assert.equal(plankDefaults.loadBasis, "time_only");
});

test("create, duplicate, edit, delete, and stock-override persistence roundtrip cleanly without deleting stock movements", () => {
  let lib = [...STOCK_EXERCISES];

  // Create custom exercise
  const custom = createCustomExerciseRecord(
    {
      name: "Cossack Squat",
      category: "Strength",
      defaultEffort: "Repetition Effort (RE)",
      loadBasis: "external_only",
      eTier: 1.2,
      mTier: 1.2,
      isUnilateral: true,
      plyoRating: null,
      bodyweightFactor: 0.88,
      videoUrl: "https://example.com/cossack",
    },
    lib,
  );
  lib = upsertExerciseInLibrary(lib, custom);
  assert.equal(custom.isStock, false);
  assert.ok(findExerciseInLibrary(lib, "Cossack Squat"));

  // Edit stock exercise defaultEffort & videoUrl
  const squat = findExerciseInLibrary(lib, "Back Squat")!;
  const updatedSquat = {
    ...squat,
    defaultEffort: "Dynamic Effort (DE)" as const,
    deSubType: "DE_loaded" as const,
    videoUrl: "https://example.com/back-squat",
  };
  lib = upsertExerciseInLibrary(lib, updatedSquat);

  // Duplicate stock exercise -> produces a custom exercise
  const dup = duplicateExerciseInLibrary(lib, updatedSquat);
  lib = dup.nextLibrary;
  assert.equal(dup.created.isStock, false);
  assert.equal(dup.created.name, "Back Squat (Copy)");

  // Attempt to delete stock exercise -> ignored; delete custom exercise -> succeeds
  const afterBlockedDelete = removeCustomExerciseFromLibrary(lib, squat.id);
  assert.equal(afterBlockedDelete.length, lib.length);
  lib = removeCustomExerciseFromLibrary(lib, dup.created.id);
  assert.equal(findExerciseInLibrary(lib, "Back Squat (Copy)"), undefined);

  // Persistence roundtrip preserves custom exercise + stock override
  const persisted = extractPersistedExerciseState(lib, STOCK_EXERCISES);
  assert.ok(persisted.stockOverrides[squat.id]);
  assert.equal(persisted.customExercises.length, 1);

  const rehydrated = mergeExerciseLibraryState(STOCK_EXERCISES, persisted);
  const rehydratedSquat = findExerciseInLibrary(rehydrated, "Back Squat")!;
  const rehydratedCustom = findExerciseInLibrary(rehydrated, "Cossack Squat")!;
  assert.equal(rehydratedSquat.defaultEffort, "Dynamic Effort (DE)");
  assert.equal(rehydratedSquat.videoUrl, "https://example.com/back-squat");
  assert.equal(rehydratedCustom.isStock, false);
  assert.equal(rehydratedCustom.videoUrl, "https://example.com/cossack");
});

test("updating an exercise defaultEffort propagates immediately to builder resolution and Calibrated v1 workload calculation", () => {
  const { updated, nextLibrary } = updateExerciseDefaultEffortInLibrary(
    STOCK_EXERCISES,
    "Back Squat",
    "Dynamic Effort (DE)",
    "DE_loaded",
  );
  assert.equal(updated.defaultEffort, "Dynamic Effort (DE)");

  const resolved = resolveExerciseMetadataForBuilder("Back Squat", {}, nextLibrary);
  assert.equal(resolved.effortMode, "DE");
  assert.equal(resolved.deSubType, "DE_loaded");

  const workout: Workout = {
    id: "w-effort-sync",
    name: "Speed Squat",
    category: "Power",
    blocks: [
      {
        id: "b1",
        exercise: "Back Squat",
        percent: 60,
        effort: "",
        roundInterval: 90,
        sets: [{ reps: 2, weight: null, done: false, interval: 0, workSeconds: 0, percent: 60 }],
      },
    ],
  };

  const stockLoad = calculateWorkload(workout, sampleAthletes[0]!, "planned", STOCK_EXERCISES);
  const deLoad = calculateWorkload(workout, sampleAthletes[0]!, "planned", nextLibrary);
  assert.notEqual(deLoad.S_neuro, stockLoad.S_neuro);
  assert.ok(deLoad.S_neuro > stockLoad.S_neuro);
  assert.equal(deLoad.S_mech, stockLoad.S_mech);
});
