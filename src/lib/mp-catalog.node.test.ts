import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DEFAULT_EFFORT_OPTIONS,
  compactEffortBadge,
  effortLabelToMode,
  exerciseRequiresWeight,
  modeToDefaultEffort,
  type Exercise,
} from "./exercise-library";
import {
  DEFAULT_MP_REST_SECONDS,
  DEFAULT_MP_WORK_SECONDS,
  normalizeWorkRestInterval,
  resolveBlockTimer,
} from "./session-timer";
import {
  MP_LIGHT_F_STRUCT,
  calcSetMechanicalStress,
  calcSetMetabolicStress,
  calcSetNeuromuscularStress,
  inferExerciseMetadata,
  parseWorkoutLineToSets,
} from "./strengthWorkload";
import { calculateWorkload } from "./strength-workload-adapter";
import { mapExerciseToSupabasePayload, mapSupabaseExerciseRow } from "./supabase-mappers";
import {
  applyEffortPresetToBlockItem,
  resolveActiveExerciseAttributes,
  resolveExerciseMetadataForBuilder,
} from "./workoutBuilderParser";
import type { Athlete, Block } from "./training";

const testAthlete: Athlete = {
  id: "ath-mp-1",
  name: "Test Athlete",
  initials: "TA",
  sport: "Strength",
  dob: "1998-01-01",
  bodyweight: 180,
  unit: "lb",
  roundingIncrement: 5,
  program: "Prep",
  maxes: {},
  color: "mint",
};

