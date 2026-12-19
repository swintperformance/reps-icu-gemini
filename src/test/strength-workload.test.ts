import { describe, expect, it } from "vitest";
import {
  buildThreeStressPmcSeries,
  calcSessionFatigueIndex,
  calcSetMechanicalStress,
  calcSetMetabolicStress,
  calcSetNeuromuscularStress,
  calcStaggeredFatigueOnDay,
  canViewMechanicalGraph,
  classifyFormZone,
  cumulativeRepEffort,
  evaluateMechanicalGraphVisibility,
  FORM_ZONE_METADATA,
  inferExerciseMetadata,
  parseWorkoutLineToSets,
  toggleAthleteMechanicalGraph,
} from "@/lib/strengthWorkload";
import {
  buildDailyStressInputs,
  buildPlannedDailyStressInputs,
  calculateWorkload,
  completedTrainingDays,
  dayIndex,
  sessionCompletionDate,
} from "@/lib/strength-workload-adapter";
import {
  sampleAthletes,
  sampleExercises,
  samplePrograms,
  assignProgram,
  type Workout,
} from "@/lib/training";
const athlete = sampleAthletes[0];
const program = samplePrograms[0];
if (!athlete || !program) throw new Error("Missing fixtures");
const a = athlete;
const first = assignProgram(program, a, "2026-11-28")[0];
if (!first) throw new Error("Missing session");
const session = first;
const input = {
  effortMode: "ME" as const,
  eTier: 1.4,
  mTier: 1.35,
  reps: 5,
  percent1RM: 0.75,
  rirEnd: 3,
  restMinutes: 2,
};

describe("Uploaded & Calibrated v2 neuromuscular/metabolic formulas", () => {
  it("uses cubic neuromuscular intensity and the ME rep effort table", () => {
    expect(calcSetNeuromuscularStress(input)).toBeCloseTo(1.4 * 0.75 ** 3 * 1.85);
  });
  it("uses metabolic tier, intensity, reps and rest density", () => {
    expect(calcSetMetabolicStress(input)).toBeCloseTo(1.35 * 5 * 0.875 * 1.4);
  });
  it("uses RE linear accumulation for neuromuscular stress", () => {
    expect(calcSetNeuromuscularStress({ ...input, effortMode: "RE" })).toBeCloseTo(
      1.4 * 0.75 ** 3 * 1.25,
    );
  });
  it("uses loaded DE intensity for neuromuscular stress", () => {
    expect(
      calcSetNeuromuscularStress({ ...input, effortMode: "DE", deSubType: "DE_loaded" }),
    ).toBeCloseTo(1.4 * Math.max(0.75 ** 3, 0.7 * 0.75 ** 1.5) * 1.35 * 3.25);
  });
  it("preserves RDL aliases and 2.5 lb rounding in the uploaded parser", () => {
    expect(
      parseWorkoutLineToSets("Barbell RDL | 3x5 @ 75%", {
        oneRmMap: { " Romanian Deadlift ": 275 },
        roundingIncrement: 2.5,
      })[0]?.prescribedWeight,
    ).toBe(207.5);
  });
});

