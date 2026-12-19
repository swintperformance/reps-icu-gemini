import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  canSwitchRoleFor,
  resolveEffectiveRole,
  resolvePostAuthPath,
} from "./auth";
import {
  inferExerciseDefaultsFromName,
  isSafeMediaUrl,
  toYouTubeNoCookieEmbedUrl,
} from "./exercise-library";
import {
  calcSetMechanicalStress,
  calcSetMetabolicStress,
  calcSetNeuromuscularStress,
  inferExerciseMetadata,
  type SetLoadInput,
} from "./strengthWorkload";
import {
  mapExerciseToSupabasePayload,
  mapMaxReviewQueueRow,
  mapScheduledWorkoutRow,
  mapSupabaseExerciseRow,
  parseFlagReason,
  serializeFlagReason,
} from "./supabase-mappers";

describe("Calibrated v2 rep_multiplier (bilateral 2-Way / 3-Way raises)", () => {
  it("applies rep_multiplier to S_met and S_mech without triggering unilateral U=1.70 in S_neuro", () => {
    const base: SetLoadInput = {
      exerciseName: "DB 2-Way Raise",
      effortMode: "RE",
      eTier: 0.45,
      fStruct: 0.45,
      mTier: 0.45,
      isUnilateral: false,
      implementCount: 2,
      repMultiplier: 1,
      bodyweightFactor: 0,
      weightUnit: "lb",
      reps: 10,
      externalLoad: 15,
      restMinutes: 1,
      rirEnd: 3,
    };
    const twoWay: SetLoadInput = { ...base, repMultiplier: 2 };
    const threeWay: SetLoadInput = { ...base, repMultiplier: 3 };
    const unilateral: SetLoadInput = { ...base, isUnilateral: true, unilateralEa: true, repMultiplier: 1 };

    // S_neuro must NOT change for bilateral multi-way raises (no false U=1.70)
    assert.equal(calcSetNeuromuscularStress(twoWay), calcSetNeuromuscularStress(base));
    assert.equal(calcSetNeuromuscularStress(threeWay), calcSetNeuromuscularStress(base));
    // Confirm true unilateral ea STILL applies U=1.70
    assert.ok(Math.abs(calcSetNeuromuscularStress(unilateral) / calcSetNeuromuscularStress(base) - 1.7) < 1e-6);

    // S_met and S_mech scale linearly with rep_multiplier
    assert.ok(Math.abs(calcSetMetabolicStress(twoWay) / calcSetMetabolicStress(base) - 2) < 1e-6);
    assert.ok(Math.abs(calcSetMetabolicStress(threeWay) / calcSetMetabolicStress(base) - 3) < 1e-6);
    assert.ok(Math.abs(calcSetMechanicalStress(twoWay) / calcSetMechanicalStress(base) - 2) < 1e-6);
    assert.ok(Math.abs(calcSetMechanicalStress(threeWay) / calcSetMechanicalStress(base) - 3) < 1e-6);
  });

  it("infers 2-Way and 3-Way raises as bilateral with repMultiplier 2 or 3", () => {
    const twoMeta = inferExerciseMetadata("DB 2-Way Shoulder Raise");
    const threeMeta = inferExerciseMetadata("Cable 3-Way Raise");
    assert.equal(twoMeta.isUnilateral, false);
    assert.equal(twoMeta.repMultiplier, 2);
    assert.equal(threeMeta.isUnilateral, false);
    assert.equal(threeMeta.repMultiplier, 3);

    const defaults = inferExerciseDefaultsFromName("DB 3-Way Raise");
    assert.equal(defaults.isUnilateral, false);
    assert.equal(defaults.repMultiplier, 3);
  });
});

describe("Media & YouTube youtube-nocookie.com URL helpers", () => {
  it("converts valid YouTube URLs to youtube-nocookie.com embeds", () => {
    assert.equal(
      toYouTubeNoCookieEmbedUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ"),
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0",
    );
    assert.equal(
      toYouTubeNoCookieEmbedUrl("https://youtu.be/dQw4w9WgXcQ?t=42"),
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0",
    );
    assert.equal(
      toYouTubeNoCookieEmbedUrl("https://youtube.com/shorts/dQw4w9WgXcQ"),
      "https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0",
    );
  });

  it("blocks unsafe protocols and invalid hosts/IDs", () => {
    assert.equal(isSafeMediaUrl("javascript:alert(1)"), null);
    assert.equal(isSafeMediaUrl("data:text/html,<script>alert(1)</script>"), null);
    assert.equal(toYouTubeNoCookieEmbedUrl("javascript:alert(1)"), null);
    assert.equal(toYouTubeNoCookieEmbedUrl("https://evil.example/watch?v=dQw4w9WgXcQ"), null);
    assert.equal(toYouTubeNoCookieEmbedUrl("https://www.youtube.com/watch?v=bad"), null);
  });
});

