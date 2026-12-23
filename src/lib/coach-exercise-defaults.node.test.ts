import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  COACH_EXERCISE_ATTRIBUTE_TOKENS,
  builderAttrsToCoachTokens,
  coachTokensToBuilderAttrs,
  normalizeCoachAttributeTokens,
  resolveEffectiveDefaultAttributes,
  type Exercise,
} from "./exercise-library";
import { resolveActiveExerciseAttributes, swapExerciseInBlock } from "./workoutBuilderParser";
import { calculateWorkload } from "./strength-workload-adapter";
import { mapSupabaseExerciseRow } from "./supabase-mappers";
import type { Athlete, Block, Workout } from "./training";

const SAMPLE_BACK_SQUAT: Exercise = {
  id: "ex-back-squat",
  name: "Back Squat",
  category: "Strength",
  isStock: true,
  defaultEffort: "Max Effort (ME)",
  loadBasis: "1rm",
  implementCount: 1,
  eTier: 1.4,
  fStruct: 1.4,
  mTier: 1.35,
  isUnilateral: false,
  plyoRating: null,
  bodyweightFactor: 0.88,
  defaultAttributes: ["pct_1rm", "reps", "rest"],
};

const REF_ATHLETE: Athlete = {
  id: "ath-1",
  name: "Test Athlete",
  initials: "TA",
  sport: "Strength",
  dob: "1998-01-01",
  bodyweight: 185,
  unit: "lb",
  roundingIncrement: 5,
  program: "Test",
  maxes: { "Back Squat": 315 },
  color: "mint",
};

