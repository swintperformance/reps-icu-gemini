import test from "node:test";
import assert from "node:assert/strict";
import {
  buildThreeStressPmcSeries,
  calcSessionFatigueIndex,
  calcSetMechanicalStress,
  calcSetMetabolicStress,
  calcSetNeuromuscularStress,
  calcStaggeredFatigueOnDay,
  estimateSession1RMFromSetRir,
  estimateSetRirWithDrift,
} from "./strengthWorkload";
import {
  buildDailyStressInputs,
  buildPlannedDailyStressInputs,
  calculateWorkload,
} from "./strength-workload-adapter";
import { STOCK_EXERCISES, inferImplementCountFromName } from "./exercise-library";
import { sampleAthletes, type Athlete, type Scheduled, type Workout } from "./training";

const athlete: Athlete = {
  ...sampleAthletes[0]!,
  id: "v2-ath-1",
  bodyweight: 200,
  unit: "lb",
  roundingIncrement: 5,
  maxes: {
    "Back Squat": 400,
    "Incline Dumbbell Press": 100,
  },
};

test("implementCount = 2 stores per-implement weight & 1RM while doubling W_ext inside S_mech and R_sys", () => {
  assert.equal(inferImplementCountFromName("Incline Dumbbell Press"), 2);
  assert.equal(inferImplementCountFromName("Barbell Back Squat"), 1);

  const single = calcSetMechanicalStress({
    exerciseName: "Single-Arm Dumbbell Row",
    effortMode: "RE",
    eTier: 0.75,
    fStruct: 0.75,
    mTier: 1.0,
    isUnilateral: false,
    implementCount: 1,
    bodyweightFactor: 0,
    weightUnit: "lb",
    reps: 10,
    percent1RM: 0.7,
    externalLoad: 70,
    athleteBodyweight: 200,
  });
  const dual = calcSetMechanicalStress({
    exerciseName: "Incline Dumbbell Press",
    effortMode: "RE",
    eTier: 0.75,
    fStruct: 0.75,
    mTier: 1.0,
    isUnilateral: false,
    implementCount: 2,
    bodyweightFactor: 0,
    weightUnit: "lb",
    reps: 10,
    percent1RM: 0.7,
    externalLoad: 70,
    athleteBodyweight: 200,
  });

  // 2 * 70 = 140 lb vs 70 lb -> (140/200)^1.25 / (70/200)^1.25 = 2^1.25
  assert.ok(Math.abs(dual / single - Math.pow(2, 1.25)) < 1e-9);
});

test("unilateral ea expansion doubles reps for S_met & S_mech while keeping U = 1.70 on n_logged for S_neuro", () => {
  const bilateral = {
    exerciseName: "Romanian Deadlift",
    effortMode: "RE" as const,
    eTier: 1.0,
    fStruct: 1.0,
    mTier: 1.0,
    isUnilateral: false,
    unilateralEa: false,
    implementCount: 1 as const,
    bodyweightFactor: 0,
    weightUnit: "lb" as const,
    reps: 8,
    percent1RM: 0.75,
    externalLoad: 200,
    athleteBodyweight: 200,
    rirEnd: 2,
    restMinutes: 1.5,
  };
  const unilateralEa = {
    ...bilateral,
    exerciseName: "Single-Leg RDL",
    isUnilateral: true,
    unilateralEa: true,
  };
  const unilateralSingleSide = {
    ...bilateral,
    exerciseName: "Single-Leg RDL R",
    isUnilateral: true,
    unilateralEa: false,
  };

  assert.ok(
    Math.abs(calcSetMechanicalStress(unilateralEa) - 2 * calcSetMechanicalStress(bilateral)) < 1e-9,
  );
  assert.ok(
    Math.abs(calcSetMetabolicStress(unilateralEa) - 2 * calcSetMetabolicStress(bilateral)) < 1e-9,
  );
  assert.ok(
    Math.abs(
      calcSetNeuromuscularStress(unilateralEa) - 1.7 * calcSetNeuromuscularStress(bilateral),
    ) < 1e-9,
  );
  // Explicit R/L single-side log keeps n_total = n_logged and halves the combined unilateral factor (0.85)
  assert.ok(
    Math.abs(
      calcSetNeuromuscularStress(unilateralSingleSide) -
        0.85 * calcSetNeuromuscularStress(bilateral),
    ) < 1e-9,
  );
});