describe("Calibrated v2 Workload Model & Formula Reference", () => {
  it("assigns exact Calibrated v2 E_tier, M_tier, and prep/unilateral classifications", () => {
    expect(inferExerciseMetadata("Back Squat")).toMatchObject({
      eTier: 1.4,
      mTier: 1.35,
      isUnilateral: false,
    });
    expect(inferExerciseMetadata("Bulgarian Split Squat")).toMatchObject({
      eTier: 1.2,
      mTier: 1.2,
      isUnilateral: true,
    });
    expect(inferExerciseMetadata("Single-Leg Romanian Deadlift")).toMatchObject({
      eTier: 1.2,
      mTier: 1.2,
      isUnilateral: true,
    });
    expect(inferExerciseMetadata("Pull-up")).toMatchObject({
      eTier: 1.0,
      mTier: 1.0,
      isUnilateral: false,
    });
    expect(inferExerciseMetadata("Bench Press")).toMatchObject({
      eTier: 0.85,
      mTier: 1.0,
      isUnilateral: false,
    });
    expect(inferExerciseMetadata("3-Pt Row")).toMatchObject({
      eTier: 0.85,
      mTier: 1.0,
      isUnilateral: true,
    });
    expect(inferExerciseMetadata("Leg Curl")).toMatchObject({ eTier: 0.6, mTier: 0.65 });
    expect(inferExerciseMetadata("Bicep Curl")).toMatchObject({ eTier: 0.45, mTier: 0.45 });
    expect(inferExerciseMetadata("Wide Base Diagonal Chop R")).toMatchObject({
      eTier: 0.4,
      mTier: 0.2,
      isUnilateral: true,
    });
    expect(inferExerciseMetadata("Hip Flexor Stretch")).toMatchObject({
      eTier: 0,
      mTier: 0.25,
      isPrep: true,
    });
  });

  it("computes ME cumulative RIR weights accurately for 0..5+ RIR and >5 reps, plus baseIntensity fallback", () => {
    expect(cumulativeRepEffort(4, 5)).toBeCloseTo(1.0); // 4 * 0.25 at 5+ RIR
    expect(cumulativeRepEffort(1, 0)).toBeCloseTo(1.4);
    expect(cumulativeRepEffort(6, 0)).toBeCloseTo(4.45 + 0.25);
    expect(
      calcSetNeuromuscularStress({
        effortMode: "ME",
        eTier: 1.2,
        mTier: 1.2,
        isUnilateral: true,
        reps: 4,
        percent1RM: null,
        baseIntensity: 0.7,
        rirEnd: 2,
      }),
    ).toBeCloseTo(1.2 * 1.7 * 0.7 ** 3 * 2.2);
  });

  it("steps up RE C_eff when approaching failure (<3 RIR) and supports baseIntensity", () => {
    const baseline = calcSetNeuromuscularStress({
      effortMode: "RE",
      eTier: 0.85,
      mTier: 1.0,
      reps: 6,
      percent1RM: 0.7,
      rirEnd: 4,
    });
    const nearFailure = calcSetNeuromuscularStress({
      effortMode: "RE",
      eTier: 0.85,
      mTier: 1.0,
      reps: 6,
      percent1RM: 0.7,
      rirEnd: 1,
    });
    expect(baseline).toBeCloseTo(0.85 * 0.7 ** 3 * (0.25 * 6));
    expect(nearFailure).toBeGreaterThan(baseline);
    expect(nearFailure).toBeCloseTo(0.85 * 0.7 ** 3 * cumulativeRepEffort(6, 1));
    expect(
      calcSetNeuromuscularStress({
        effortMode: "RE",
        eTier: 1.0,
        mTier: 1.0,
        reps: 8,
        percent1RM: null,
        baseIntensity: 0.65,
        rirEnd: 4,
      }),
    ).toBeCloseTo(1.0 * 0.65 ** 3 * 2.0);
  });

  it("computes v2 DE_plyo (p_base=0.32/0.42/0.52, C_eff=0.65*n, R_sys) and DE_ballistic formulas", () => {
    const plyoDefault = calcSetNeuromuscularStress({
      effortMode: "DE",
      deSubType: "DE_plyo",
      eTier: 1.2,
      mTier: 1.0,
      reps: 5,
      externalLoad: 20,
      athleteBodyweight: 200,
    });
    expect(plyoDefault).toBeCloseTo(1.2 * (0.42 * 1.1) ** 1.8 * (0.65 * 5));

    expect(inferExerciseMetadata("Ankle Hop").defaultPlyoRating).toBe(0.32);
    expect(inferExerciseMetadata("Squat Jump").defaultPlyoRating).toBe(0.42);
    expect(inferExerciseMetadata("Depth Jump").defaultPlyoRating).toBe(0.52);

    const ballistic = calcSetNeuromuscularStress({
      effortMode: "DE",
      deSubType: "DE_ballistic",
      eTier: 0.85,
      mTier: 1.0,
      reps: 3,
      plyoRating: 0.4,
      externalLoad: 10,
      athleteBodyweight: 200,
    });
    expect(ballistic).toBeCloseTo(0.85 * (0.4 * (1 + 0.5 * (10 / 200))) ** 1.8 * (0.65 * 3));
  });

  it("assigns S_mech=0 and S_met=0.25*min for movement prep/warm-ups/mobility without unknown-load warnings", () => {
    expect(
      calcSetMechanicalStress({
        effortMode: "RE",
        eTier: 0,
        mTier: 0.25,
        isPrep: true,
        reps: 1,
        durationMinutes: 10,
      }),
    ).toBe(0);
    expect(
      calcSetMetabolicStress({
        effortMode: "RE",
        eTier: 0,
        mTier: 0.25,
        isPrep: true,
        reps: 1,
        durationMinutes: 10,
      }),
    ).toBeCloseTo(2.5);

    const prepWorkout: Workout = {
      id: "prep-only",
      name: "Mobility Warm-Up",
      category: "Recovery",
      blocks: [
        {
          id: "b-prep",
          exercise: "Hip Flexor Stretch",
          percent: null,
          effort: "Mobility",
          roundInterval: 40,
          sets: [
            { reps: 1, weight: null, done: true, interval: 0, workSeconds: 30 },
            { reps: 1, weight: null, done: true, interval: 0, workSeconds: 30 },
          ],
        },
      ],
    };
    const load = calculateWorkload(prepWorkout, a, "completed", sampleExercises);
    expect(load.S_mech).toBe(0);
    expect(load.S_met).toBeCloseTo(0.25); // 2 * 30s = 1 min -> 0.25 * 1
    expect(load.unknownLoads).toBe(0);
  });

  it("computes v2 normalized FatigueIndex (100/180/20) and staggered multi-day decay (6.0d/3.5d/1.2d)", () => {
    const fi = calcSessionFatigueIndex(50, 90, 10); // normMech=0.5, normMet=0.5, normNeuro=0.5 -> 50
    expect(fi.normMech).toBeCloseTo(0.5);
    expect(fi.normMet).toBeCloseTo(0.5);
    expect(fi.normNeuro).toBeCloseTo(0.5);
    expect(fi.fatigueIndex).toBeCloseTo(50);

    const day3 = calcStaggeredFatigueOnDay(
      [
        { dayIndex: 0, normMech: 1.0, normNeuro: 1.0, normMet: 1.0 },
        { dayIndex: 2, normMech: 0.5, normNeuro: 0.5, normMet: 0.8 },
      ],
      3,
    );
    const expectedRMech = Math.exp(-3 / 6.0) + 0.5 * Math.exp(-1 / 6.0);
    const expectedRNeuro = Math.exp(-3 / 3.5) + 0.5 * Math.exp(-1 / 3.5);
    const expectedRMet = Math.exp(-3 / 1.2) + 0.8 * Math.exp(-1 / 1.2);
    expect(day3.rMech).toBeCloseTo(expectedRMech);
    expect(day3.rNeuro).toBeCloseTo(expectedRNeuro);
    expect(day3.rMet).toBeCloseTo(expectedRMet);
    expect(day3.dailyFatigueIndex).toBeCloseTo(
      100 * (0.4 * expectedRMech + 0.35 * expectedRNeuro + 0.25 * expectedRMet),
    );
  });
});
describe("Three-track v2 fitness and Form", () => {
  const point = buildThreeStressPmcSeries([
    { date: "2026-11-28", dayIndex: 0, normMech: 1, normNeuro: 1, normMet: 1, isProjected: false },
  ])[0];
  it("uses the 42-day Metabolic, 28-day Neuromuscular, and 84-day Mechanical fitness baselines", () => {
    expect(point?.metabolic.fitness).toBe(Number((1 - Math.exp(-1 / 42)).toFixed(3)));
    expect(point?.neuromuscular.fitness).toBe(Number((1 - Math.exp(-1 / 28)).toFixed(3)));
    expect(point?.mechanical.fitness).toBe(Number((1 - Math.exp(-1 / 84)).toFixed(3)));
  });
  it("computes Form as fitness minus fatigue before rounding", () => {
    expect(point?.mechanical.form).toBe(
      Number((1 - Math.exp(-1 / 84) - (1 - Math.exp(-1 / 6))).toFixed(3)),
    );
  });
  it("marks completed data solid and future daily data projected including rest days", () => {
    const series = buildThreeStressPmcSeries(
      buildDailyStressInputs([], a, "2026-11-28", "2026-11-30", "2026-11-28"),
    );
    expect(series.map((p) => p.isProjected)).toEqual([false, true, true]);
    expect(series.map((p) => p.mechanical.isProjected)).toEqual([false, true, true]);
  });
  it("classifies Fresh / Recovery at +0.05", () => {
    expect(classifyFormZone(0.05)).toBe("fresh_recovery");
    expect(FORM_ZONE_METADATA.fresh_recovery.label).toBe("Fresh / Recovery");
  });
  it("classifies low-stress adaptation from -0.2 to below +0.05", () => {
    expect(classifyFormZone(-0.2)).toBe("low_stress_adaptive");
    expect(classifyFormZone(0.049)).toBe("low_stress_adaptive");
  });
  it("classifies high-stress adaptation from -0.5 to below -0.2", () => {
    expect(classifyFormZone(-0.5)).toBe("high_stress_adaptive");
    expect(classifyFormZone(-0.201)).toBe("high_stress_adaptive");
  });
  it("classifies high structural load below -0.5", () => {
    expect(classifyFormZone(-0.501)).toBe("high_structural_load");
  });
  it("aggregates multiple same-day sessions with /100 mech and /20 neuro normalization", () => {
    const done = {
      ...session,
      blocks: session.blocks.map((b) => ({
        ...b,
        sets: b.sets.map((set) => ({ ...set, done: true })),
      })),
    };
    const load = calculateWorkload(done, a, "completed");
    const result = buildDailyStressInputs(
      [done, { ...done, id: "second" }],
      a,
      done.date,
      done.date,
      done.date,
    );
    expect(result).toHaveLength(1);
    expect(result[0]?.normMech).toBeCloseTo((2 * load.S_mech) / 100);
    expect(result[0]?.normNeuro).toBeCloseTo((2 * load.S_neuro) / 20);
  });
  it("does not treat unlogged past plans as completed", () => {
    expect(
      buildDailyStressInputs([session], a, session.date, session.date, "2026-11-29")[0]?.normMet,
    ).toBe(0);
  });
  it("future plans count each set once even when a set is logged early", () => {
    const future = {
      ...session,
      date: "2026-11-29",
      blocks: session.blocks.map((b) => ({
        ...b,
        sets: b.sets.map((set) => ({ ...set, done: true })),
      })),
    };
    expect(
      buildDailyStressInputs([future], a, future.date, future.date, "2026-11-28")[0]?.normMet,
    ).toBeCloseTo(calculateWorkload(future, a, "planned").S_met / 180);
  });
});
describe("Mechanical athlete visibility", () => {
  const gate = (days: number[], override?: boolean) =>
    evaluateMechanicalGraphVisibility({
      completedSessionDayIndices: days,
      currentDayIndex: 100,
      ...(override !== undefined ? { coachAthleteToggleOverride: override } : {}),
    });
  it("always permits coach viewing even with no history and a hide override", () => {
    expect(canViewMechanicalGraph("coach", gate([], false))).toBe(true);
  });
  it("defaults to hidden for an athlete with no history", () => {
    expect(canViewMechanicalGraph("athlete", gate([]))).toBe(false);
  });
  it("requires strictly more than 1.5 days/week: nine days do not unlock", () => {
    const v = gate(Array.from({ length: 9 }, (_, i) => 100 - i));
    expect(v.avgDaysPerWeek).toBe(1.5);
    expect(v.visibleToAthlete).toBe(false);
  });
  it("unlocks at ten unique training days across 42 days", () => {
    expect(gate(Array.from({ length: 10 }, (_, i) => 100 - i)).visibleToAthlete).toBe(true);
  });
  it("includes day 59 but excludes day 58 and future days for a day-100 gate", () => {
    expect(gate([58, 59, 100, 101]).activeDaysInWindow).toBe(2);
  });
  it("counts training days rather than number of sessions", () => {
    expect(gate(Array(10).fill(100)).activeDaysInWindow).toBe(1);
  });
  it("allows coach show override below the gate", () => {
    expect(canViewMechanicalGraph("athlete", gate([], true))).toBe(true);
  });
  it("allows coach hide override above the gate", () => {
    expect(
      gate(
        Array.from({ length: 10 }, (_, i) => 100 - i),
        false,
      ).visibleToAthlete,
    ).toBe(false);
  });
  it("toggles the effective athlete state without altering coach visibility", () => {
    expect(toggleAthleteMechanicalGraph(null, false)).toBe(true);
    expect(toggleAthleteMechanicalGraph(null, true)).toBe(false);
    expect(toggleAthleteMechanicalGraph(true, false)).toBe(false);
  });
  it("excludes other athletes and unlogged plans from consistency", () => {
    const done = { ...session, completed: true };
    expect(completedTrainingDays([session, done, { ...done, athleteId: "other" }], a.id)).toEqual([
      dayIndex(session.date),
    ]);
  });
  it("attributes completed mechanical stress and rolling PMC fatigue to completedAt while keeping planned stress on scheduled date", () => {
    const late = {
      ...session,
      date: "2026-11-24",
      completed: true,
      completedAt: "2026-11-27T18:30:00Z",
      blocks: session.blocks.map((b) => ({
        ...b,
        sets: b.sets.map((set) => ({ ...set, done: true })),
      })),
    };
    const expectedCompletedMech = calculateWorkload(late, a, "completed").S_mech / 100;
    const expectedPlannedMech = calculateWorkload(late, a, "planned").S_mech / 100;

    expect(sessionCompletionDate(late)).toBe("2026-11-27");
    expect(completedTrainingDays([late], a.id)).toEqual([dayIndex("2026-11-27")]);

    const daily = buildDailyStressInputs([late], a, "2026-11-24", "2026-11-28", "2026-11-28");
    expect(daily.find((d) => d.date === "2026-11-24")?.normMech).toBe(0);
    expect(daily.find((d) => d.date === "2026-11-27")?.normMech).toBeCloseTo(expectedCompletedMech);

    const series = buildThreeStressPmcSeries(daily);
    expect(series.find((p) => p.date === "2026-11-24")?.mechanical.fatigue).toBe(0);
    expect(series.find((p) => p.date === "2026-11-26")?.mechanical.fatigue).toBe(0);
    expect(series.find((p) => p.date === "2026-11-27")?.mechanical.fatigue).toBeGreaterThan(0);

    const planned = buildPlannedDailyStressInputs([late], a, "2026-11-24", "2026-11-28");
    expect(planned.find((d) => d.date === "2026-11-24")?.normMech).toBeCloseTo(expectedPlannedMech);
    expect(planned.find((d) => d.date === "2026-11-27")?.normMech).toBe(0);
  });
  it("attributes early-completed workouts to completedAt without double counting future scheduled date", () => {
    const early = {
      ...session,
      date: "2026-12-02",
      completed: true,
      completedAt: "2026-11-28",
      blocks: session.blocks.map((b) => ({
        ...b,
        sets: b.sets.map((set) => ({ ...set, done: true })),
      })),
    };
    const expectedCompletedMech = calculateWorkload(early, a, "completed").S_mech / 100;
    const expectedPlannedMech = calculateWorkload(early, a, "planned").S_mech / 100;

    const daily = buildDailyStressInputs([early], a, "2026-11-28", "2026-12-02", "2026-11-28");
    expect(daily.find((d) => d.date === "2026-11-28")?.normMech).toBeCloseTo(expectedCompletedMech);
    expect(daily.find((d) => d.date === "2026-12-02")?.normMech).toBe(0);

    const planned = buildPlannedDailyStressInputs([early], a, "2026-11-28", "2026-12-02");
    expect(planned.find((d) => d.date === "2026-11-28")?.normMech).toBe(0);
    expect(planned.find((d) => d.date === "2026-12-02")?.normMech).toBeCloseTo(expectedPlannedMech);
  });
});
