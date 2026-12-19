import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { STOCK_EXERCISES } from "./exercise-library";
import {
  CALIBRATED_V2_CONSTANTS,
  buildThreeStressPmcSeries,
  calcSessionFatigueIndex,
} from "./strengthWorkload";
import { resolvePrescribedSetRestSeconds } from "./strength-workload-adapter";
import {
  aggregatePeriodTotals,
  buildAlignedWeeklyReport,
  buildAthleteReport,
  buildCoachComparisonRows,
  buildSessionReportMetrics,
  computePillarBalance,
  safePercent,
} from "./reports-analytics";
import type { Athlete, PendingOneRmReview, Scheduled } from "./training";

const athleteA: Athlete = {
  id: "ath-a",
  name: "Jordan Lee",
  initials: "JL",
  sport: "Strength",
  dob: "1996-05-12",
  bodyweight: 185,
  unit: "lb",
  roundingIncrement: 5,
  program: "Strength Base",
  maxes: { "Back Squat": 300 },
  color: "mint",
};

const athleteNoMax: Athlete = {
  ...athleteA,
  id: "ath-nomax",
  name: "Taylor Kim",
  initials: "TK",
  maxes: {},
};

const completedSession: Scheduled = {
  id: "sess-1",
  athleteId: "ath-a",
  name: "Lower A",
  category: "Strength",
  programId: "prog-1",
  programName: "Strength Base",
  date: "2026-12-14",
  completed: true,
  completedAt: "2026-12-14T18:00:00Z",
  sessionSeconds: 2700,
  blocks: [
    {
      id: "b1",
      title: "Primary Squat",
      exercise: "Back Squat",
      effort: "Max Effort (ME)",
      effortMode: "ME",
      percent: 80,
      roundInterval: 180,
      sets: [
        { reps: 5, weight: 240, done: true, interval: 180, workSeconds: 0, percent: 80, rir: 2 },
        { reps: 5, weight: 240, done: true, interval: 180, workSeconds: 0, percent: 80, rir: 1 },
      ],
    },
  ],
  prescribedBlocks: [
    {
      id: "b1",
      title: "Primary Squat",
      exercise: "Back Squat",
      effort: "Max Effort (ME)",
      effortMode: "ME",
      percent: 80,
      roundInterval: 180,
      sets: [
        { reps: 5, weight: 240, done: false, interval: 180, workSeconds: 0, percent: 80 },
        { reps: 5, weight: 240, done: false, interval: 180, workSeconds: 0, percent: 80 },
        { reps: 5, weight: 240, done: false, interval: 180, workSeconds: 0, percent: 80 },
      ],
    },
  ],
  loggedBlocks: [
    {
      id: "b1",
      title: "Primary Squat",
      exercise: "Back Squat",
      effort: "Max Effort (ME)",
      effortMode: "ME",
      percent: 80,
      roundInterval: 180,
      sets: [
        { reps: 5, weight: 240, done: true, interval: 180, workSeconds: 0, percent: 80, rir: 2 },
        { reps: 5, weight: 240, done: true, interval: 180, workSeconds: 0, percent: 80, rir: 1 },
      ],
    },
  ],
};

const persistedOnlySession: Scheduled = {
  id: "sess-2",
  athleteId: "ath-a",
  name: "Upper Summary",
  category: "Strength",
  programName: "Strength Base",
  date: "2026-12-16",
  completed: true,
  completedAt: "2026-12-16T18:00:00Z",
  blocks: [],
  prescribedBlocks: [],
  loggedBlocks: [],
  plannedStress: { mech: 80, neuro: 10, met: 90 },
  completedStress: { mech: 60, neuro: 8, met: 72 },
};

const unloggedPastSession: Scheduled = {
  id: "sess-3",
  athleteId: "ath-a",
  name: "Missed Conditioning",
  category: "Strength",
  programName: "Strength Base",
  date: "2026-12-17",
  completed: false,
  blocks: [
    {
      id: "b2",
      title: "Press",
      exercise: "Bench Press",
      effort: "Repetition Effort (RE)",
      effortMode: "RE",
      percent: 70,
      roundInterval: 90,
      sets: [
        { reps: 8, weight: null, done: false, interval: 90, workSeconds: 0, percent: 70 },
      ],
    },
  ],
};

