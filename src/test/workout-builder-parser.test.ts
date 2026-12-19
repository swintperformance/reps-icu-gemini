import { describe, expect, it } from "vitest";
import { sessionSteps } from "@/lib/session-timer";
import { calculateWorkload } from "@/lib/strength-workload-adapter";
import { exerciseInputMode, sampleAthletes, sampleExercises } from "@/lib/training";
import {
  SAMPLE_TEXT_BUILDER_WORKOUT,
  applyProgramProgression,
  parseIntervalDurationSeconds,
  parseWorkoutText,
  projectRirFromIntensity,
  serializeWorkoutToText,
} from "@/lib/workoutBuilderParser";

describe("Deterministic text workout builder & parser", () => {
  const alex = sampleAthletes[0]!; // Has Back squat 315, Single-Leg RDL 180
  const emma = sampleAthletes[4]!; // Has empty maxes {}

  it("parses block headers (<Title> <rounds>x<interval>) with shared block timers and no sub-timers", () => {
    const result = parseWorkoutText(SAMPLE_TEXT_BUILDER_WORKOUT, {
      workoutName: "Lower & Power Prep",
      athlete: alex,
      library: sampleExercises,
    });

    expect(result.errors).toEqual([]);
    expect(result.workout.blocks).toHaveLength(3);

    const core = result.workout.blocks[0]!;
    expect(core.title).toBe("Core Preparation Block");
    expect(core.roundInterval).toBe(40);
    expect(core.sets).toHaveLength(3);
    expect(core.exercise).toBe("Wide Base Diagonal Chop R");
    expect(core.subExercises).toHaveLength(1);
    expect(core.subExercises?.[0]?.exercise).toBe("Wide Base Diagonal Chop L");
    expect(core.subExercises?.[0]?.sets).toHaveLength(3);
    expect(core.sets.every((s) => s.reps === 10 && s.interval === 0)).toBe(true);

    const power = result.workout.blocks[1]!;
    expect(power.title).toBe("Power Preparation Block");
    expect(power.roundInterval).toBe(40);
    expect(power.restAfterSeconds).toBe(30);
    expect(power.exercise).toBe("Squat Jump");
    expect(power.sets).toHaveLength(3);
    expect(power.sets.every((s) => s.reps === 3)).toBe(true);
    expect(power.subExercises?.[0]?.exercise).toBe("MB Slam");
    expect(power.subExercises?.[0]?.sets).toHaveLength(3);
    expect(
      power.subExercises?.[0]?.sets.every(
        (s) => s.weight === 10 && s.externalUnit === "lb" && s.reps === 3,
      ),
    ).toBe(true);

    const strength = result.workout.blocks[2]!;
    expect(strength.title).toBe("Tier 1 Strength Block");
    expect(strength.roundInterval).toBe(240);
    expect(strength.sets).toHaveLength(4);
    expect(strength.subExercises).toHaveLength(2);
    expect(strength.subExercises?.[0]?.exercise).toBe("Single-Leg Romanian Deadlift");
    expect(strength.subExercises?.[0]?.sets).toHaveLength(4);
    expect(strength.subExercises?.[0]?.sets.every((s) => s.reps === 4)).toBe(true);
    expect(strength.subExercises?.[1]?.exercise).toBe("Hip Flexor Stretch");
    expect(strength.subExercises?.[1]?.sets).toHaveLength(4);
    expect(strength.subExercises?.[1]?.sets.every((s) => s.workSeconds === 20)).toBe(true);

    // Session steps share the block roundInterval window (no separate sub-timers for exercises/stretches inside blocks)
    const steps = sessionSteps(result.workout);
    // 3 core rounds + 3 power rounds + 1 rest (30s) + 4 strength rounds = 11 steps
    expect(steps).toHaveLength(11);
    expect(steps[0]?.intervalKind).toBe("block");
    expect(steps[0]?.baseSeconds).toBe(40);
    expect(steps[6]?.intervalKind).toBe("rest");
    expect(steps[6]?.baseSeconds).toBe(30);
    expect(steps[7]?.intervalKind).toBe("block");
    expect(steps[7]?.baseSeconds).toBe(240);
  });

  it("supports m/min, s/sec, compound intervals, and program-level cadence adjustments", () => {
    expect(parseIntervalDurationSeconds("4m")).toBe(240);
    expect(parseIntervalDurationSeconds("4min")).toBe(240);
    expect(parseIntervalDurationSeconds("40s")).toBe(40);
    expect(parseIntervalDurationSeconds("40sec")).toBe(40);
    expect(parseIntervalDurationSeconds("1m30s")).toBe(90);

    const text = `Strength Block 4x4min
Back Squat 75%x5`;
    const adjusted = parseWorkoutText(text, {
      athlete: alex,
      cadenceSecondsDelta: -30,
    });
    expect(adjusted.workout.blocks[0]?.roundInterval).toBe(210);

    const scaled = parseWorkoutText(text, {
      athlete: alex,
      cadenceScale: 0.75,
    });
    expect(scaled.workout.blocks[0]?.roundInterval).toBe(180);
  });

  it("parses comma-separated multi-set %1RM ramps and shorthand while keeping weights blank/open when 1RM is missing", () => {
    const text = `Tier 1 Strength Block 4x4m
Back Squat 50%x4, 65%4, 90%x4, 90%x4`;

    const with1RM = parseWorkoutText(text, { athlete: alex });
    const setsWith1RM = with1RM.workout.blocks[0]!.sets;
    expect(setsWith1RM.map((s) => s.percent)).toEqual([50, 65, 90, 90]);
    expect(setsWith1RM.map((s) => s.weight)).toEqual([160, 205, 285, 285]);
    expect(setsWith1RM.every((s) => s.weightSource === "1rm")).toBe(true);
    expect(with1RM.workload.S_mech).toBeGreaterThan(0);
    expect(with1RM.workload.S_met).toBeGreaterThan(0);

    const without1RM = parseWorkoutText(text, { athlete: emma });
    const setsWithout1RM = without1RM.workout.blocks[0]!.sets;
    expect(setsWithout1RM.map((s) => s.percent)).toEqual([50, 65, 90, 90]);
    expect(setsWithout1RM.map((s) => s.weight)).toEqual([null, null, null, null]);
    expect(without1RM.exercises[0]?.hasMissing1RM).toBe(true);
    expect(without1RM.warnings.some((w) => w.includes("No saved 1RM"))).toBe(true);
    // Stress projections stay safe and non-zero from %1RM even without saved 1RM (within 5 lb rounding)
    expect(without1RM.workload.S_mech).toBeGreaterThan(6);
    expect(without1RM.workload.S_neuro).toBeGreaterThan(0);
    expect(Math.abs(without1RM.workload.S_neuro - with1RM.workload.S_neuro)).toBeLessThan(0.25);
    expect(Math.abs(without1RM.workload.S_met - with1RM.workload.S_met)).toBeLessThan(0.25);
    expect(without1RM.workload.unknownLoads).toBe(0);
  });

  it("resolves R/L unilateral sides, external lb/kg loads, input modes, and metadata tag overrides", () => {
    const text = `Prep 3x40s
Wide Base Diagonal Chop R x10 [E2, M2]
Wide Base Diagonal Chop L x10
Power 3x40s
Squat Jump x3 [DE_plyo, p=0.75]
MB Slam 10lbx3 [DE_ballistic, p=0.45]
Barbell Clean 70%x3 [DE_loaded, bilateral, e=1.5, m=1.2, 2 RIR]`;

    const parsed = parseWorkoutText(text, { athlete: alex, library: sampleExercises });
    expect(parsed.exercises[0]?.isUnilateral).toBe(true);
    expect(parsed.exercises[0]?.eTier).toBe(1.0);
    expect(parsed.exercises[0]?.mTier).toBe(1.0);
    expect(parsed.exercises[1]?.isUnilateral).toBe(true);

    const jumpBlock = parsed.workout.blocks[1]!;
    expect(exerciseInputMode(jumpBlock)).toBe("reps");
    expect(jumpBlock.deSubType).toBe("DE_plyo");
    expect(jumpBlock.plyoRating).toBe(0.75);

    const slamSub = jumpBlock.subExercises?.[0];
    if (!slamSub) throw new Error("Missing slam subExercise");
    expect(exerciseInputMode(slamSub)).toBe("weight-reps");
    expect(slamSub.deSubType).toBe("DE_ballistic");
    expect(slamSub.plyoRating).toBe(0.45);
    expect(slamSub.sets[0]?.weight).toBe(10);
    expect(slamSub.sets[0]?.externalUnit).toBe("lb");

    const cleanDiag = parsed.exercises[4]!;
    expect(cleanDiag.effortMode).toBe("DE");
    expect(cleanDiag.deSubType).toBe("DE_loaded");
    expect(cleanDiag.isUnilateral).toBe(false);
    expect(cleanDiag.eTier).toBe(1.5);
    expect(cleanDiag.mTier).toBe(1.2);
    expect(cleanDiag.rirOverridden).toBe(true);
    expect(cleanDiag.projectedRirs[0]).toBe(2);

    const load = calculateWorkload(parsed.workout, alex, "planned", sampleExercises);
    expect(load.S_mech).toBeGreaterThan(0);
    expect(load.S_met).toBeGreaterThan(0);
  });

  it("auto-projects RIR from %1RM and effort mode when not explicitly overridden", () => {
    expect(projectRirFromIntensity(90, "ME", 4)).toBeLessThan(projectRirFromIntensity(65, "ME", 4));
    expect(projectRirFromIntensity(50, "ME", 4)).toBe(4);
    expect(projectRirFromIntensity(60, "DE", 3)).toBe(4);

    const autoText = `Strength 3x3m
Back Squat 50%x4, 80%x4, 90%x4`;
    const autoParsed = parseWorkoutText(autoText, { athlete: alex });
    const rirs = autoParsed.exercises[0]!.projectedRirs;
    expect(autoParsed.exercises[0]!.rirOverridden).toBe(false);
    expect(rirs[0]!).toBeGreaterThan(rirs[2]!);

    const overrideText = `Strength 3x3m
Back Squat 80%x4 [rir=1.5]`;
    const overrideParsed = parseWorkoutText(overrideText, { athlete: alex });
    expect(overrideParsed.exercises[0]!.rirOverridden).toBe(true);
    expect(overrideParsed.exercises[0]!.projectedRirs).toEqual([1.5, 1.5, 1.5]);
  });

  it("roundtrips workouts with serializeWorkoutToText and progresses/deloads cleanly", () => {
    const parsed = parseWorkoutText(SAMPLE_TEXT_BUILDER_WORKOUT, {
      workoutName: "Day 1",
      athlete: alex,
    });
    const textOut = serializeWorkoutToText(parsed.workout);
    expect(textOut).toContain("Tier 1 Strength Block 4x4m");
    expect(textOut).toContain("Back Squat 50%x4, 65%x4, 90%x4, 90%x4");
    expect(textOut).toContain("Rest 30s");

    const progressed = applyProgramProgression(parsed.workout, {
      percentDelta: 2.5,
      workSecondsDelta: 5,
      roundIntervalDelta: -15,
    });
    expect(progressed.blocks[2]?.roundInterval).toBe(225);
    expect(progressed.blocks[2]?.sets.map((s) => s.percent)).toEqual([52.5, 67.5, 92.5, 92.5]);
    expect(progressed.blocks[2]?.subExercises?.[1]?.sets[0]?.workSeconds).toBe(25);

    const deloaded = applyProgramProgression(parsed.workout, { deload: true });
    expect(deloaded.blocks[2]?.sets).toHaveLength(3);
    expect(deloaded.blocks[2]?.subExercises?.[0]?.sets).toHaveLength(3);
    expect(deloaded.blocks[2]?.sets[0]?.percent).toBe(40);
  });
});
