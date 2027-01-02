import test from "node:test";
import assert from "node:assert/strict";
import { DEFAULT_MEMBERSHIP_TIERS } from "./coach-crm";
import {
  COMPLIANCE_WINDOWS,
  computeFallbackBillingAnalytics,
  computeFallbackCoachAnalytics,
  computeFallbackComplianceAnalytics,
  computeFallbackPerformanceAnalytics,
  filterAthletesByAnalyticsScope,
  normalizeCoachAnalyticsV1Response,
  type AnalyticsGlobalFilter,
} from "./coach-analytics";
import type { Athlete, PendingOneRmReview, Scheduled } from "./training";

const athletes: Athlete[] = [
  {
    id: "a1",
    name: "Maya Lin",
    initials: "ML",
    sport: "Powerlifting",
    dob: "1998-04-12",
    bodyweight: 148,
    unit: "lb",
    roundingIncrement: 5,
    program: "Strength Base",
    maxes: { "Back squat": 250 },
    color: "peach",
    isActive: true,
    membershipTierId: "tier-paid-a",
    createdAt: "2026-01-10T00:00:00Z",
  },
  {
    id: "a2",
    name: "Devon Brooks",
    initials: "DB",
    sport: "Track",
    dob: "1997-08-21",
    bodyweight: 175,
    unit: "lb",
    roundingIncrement: 5,
    program: "Speed Block",
    maxes: { "Bench press": 225 },
    color: "sky",
    isActive: true,
    membershipTierId: "tier-paid-b",
    createdAt: "2026-08-01T00:00:00Z",
  },
  {
    id: "a3",
    name: "Chris Inactive",
    initials: "CI",
    sport: "General",
    dob: "1995-02-02",
    bodyweight: 190,
    unit: "lb",
    roundingIncrement: 5,
    program: "None",
    maxes: {},
    color: "mint",
    isActive: false,
    membershipTierId: "tier-paid-b",
    createdAt: "2025-02-01T00:00:00Z",
  },
];

const scheduled: Scheduled[] = [
  {
    id: "s-full",
    athleteId: "a1",
    name: "Lower A",
    category: "Strength",
    date: "2027-01-01",
    completed: true,
    status: "completed",
    blocks: [
      {
        id: "b1",
        title: "Main",
        exercise: "Back squat",
        effort: "ME",
        percent: 80,
        sets: [
          { weight: 200, reps: 5, percent: 80, interval: 120, workSeconds: 0, done: true },
          { weight: 200, reps: 5, percent: 80, interval: 120, workSeconds: 0, done: true },
        ],
      },
    ],
  },
  {
    id: "s-partial",
    athleteId: "a1",
    name: "Lower B",
    category: "Strength",
    date: "2027-01-02",
    completed: true,
    status: "partial",
    blocks: [],
  },
  {
    id: "s-inprog",
    athleteId: "a1",
    name: "Upper A",
    category: "Strength",
    date: "2026-12-20",
    completed: false,
    status: "in_progress",
    blocks: [],
  },
  {
    id: "s-older",
    athleteId: "a2",
    name: "Bench Day",
    category: "Strength",
    date: "2026-09-15",
    completed: true,
    status: "completed",
    blocks: [
      {
        id: "b2",
        title: "Press",
        exercise: "Bench press",
        effort: "RE",
        percent: 75,
        sets: [
          { weight: 170, reps: 8, percent: 75, interval: 90, workSeconds: 0, done: true },
        ],
      },
    ],
  },
];

const reviews: PendingOneRmReview[] = [
  {
    id: "r1",
    athleteId: "a1",
    athleteName: "Maya Lin",
    workoutId: "s-full",
    workoutName: "Lower A",
    workoutDate: "2027-01-01",
    blockId: "b1",
    itemId: "i1",
    setIndex: 0,
    sourceSetId: "s-full:b1:i1:0",
    exercise: "Back squat",
    exerciseId: "ex-1",
    testMode: "rep_out",
    loggedWeight: 225,
    loggedReps: 5,
    rir: 0,
    previousOneRM: 250,
    currentOneRm: 250,
    proposedOneRM: 262.5,
    suggestedOneRm: 262.5,
    deltaPercent: 5,
    deltaPct: 5,
    unit: "lb",
    warnings: [],
    status: "approved",
    submittedAt: "2027-01-01T12:00:00Z",
  },
];

const allFilter: AnalyticsGlobalFilter = {
  scope: "all",
  tierFilter: "All",
  athleteId: "",
  exercise: "All",
};

const refDate = new Date("2027-01-02T12:00:00");

test("filterAthletesByAnalyticsScope filters by All, Tier, and Specific Athlete", () => {
  assert.equal(filterAthletesByAnalyticsScope(athletes, allFilter, DEFAULT_MEMBERSHIP_TIERS).length, 3);
  assert.deepEqual(
    filterAthletesByAnalyticsScope(
      athletes,
      { scope: "tier", tierFilter: "Paid Tier B", athleteId: "" },
      DEFAULT_MEMBERSHIP_TIERS,
    ).map((a) => a.id),
    ["a2", "a3"],
  );
  assert.deepEqual(
    filterAthletesByAnalyticsScope(
      athletes,
      { scope: "athlete", tierFilter: "All", athleteId: "a1" },
      DEFAULT_MEMBERSHIP_TIERS,
    ).map((a) => a.id),
    ["a1"],
  );
});