describe("Calibrated v2 shared analytics constants & guards", () => {
  it("uses exact normalizers (180 met, 20 neuro, 100 mech) and decay taus", () => {
    assert.deepEqual(CALIBRATED_V2_CONSTANTS.normalizers, { met: 180, neuro: 20, mech: 100 });
    assert.deepEqual(CALIBRATED_V2_CONSTANTS.fatigueTauDays, { met: 1.2, neuro: 3.5, mech: 6.0 });
    assert.deepEqual(CALIBRATED_V2_CONSTANTS.fitnessTauDays, { met: 42, neuro: 28, mech: 84 });

    const idx = calcSessionFatigueIndex(100, 180, 20);
    assert.equal(idx.normMech, 1);
    assert.equal(idx.normMet, 1);
    assert.equal(idx.normNeuro, 1);
    assert.equal(idx.fatigueIndex, 100);
  });

  it("guards against division by zero, NaN, and Infinity", () => {
    assert.equal(safePercent(50, 0), 0);
    assert.equal(safePercent(Number.NaN, 100), 0);
    assert.equal(safePercent(100, Number.POSITIVE_INFINITY), 0);

    const badIdx = calcSessionFatigueIndex(Number.NaN, 100, Number.POSITIVE_INFINITY, 0, 0, -5);
    assert.equal(Number.isFinite(badIdx.normMech), true);
    assert.equal(Number.isFinite(badIdx.normMet), true);
    assert.equal(Number.isFinite(badIdx.normNeuro), true);
    assert.equal(Number.isFinite(badIdx.fatigueIndex), true);
    assert.equal(badIdx.fatigueIndex, 0);

    const zeroBalance = computePillarBalance({ mech: 0, neuro: 0, met: 0 });
    assert.equal(zeroBalance.mechPct, 0);
    assert.equal(zeroBalance.neuroPct, 0);
    assert.equal(zeroBalance.metPct, 0);

    const pmc = buildThreeStressPmcSeries(
      [{ date: "2026-12-18", dayIndex: 100, normMech: Number.NaN, normMet: 1, normNeuro: 1 }],
      { mechToleranceMultiplier: 0, mechFitnessTauDays: 0, neuroFatigueTauDays: -1 },
    );
    assert.equal(Number.isFinite(pmc[0]?.mechanical.fitness), true);
    assert.equal(Number.isFinite(pmc[0]?.mechanical.fatigue), true);
    assert.equal(Number.isFinite(pmc[0]?.neuromuscular.fatigue), true);
  });

  it("does not double-count block roundInterval vs exercise interval while preserving explicit rest items", () => {
    // Block roundInterval = 180 overrides exercise interval (90) & restIntervalSec (60)
    assert.equal(
      resolvePrescribedSetRestSeconds(180, 0, { interval: 90, restIntervalSec: 60 }, "ME"),
      180,
    );
    // Explicit intra-block rest item (kind: "rest", 30s) adds separately on top of chosen interval
    assert.equal(
      resolvePrescribedSetRestSeconds(180, 30, { interval: 90, restIntervalSec: 60 }, "ME"),
      210,
    );
    // When block interval is unset, uses exercise restIntervalSec > interval + inBlockRest
    assert.equal(
      resolvePrescribedSetRestSeconds(null, 30, { interval: 90, restIntervalSec: 60 }, "RE"),
      90,
    );
    // Falls back to effort default when everything is unset
    assert.equal(resolvePrescribedSetRestSeconds(null, 0, { interval: 0 }, "ME"), 120);
    assert.equal(resolvePrescribedSetRestSeconds(null, 0, { interval: 0 }, "DE"), 90);
    assert.equal(resolvePrescribedSetRestSeconds(null, 0, { interval: 0 }, "RE"), 60);
  });
});