test("prescribed rest delta_t_i is the default for both planned and completed S_met, with explicit opt-in for actual rest", () => {
  const workout: Workout = {
    id: "w-rest",
    name: "Rest Policy Test",
    category: "Strength",
    blocks: [
      {
        id: "b1",
        title: "Primary",
        roundInterval: 60,
        exercise: "Back Squat",
        effort: "Max Effort (ME)",
        effortMode: "ME",
        percent: 80,
        sets: [
          {
            reps: 3,
            weight: 320,
            done: true,
            interval: 60,
            workSeconds: 0,
            pausedSeconds: 60,
            addedSeconds: 60,
            actualRestSeconds: 180,
          },
        ],
      },
    ],
  };

  const planned = calculateWorkload(workout, athlete, "planned", STOCK_EXERCISES);
  const completedDefault = calculateWorkload(workout, athlete, "completed", STOCK_EXERCISES);
  const completedActual = calculateWorkload(workout, athlete, "completed", STOCK_EXERCISES, {
    useActualRestForMetabolic: true,
  });

  // restDensityFactor reflects actual logged rest in completed mode
  assert.notEqual(completedDefault.restDensityFactor, planned.restDensityFactor);
  // S_met uses prescribed delta_t_i by default for both planned & completed
  assert.ok(Math.abs(completedDefault.S_met - planned.S_met) < 1e-9);
  // Opt-in flag lowers completed S_met because actual rest (180s) > prescribed (60s)
  assert.ok(completedActual.S_met < completedDefault.S_met);
});

test("bidirectional 1RM <-> RIR: set drift when 1RM exists, back-calculation when 1RM is null, fallbacks when unanchored", () => {
  const rir0 = estimateSetRirWithDrift({ percent1RM: 80, reps: 5, effortMode: "ME", setIndex: 0 });
  const rir2 = estimateSetRirWithDrift({ percent1RM: 80, reps: 5, effortMode: "ME", setIndex: 2 });
  assert.ok(rir2 < rir0, `Expected set 3 RIR (${rir2}) < set 1 RIR (${rir0})`);

  const backCalc = estimateSession1RMFromSetRir(225, 5, 2); // 5 + 2 = 7 reps @ 225 -> 225*(1+7/30)=277.5
  assert.ok(backCalc !== null && Math.abs(backCalc - 277.5) < 1e-6);

  const nullMaxAthlete: Athlete = { ...athlete, maxes: {} };
  const anchoredWorkout: Workout = {
    id: "w-backcalc",
    name: "Null 1RM Back-Calc",
    category: "Strength",
    blocks: [
      {
        id: "b1",
        title: "Bench",
        roundInterval: 90,
        exercise: "Bench Press",
        effort: "Repetition Effort (RE)",
        effortMode: "RE",
        percent: null,
        sets: [{ reps: 5, weight: 225, rir: 2, done: true, interval: 90, workSeconds: 0 }],
      },
    ],
  };
  const fallbackWorkout: Workout = {
    ...anchoredWorkout,
    blocks: [
      {
        ...anchoredWorkout.blocks[0]!,
        sets: [{ reps: 5, weight: null, done: true, interval: 90, workSeconds: 0 }],
      },
    ],
  };

  const anchoredLoad = calculateWorkload(
    anchoredWorkout,
    nullMaxAthlete,
    "completed",
    STOCK_EXERCISES,
  );
  const fallbackLoad = calculateWorkload(
    fallbackWorkout,
    nullMaxAthlete,
    "completed",
    STOCK_EXERCISES,
  );
  assert.ok((anchoredLoad.normalizedLoads[0] ?? 0) > 0.78);
  assert.equal(fallbackLoad.normalizedLoads[0], null);
  assert.ok(fallbackLoad.S_neuro > 0);
});