test("computeFallbackBillingAnalytics computes shadow MRR, ARPU, and all sub-views", () => {
  const ytd = computeFallbackBillingAnalytics({
    athletes,
    tiers: DEFAULT_MEMBERSHIP_TIERS,
    filter: allFilter,
    subView: "ytd",
    referenceDate: refDate,
  });
  // Active: a1 ($99) + a2 ($199) = $298; a3 is inactive
  assert.equal(ytd.shadowMrr, 298);
  assert.equal(ytd.activeClients, 2);
  assert.equal(ytd.arpu, 149);
  assert.equal(ytd.isProjectedShadow, true);

  const annual = computeFallbackBillingAnalytics({
    athletes,
    tiers: DEFAULT_MEMBERSHIP_TIERS,
    filter: allFilter,
    subView: "annual",
    referenceDate: refDate,
  });
  assert.equal(annual.series.length, 3);

  const quarterly = computeFallbackBillingAnalytics({
    athletes,
    tiers: DEFAULT_MEMBERSHIP_TIERS,
    filter: allFilter,
    subView: "quarterly",
    referenceDate: refDate,
  });
  assert.equal(quarterly.series.length, 4);

  const monthly = computeFallbackBillingAnalytics({
    athletes,
    tiers: DEFAULT_MEMBERSHIP_TIERS,
    filter: allFilter,
    subView: "monthly",
    referenceDate: refDate,
  });
  assert.equal(monthly.series.length, 6);
});

test("computeFallbackComplianceAnalytics excludes partial and in_progress across all 7 windows", () => {
  const result = computeFallbackComplianceAnalytics({
    athletes,
    scheduled,
    tiers: DEFAULT_MEMBERSHIP_TIERS,
    filter: allFilter,
    referenceDate: refDate,
  });
  assert.deepEqual(
    result.windows.map((w) => w.window),
    COMPLIANCE_WINDOWS.map((w) => w.id),
  );
  const ytd = result.windows.find((w) => w.window === "ytd")!;
  assert.equal(ytd.scheduled, 2);
  assert.equal(ytd.completed, 1);
  assert.equal(ytd.excludedPartial, 1);
  assert.equal(ytd.completionRate, 50);

  const w30 = result.windows.find((w) => w.window === "30d")!;
  assert.equal(w30.scheduled, 3);
  assert.equal(w30.completed, 1);
  assert.equal(w30.completionRate, 33.3);

  const w12m = result.windows.find((w) => w.window === "12m")!;
  assert.equal(w12m.scheduled, 4);
  assert.equal(w12m.completed, 2);
  assert.equal(w12m.completionRate, 50);
});

test("computeFallbackPerformanceAnalytics respects date range and exercise filter", () => {
  const last90 = computeFallbackPerformanceAnalytics({
    athletes,
    scheduled,
    pendingReviews: reviews,
    tiers: DEFAULT_MEMBERSHIP_TIERS,
    filter: allFilter,
    startDate: "2026-10-05",
    endDate: "2027-01-02",
  });
  assert.equal(last90.totalWorkload, 2000);
  assert.equal(last90.avgOneRmDeltaPct, 5);
  assert.ok(last90.totalMechanicalStress > 0);
  assert.equal(last90.exerciseRows.length, 1);
  assert.equal(last90.exerciseRows[0]?.exercise, "Back squat");

  const benchOnly = computeFallbackPerformanceAnalytics({
    athletes,
    scheduled,
    pendingReviews: reviews,
    tiers: DEFAULT_MEMBERSHIP_TIERS,
    filter: { ...allFilter, exercise: "Bench press" },
    startDate: "2026-09-01",
    endDate: "2027-01-02",
  });
  assert.equal(benchOnly.exerciseRows.length, 1);
  assert.equal(benchOnly.totalWorkload, 1360);
  assert.equal(benchOnly.avgOneRmDeltaPct, null);
});

test("normalizeCoachAnalyticsV1Response merges coach_analytics_v1.billing payload cleanly", () => {
  const fallback = computeFallbackCoachAnalytics({
    athletes,
    scheduled,
    pendingReviews: reviews,
    tiers: DEFAULT_MEMBERSHIP_TIERS,
    filter: allFilter,
    billingSubView: "monthly",
    startDate: "2026-10-05",
    endDate: "2027-01-02",
    referenceDate: refDate,
  });

  const normalized = normalizeCoachAnalyticsV1Response(
    {
      billing: {
        shadow_mrr: 497,
        arpu: 165.67,
        yoy_delta_pct: 22.4,
        active_clients: 3,
        series: [
          { label: "Dec 26", shadow_total: 398, prior_total: 325, active_count: 2 },
          { label: "Jan 27", shadow_total: 497, prior_total: 406, active_count: 3 },
        ],
        tier_breakdown: [
          { tier_id: "tier-paid-a", tier_name: "Paid Tier A", active_count: 1, list_price_monthly: 99 },
          { tier_id: "tier-paid-b", tier_name: "Paid Tier B", active_count: 2, list_price_monthly: 199 },
        ],
      },
    },
    fallback,
  );

  assert.equal(normalized.source, "rpc");
  assert.equal(normalized.billing.shadowMrr, 497);
  assert.equal(normalized.billing.arpu, 165.67);
  assert.equal(normalized.billing.deltaPct, 22.4);
  assert.equal(normalized.billing.series.length, 2);
  assert.equal(normalized.billing.tierBreakdown[1]?.shadowMrr, 398);
  assert.equal(normalized.compliance.windows.length, 7);
});