describe("Projected (Planned) vs Completed reporting engine", () => {
  it("separates prescribed_blocks from logged_blocks and falls back to persisted stress columns", () => {
    const m1 = buildSessionReportMetrics(completedSession, athleteA, STOCK_EXERCISES, "2026-12-19");
    assert.equal(m1.plannedSource, "prescribed_blocks");
    assert.equal(m1.completedSource, "logged_blocks");
    assert.equal(m1.plannedSets, 3);
    assert.equal(m1.completedSets, 2);
    assert.equal(m1.plannedVolume, 3600);
    assert.equal(m1.completedVolume, 2400);
    assert.ok(m1.plannedStress.mech > m1.completedStress.mech);

    const m2 = buildSessionReportMetrics(persistedOnlySession, athleteA, STOCK_EXERCISES, "2026-12-19");
    assert.equal(m2.plannedSource, "persisted_stress");
    assert.equal(m2.completedSource, "persisted_stress");
    assert.deepEqual(m2.plannedStress, { mech: 80, neuro: 10, met: 90 });
    assert.deepEqual(m2.completedStress, { mech: 60, neuro: 8, met: 72 });

    const m3 = buildSessionReportMetrics(unloggedPastSession, athleteNoMax, STOCK_EXERCISES, "2026-12-19");
    assert.equal(m3.status, "unlogged");
    assert.equal(m3.completedVolume, 0);
    assert.equal(m3.missingMaxCount, 1);
    assert.equal(Number.isFinite(m3.adherencePct), true);
  });

  it("keeps Week View and Load Progression View aligned on totals and date ranges", () => {
    const pendingReview: PendingOneRmReview = {
      id: "rev-1",
      athleteId: athleteA.id,
      athleteName: athleteA.name,
      workoutId: completedSession.id,
      workoutName: completedSession.name,
      workoutDate: completedSession.date,
      blockId: "b1",
      itemId: "b1",
      setIndex: 1,
      sourceSetId: "sess-1-b1-1",
      exercise: "Back Squat",
      exerciseId: "Back Squat",
      testMode: "rep_out",
      loggedWeight: 240,
      loggedReps: 5,
      rir: 1,
      unit: "lb",
      previousOneRM: 300,
      currentOneRm: 300,
      proposedOneRM: 288,
      suggestedOneRm: 288,
      deltaPercent: -4,
      deltaPct: -4,
      warnings: [],
      status: "pending",
      submittedAt: "2026-12-14T18:05:00Z",
    };

    const report = buildAthleteReport({
      athlete: athleteA,
      sessions: [completedSession, persistedOnlySession, unloggedPastSession],
      exercises: STOCK_EXERCISES,
      reviews: [pendingReview],
      today: "2026-12-19",
      window: 14,
    });

    assert.equal(report.weeks.length, report.progressionWeeks.length);
    for (let i = 0; i < report.weeks.length; i++) {
      const w = report.weeks[i]!;
      const p = report.progressionWeeks[i]!;
      assert.equal(w.startDate, p.startDate);
      assert.equal(w.endDate, p.endDate);
      assert.deepEqual(w.totals, p.totals);
    }

    const summedPlannedMech = Number(
      report.weeks.reduce((s, w) => s + w.totals.plannedStress.mech, 0).toFixed(1),
    );
    assert.ok(Math.abs(summedPlannedMech - report.totals.plannedStress.mech) <= 0.2);
    assert.equal(report.pendingReviews.length, 1);
    assert.equal(report.currentMaxes.length, 1);
    assert.equal(report.recentSets.length, 2);

    const rows = buildCoachComparisonRows({
      athletes: [athleteA, athleteNoMax],
      sessions: [completedSession, persistedOnlySession, unloggedPastSession],
      exercises: STOCK_EXERCISES,
      reviews: [pendingReview],
      today: "2026-12-19",
      window: 14,
    });
    assert.equal(rows.length, 2);
    assert.equal(rows[0]?.pendingReviewsCount, 1);
    assert.equal(rows[1]?.pendingReviewsCount, 0);
    assert.equal(Number.isFinite(rows[1]?.totals.stressAdherencePct), true);

    const emptyTotals = aggregatePeriodTotals([], "2026-12-01", "2026-12-14");
    assert.equal(emptyTotals.sessionAdherencePct, 0);
    assert.equal(emptyTotals.stressAdherencePct, 0);
    assert.equal(emptyTotals.volumeAdherencePct, 0);
  });
});