describe("Auth roles (athlete, coach, both)", () => {
  it("resolves effective role respecting profiles.role and user_roles", () => {
    assert.equal(resolveEffectiveRole(["athlete"], "athlete"), "athlete");
    assert.equal(resolveEffectiveRole(["coach"], "coach"), "coach");
    assert.equal(resolveEffectiveRole(["coach"], "both"), "both");
    assert.equal(resolveEffectiveRole(["coach", "athlete"], "athlete"), "both");
    assert.equal(resolveEffectiveRole([], "both"), "both");
    assert.equal(resolveEffectiveRole([], null), "athlete");
  });

  it("enables role switching only for both accounts and routes athletes to /athlete", () => {
    assert.equal(canSwitchRoleFor("both"), true);
    assert.equal(canSwitchRoleFor("coach"), false);
    assert.equal(canSwitchRoleFor("athlete"), false);
    assert.equal(resolvePostAuthPath("athlete"), "/athlete");
    assert.equal(resolvePostAuthPath("athlete", "/programs"), "/athlete");
    assert.equal(resolvePostAuthPath("coach"), "/");
    assert.equal(resolvePostAuthPath("both"), "/");
  });
});

describe("Live Supabase row mappers", () => {
  it("maps public.exercises columns including rep_multiplier, f_struct, f_bw, media URLs", () => {
    const mapped = mapSupabaseExerciseRow({
      id: "ex-1",
      coach_id: null,
      name: "DB 2-Way Raise",
      category: "Strength",
      e_tier: 0.45,
      m_tier: 0.45,
      default_effort_mode: "RE",
      de_sub_type: null,
      is_unilateral: false,
      implement_count: 2,
      rep_multiplier: 2,
      f_struct: 0.5,
      f_bw: 0.1,
      base_intensity: 0.65,
      default_plyo_rating: null,
      default_load_type: "external_only",
      default_reps: "10-12",
      default_rest_seconds: 60,
      description: "Controlled lateral and front raise.",
      preview_gif_url: "https://cdn.example.com/raise.gif",
      video_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    });

    assert.equal(mapped.isStock, true);
    assert.equal(mapped.repMultiplier, 2);
    assert.equal(mapped.implementCount, 2);
    assert.equal(mapped.fStruct, 0.5);
    assert.equal(mapped.bodyweightFactor, 0.1);
    assert.equal(mapped.baseIntensity, 0.65);
    assert.equal(mapped.defaultReps, "10-12");
    assert.equal(mapped.defaultRestSeconds, 60);
    assert.equal(mapped.previewGifUrl, "https://cdn.example.com/raise.gif");
    assert.equal(mapped.videoUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");

    const payload = mapExerciseToSupabasePayload(mapped, "coach-uuid");
    assert.equal(payload.rep_multiplier, 2);
    assert.equal(payload.f_struct, 0.5);
    assert.equal(payload.f_bw, 0.1);
    assert.equal(payload.implement_count, 2);
  });

  it("round-trips max_review_queue flag_reason warnings and maps rejected -> dismissed", () => {
    const warnings = [
      { code: "large_jump" as const, severity: "high" as const, message: "+22% jump vs saved 1RM" },
      { code: "high_reps" as const, severity: "warning" as const, message: "14 reps logged" },
    ];
    const serialized = serializeFlagReason(warnings);
    assert.deepEqual(parseFlagReason(serialized), warnings);

    const review = mapMaxReviewQueueRow(
      {
        id: "rev-1",
        athlete_id: "ath-1",
        exercise_name: "Back Squat",
        test_mode: "rep_out",
        unit: "lb",
        current_one_rm: 300,
        proposed_one_rm: 366,
        flag_reason: serialized,
        status: "rejected",
        reviewed_at: "2026-12-19T00:00:00Z",
        reviewed_by: "coach-1",
        created_at: "2026-12-18T12:00:00Z",
      },
      new Map([["ath-1", "Jordan"]]),
    );

    assert.equal(review.athleteName, "Jordan");
    assert.equal(review.testMode, "rep_out");
    assert.equal(review.deltaPct, 22);
    assert.equal(review.status, "dismissed");
    assert.equal(review.warnings.length, 2);
  });

  it("maps scheduled_workouts using prescribed_blocks when logged_blocks is empty", () => {
    const mapped = mapScheduledWorkoutRow(
      {
        id: "sw-1",
        athlete_id: "ath-1",
        source_program_id: "prog-1",
        scheduled_date: "2026-12-20",
        day_slot: "D1",
        week_number: 2,
        mesocycle_index: 1,
        title: "Lower A",
        prescribed_blocks: [],
        logged_blocks: [],
        planned_mech_stress: 120,
        planned_met_stress: 95,
        planned_neuro_stress: 14,
        completed_mech_stress: null,
        completed_met_stress: null,
        completed_neuro_stress: null,
        elapsed_seconds: 0,
        paused_seconds: 0,
        completed_at: null,
      },
      new Map([["prog-1", "Strength Base"]]),
    );

    assert.equal(mapped.programName, "Strength Base");
    assert.equal(mapped.dayOffset, 8);
    assert.equal(mapped.status, "not_started");
    assert.equal(mapped.completed, false);
  });
});