describe("v5 MP (Movement Prep) catalog support", () => {
  it("exposes MP as a first-class effort mode in options, labels, badges, and Supabase mapping", () => {
    assert.ok(DEFAULT_EFFORT_OPTIONS.includes("Movement Prep (MP)"));
    assert.deepEqual(effortLabelToMode("Movement Prep (MP)"), { effortMode: "MP", isPrep: true });
    assert.deepEqual(effortLabelToMode("MP"), { effortMode: "MP", isPrep: true });
    assert.equal(modeToDefaultEffort("MP", true), "Movement Prep (MP)");
    assert.equal(compactEffortBadge("Movement Prep (MP)"), "MP");
    assert.equal(compactEffortBadge("MP"), "MP");

    const mapped = mapSupabaseExerciseRow({
      id: "ex-mp-banded-pullapart",
      coach_id: null,
      name: "Banded Pull-Apart",
      category: "Mobility/Isometric",
      e_tier: 0,
      m_tier: 0.25,
      default_effort_mode: "MP",
      de_sub_type: null,
      is_unilateral: false,
      implement_count: 1,
      requires_weight: true,
      default_load_type: "band",
      default_plyo_rating: null,
      default_rest_seconds: 20,
    });
    assert.equal(mapped.defaultEffort, "Movement Prep (MP)");
    assert.equal(mapped.requiresWeight, true);
    assert.equal(mapped.defaultLoadType, "band");
    assert.equal(mapped.defaultRestSeconds, 20);

    const payload = mapExerciseToSupabasePayload(mapped, "coach-1");
    assert.equal(payload.default_effort_mode, "MP");
    assert.equal(payload.requires_weight, true);
  });

  it("computes MP workload math: sNeuro=0, sMet=0.25*(workSeconds/60) with rep fallback, sMech=0 unloaded or light F_struct loaded", () => {
    const unloadedWork = {
      effortMode: "MP" as const,
      eTier: 0,
      mTier: 0.25,
      reps: 1,
      workSeconds: 60,
      externalLoad: 0,
    };
    assert.equal(calcSetNeuromuscularStress(unloadedWork), 0);
    assert.equal(calcSetMetabolicStress(unloadedWork), 0.25);
    assert.equal(calcSetMechanicalStress(unloadedWork), 0);

    const unloadedRepFallback = {
      effortMode: "MP" as const,
      eTier: 0,
      mTier: 0.25,
      reps: 10,
      workSeconds: 0,
    };
    assert.equal(calcSetNeuromuscularStress(unloadedRepFallback), 0);
    assert.equal(calcSetMetabolicStress(unloadedRepFallback), 0.25 * 0.5);
    assert.equal(calcSetMechanicalStress(unloadedRepFallback), 0);

    const loadedMp = {
      effortMode: "MP" as const,
      eTier: 0,
      mTier: 0.25,
      fStruct: 0.3,
      reps: 8,
      workSeconds: 30,
      externalLoad: 25,
      implementCount: 2 as const,
      weightUnit: "lb" as const,
    };
    assert.equal(calcSetNeuromuscularStress(loadedMp), 0);
    assert.equal(calcSetMetabolicStress(loadedMp), 0.125);
    const expectedMech = 0.3 * 8 * Math.pow(50 / 200, 1.25);
    assert.ok(Math.abs(calcSetMechanicalStress(loadedMp) - expectedMech) < 1e-6);

    const loadedDefaultFStruct = {
      ...loadedMp,
      fStruct: 0,
    };
    const expectedLight = MP_LIGHT_F_STRUCT * 8 * Math.pow(50 / 200, 1.25);
    assert.ok(Math.abs(calcSetMechanicalStress(loadedDefaultFStruct) - expectedLight) < 1e-6);

    const meta = inferExerciseMetadata("Hip Flexor Stretch");
    assert.equal(meta.defaultEffortMode, "MP");
    assert.equal(meta.isPrep, true);

    const parsed = parseWorkoutLineToSets("Monster Walk [MP] | 2x12");
    assert.equal(parsed[0]?.effortMode, "MP");
  });

  it("defaults MP exercises to Work / Rest Interval mode with workSeconds + restSeconds = intervalSeconds", () => {
    const timing = normalizeWorkRestInterval(DEFAULT_MP_WORK_SECONDS, DEFAULT_MP_REST_SECONDS);
    assert.equal(timing.workSeconds + timing.restIntervalSec, timing.intervalSec);
    assert.equal(timing.interval, timing.intervalSec);

    const stretchLib: Exercise[] = [
      {
        id: "ex-stretch",
        name: "World's Greatest Stretch",
        category: "Mobility/Isometric",
        isStock: true,
        defaultEffort: "Movement Prep (MP)",
        loadBasis: "time_only",
        requiresWeight: false,
        defaultLoadType: "none",
        defaultRestSeconds: 15,
        implementCount: 1,
        eTier: 0,
        fStruct: 0,
        mTier: 0.25,
        isUnilateral: true,
        plyoRating: null,
        bodyweightFactor: 0,
      },
    ];

    const resolvedMeta = resolveExerciseMetadataForBuilder(
      "World's Greatest Stretch",
      {},
      stretchLib,
    );
    assert.equal(resolvedMeta.effortMode, "MP");

    const starter: Block = {
      id: "b-mp-1",
      exercise: "World's Greatest Stretch",
      percent: null,
      effort: "RE",
      effortMode: "RE",
      roundInterval: null,
      sets: [
        { reps: 8, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
      ],
    };

    const mpBlock = applyEffortPresetToBlockItem(starter, 0, "movement", stretchLib);
    assert.equal(mpBlock.effortMode, "MP");
    assert.equal(mpBlock.effort, "MP");
    assert.deepEqual(resolveActiveExerciseAttributes(mpBlock), [
      "time",
      "interval",
      "restInterval",
    ]);
    const s0 = mpBlock.sets[0]!;
    assert.equal(s0.workSeconds, 30);
    assert.equal(s0.restIntervalSec, 15);
    assert.equal(s0.intervalSec, 45);
    assert.equal(s0.interval, 45);

    const timer = resolveBlockTimer(mpBlock);
    assert.equal(timer.mode, "work_rest");
    assert.equal(timer.workIntervalSec, 30);
    assert.equal(timer.restIntervalSec, 15);

    const load = calculateWorkload(
      { id: "w-mp", name: "Warmup", category: "Mobility/Isometric", blocks: [mpBlock] },
      testAthlete,
      "planned",
      stretchLib,
    );
    assert.equal(load.S_neuro, 0);
    assert.equal(load.S_mech, 0);
    assert.equal(load.S_met, 0.125);
    assert.equal(load.unknownLoads, 0);
  });

  it("determines required Weight column accurately without defaulting missing 1RM to 0 or NaN", () => {
    assert.equal(
      exerciseRequiresWeight(
        { percent: null, sets: [] },
        { requiresWeight: true, defaultLoadType: "none", loadBasis: "time_only" },
      ),
      true,
    );
    assert.equal(
      exerciseRequiresWeight(
        { percent: null, sets: [] },
        { requiresWeight: false, defaultLoadType: "dumbbell", loadBasis: "time_only" },
      ),
      true,
    );
    assert.equal(
      exerciseRequiresWeight(
        { percent: null, sets: [] },
        { requiresWeight: false, defaultLoadType: "none", loadBasis: "time_only" },
      ),
      false,
    );
    assert.equal(
      exerciseRequiresWeight(
        { percent: 75, sets: [{ weight: null }] },
        { requiresWeight: false, defaultLoadType: "none", loadBasis: "time_only" },
      ),
      true,
    );
  });
});