test("three-pillar formulas & six-stream PMC curves normalize by 180/20/100 and separate planned vs completed", () => {
  const plyo1 = calcSetNeuromuscularStress({
    exerciseName: "Box Jump",
    effortMode: "DE",
    deSubType: "DE_plyo",
    eTier: 1.0,
    mTier: 1.0,
    isUnilateral: false,
    plyoRating: 0.32,
    reps: 5,
    rirEnd: 5,
  });
  const plyo3 = calcSetNeuromuscularStress({
    exerciseName: "Bounding",
    effortMode: "DE",
    deSubType: "DE_plyo",
    eTier: 1.0,
    mTier: 1.0,
    isUnilateral: false,
    plyoRating: 0.52,
    reps: 5,
    rirEnd: 5,
  });
  assert.ok(Math.abs(plyo1 - Math.pow(0.32, 1.8) * (0.65 * 5)) < 1e-9);
  assert.ok(Math.abs(plyo3 - Math.pow(0.52, 1.8) * (0.65 * 5)) < 1e-9);

  // Absolute S_mech uses k=1.25 and W_ref=90kg when unit='kg'
  const mechKg = calcSetMechanicalStress({
    exerciseName: "Back Squat",
    effortMode: "ME",
    eTier: 1.0,
    fStruct: 1.0,
    mTier: 1.0,
    isUnilateral: false,
    weightUnit: "kg",
    reps: 5,
    externalLoad: 90,
    athleteBodyweight: 80,
    bodyweightFactor: 0,
  });
  assert.ok(Math.abs(mechKg - 5) < 1e-9);

  const fi = calcSessionFatigueIndex(100, 180, 20);
  assert.equal(fi.normMech, 1);
  assert.equal(fi.normMet, 1);
  assert.equal(fi.normNeuro, 1);
  assert.equal(fi.fatigueIndex, 100);

  const decay = calcStaggeredFatigueOnDay(
    [{ dayIndex: 0, normMech: 1, normNeuro: 1, normMet: 1 }],
    2,
  );
  assert.ok(Math.abs(decay.rMech - Math.exp(-2 / 6.0)) < 1e-9);
  assert.ok(Math.abs(decay.rNeuro - Math.exp(-2 / 3.5)) < 1e-9);
  assert.ok(Math.abs(decay.rMet - Math.exp(-2 / 1.2)) < 1e-9);

  const missedPastSession: Scheduled = {
    id: "sched-missed",
    athleteId: athlete.id,
    date: "2026-11-20",
    completed: false,
    name: "Missed Squat Day",
    category: "Strength",
    blocks: [
      {
        id: "b1",
        title: "Squat",
        roundInterval: 120,
        exercise: "Back Squat",
        effort: "Max Effort (ME)",
        effortMode: "ME",
        percent: 85,
        sets: [
          { reps: 3, weight: 340, done: false, interval: 120, workSeconds: 0 },
          { reps: 3, weight: 340, done: false, interval: 120, workSeconds: 0 },
          { reps: 3, weight: 340, done: false, interval: 120, workSeconds: 0 },
        ],
      },
    ],
  };

  const completedSeries = buildThreeStressPmcSeries(
    buildDailyStressInputs(
      [missedPastSession],
      athlete,
      "2026-11-20",
      "2026-11-21",
      "2026-11-21",
      STOCK_EXERCISES,
    ),
  );
  const plannedSeries = buildThreeStressPmcSeries(
    buildPlannedDailyStressInputs(
      [missedPastSession],
      athlete,
      "2026-11-20",
      "2026-11-21",
      STOCK_EXERCISES,
    ),
  );
  assert.equal(completedSeries[0]?.mechanical.fitness, 0);
  assert.ok((plannedSeries[0]?.mechanical.fitness ?? 0) > 0);
  assert.ok((plannedSeries[0]?.neuromuscular.fitness ?? 0) > 0);
  assert.ok((plannedSeries[0]?.metabolic.fitness ?? 0) > 0);
});