describe("coach_exercise_defaults resolution", () => {
  it("normalizes only the 6 allowed tokens in canonical order and ignores unknown tokens", () => {
    assert.deepEqual(COACH_EXERCISE_ATTRIBUTE_TOKENS, [
      "interval",
      "pct_1rm",
      "weight",
      "reps",
      "distance_or_time",
      "rest",
    ]);

    assert.deepEqual(
      normalizeCoachAttributeTokens(["rest", "INVALID", "reps", "interval", "reps", "rir"]),
      ["interval", "reps", "rest"],
    );
    assert.equal(normalizeCoachAttributeTokens(["invalid", ""]), null);
    assert.equal(normalizeCoachAttributeTokens([]), null);
    assert.equal(normalizeCoachAttributeTokens(null), null);
  });

  it("resolves coachOverride?.default_attributes ?? exercise.defaultAttributes ?? metadata fallback", () => {
    // Coach override wins over bank default_attributes
    assert.deepEqual(
      resolveEffectiveDefaultAttributes(SAMPLE_BACK_SQUAT, ["weight", "reps", "interval"]),
      ["interval", "weight", "reps"],
    );
    assert.deepEqual(
      resolveEffectiveDefaultAttributes(SAMPLE_BACK_SQUAT, {
        default_attributes: ["distance_or_time"],
      }),
      ["distance_or_time"],
    );

    // Without override (e.g. after reset), falls back to bank default_attributes
    assert.deepEqual(resolveEffectiveDefaultAttributes(SAMPLE_BACK_SQUAT, null), [
      "pct_1rm",
      "reps",
      "rest",
    ]);

    // Without bank default_attributes, derives clean fallback from locked metadata
    const withoutBankAttrs: Exercise = { ...SAMPLE_BACK_SQUAT, defaultAttributes: null };
    assert.deepEqual(resolveEffectiveDefaultAttributes(withoutBankAttrs, null), [
      "pct_1rm",
      "reps",
    ]);

    const mpEx: Exercise = {
      ...withoutBankAttrs,
      id: "ex-mp",
      name: "World Greatest Stretch",
      defaultEffort: "Movement Prep (MP)",
      loadBasis: "time_only",
    };
    assert.deepEqual(resolveEffectiveDefaultAttributes(mpEx, null), ["interval"]);
  });

  it("maps tokens cleanly between DB format and builder attribute keys", () => {
    const builderAttrs = coachTokensToBuilderAttrs([
      "interval",
      "pct_1rm",
      "weight",
      "reps",
      "distance_or_time",
      "rest",
    ]);
    assert.deepEqual(builderAttrs, [
      "percent",
      "weight",
      "reps",
      "time",
      "interval",
      "restInterval",
    ]);
    assert.deepEqual(builderAttrsToCoachTokens(builderAttrs), [
      "interval",
      "pct_1rm",
      "weight",
      "reps",
      "distance_or_time",
      "rest",
    ]);
  });

  it("maps default_attributes from Supabase exercise rows", () => {
    const mapped = mapSupabaseExerciseRow({
      id: "ex-1",
      coach_id: null,
      name: "Back Squat",
      category: "Strength",
      e_tier: 1.4,
      m_tier: 1.35,
      default_effort_mode: "ME",
      de_sub_type: null,
      is_unilateral: false,
      default_plyo_rating: null,
      default_load_type: "1rm",
      default_attributes: ["pct_1rm", "reps", "bad_token"],
    });
    assert.deepEqual(mapped.defaultAttributes, ["pct_1rm", "reps"]);
  });

  it("applies coach overrides in resolveActiveExerciseAttributes and swapExerciseInBlock while preserving explicit row attributes", () => {
    const itemWithoutAttrs = {
      exercise: "Back Squat",
      effort: "ME",
      percent: 80,
      effortMode: "ME" as const,
      sets: [{ reps: 5, weight: 250, weightSource: "1rm" as const, done: false, interval: 0, workSeconds: 0 }],
    };

    assert.deepEqual(
      resolveActiveExerciseAttributes(itemWithoutAttrs, {
        savedExercise: SAMPLE_BACK_SQUAT,
        coachOverride: ["weight", "reps", "interval"],
      }),
      ["weight", "reps", "interval"],
    );

    assert.deepEqual(
      resolveActiveExerciseAttributes(itemWithoutAttrs, {
        savedExercise: SAMPLE_BACK_SQUAT,
        coachOverride: null,
      }),
      ["percent", "reps", "restInterval"],
    );

    assert.deepEqual(
      resolveActiveExerciseAttributes(
        { ...itemWithoutAttrs, attributes: ["time"] },
        {
          savedExercise: SAMPLE_BACK_SQUAT,
          coachOverride: ["weight", "reps"],
        },
      ),
      ["time"],
    );

    const starterBlock: Block = {
      id: "b1",
      title: "Main Lift",
      exercise: "Placeholder",
      percent: null,
      effort: "RE",
      sets: [{ reps: 5, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 }],
    };
    const swapped = swapExerciseInBlock(
      starterBlock,
      0,
      "Back Squat",
      [SAMPLE_BACK_SQUAT],
      { "ex-back-squat": ["weight", "reps", "interval"] },
    );
    assert.deepEqual(swapped.attributes, ["weight", "reps", "interval"]);
  });

  it("keeps Workload v2 stress identical regardless of defaultAttributes override", () => {
    const workout: Workout = {
      id: "w-1",
      name: "Squat Day",
      category: "Strength",
      blocks: [
        {
          id: "b-1",
          title: "Primary",
          exercise: "Back Squat",
          percent: 80,
          effort: "ME",
          effortMode: "ME",
          sets: [
            { reps: 5, weight: 250, weightSource: "1rm", done: true, interval: 180, workSeconds: 0 },
          ],
        },
      ],
    };

    const baseline = calculateWorkload(workout, REF_ATHLETE, "completed", [SAMPLE_BACK_SQUAT]);
    const withDifferentAttrs = calculateWorkload(workout, REF_ATHLETE, "completed", [
      { ...SAMPLE_BACK_SQUAT, defaultAttributes: ["interval"] },
    ]);

    assert.equal(withDifferentAttrs.S_mech, baseline.S_mech);
    assert.equal(withDifferentAttrs.S_neuro, baseline.S_neuro);
    assert.equal(withDifferentAttrs.S_met, baseline.S_met);
  });
});
