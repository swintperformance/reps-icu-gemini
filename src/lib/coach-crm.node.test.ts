import test from "node:test";
import assert from "node:assert/strict";
import {
  DEFAULT_MEMBERSHIP_TIERS,
  athleteMatchesTierFilter,
  computeAssignmentQueues,
  computeFallbackCoachMetrics,
  isStrictlyCompletedSession,
  normalizeRpcMetricsResponse,
  type AthleteProgramAssignment,
} from "./coach-crm";
import type { Athlete, PendingOneRmReview, Scheduled } from "./training";

function makeAthlete(overrides: Partial<Athlete> & { id: string; name: string }): Athlete {
  return {
    initials: overrides.name.slice(0, 2).toUpperCase(),
    sport: "Strength",
    dob: "1995-01-01",
    bodyweight: 180,
    unit: "lb",
    roundingIncrement: 5,
    program: "None",
    maxes: {},
    color: "mint",
    isActive: true,
    ...overrides,
  };
}

function makeScheduled(
  id: string,
  athleteId: string,
  date: string,
  completed: boolean,
  status?: Scheduled["status"],
): Scheduled {
  return {
    id,
    athleteId,
    name: `Session ${id}`,
    category: "Strength",
    blocks: [],
    date,
    completed,
    ...(status ? { status } : {}),
  };
}

test("isStrictlyCompletedSession excludes partial, in_progress, skipped, and not_started", () => {
  assert.equal(isStrictlyCompletedSession(makeScheduled("1", "a", "2027-01-02", true, "completed")), true);
  assert.equal(isStrictlyCompletedSession(makeScheduled("2", "a", "2027-01-02", true)), true);
  assert.equal(isStrictlyCompletedSession(makeScheduled("3", "a", "2027-01-02", true, "partial")), false);
  assert.equal(isStrictlyCompletedSession(makeScheduled("4", "a", "2027-01-02", true, "in_progress")), false);
  assert.equal(isStrictlyCompletedSession(makeScheduled("5", "a", "2027-01-02", true, "skipped")), false);
  assert.equal(isStrictlyCompletedSession(makeScheduled("6", "a", "2027-01-02", false, "completed")), false);
});

test("athleteMatchesTierFilter filters by All, Comped, Trial, Self-Coached, Paid Tier A, Paid Tier B", () => {
  const tierA = makeAthlete({ id: "a", name: "Alex", membershipTierId: "tier-paid-a" });
  const comped = makeAthlete({ id: "c", name: "Cam", membershipTierName: "Comped" });
  assert.equal(athleteMatchesTierFilter(tierA, "All", DEFAULT_MEMBERSHIP_TIERS), true);
  assert.equal(athleteMatchesTierFilter(tierA, "Paid Tier A", DEFAULT_MEMBERSHIP_TIERS), true);
  assert.equal(athleteMatchesTierFilter(tierA, "Paid Tier B", DEFAULT_MEMBERSHIP_TIERS), false);
  assert.equal(athleteMatchesTierFilter(comped, "Comped", DEFAULT_MEMBERSHIP_TIERS), true);
  assert.equal(athleteMatchesTierFilter(comped, "Trial", DEFAULT_MEMBERSHIP_TIERS), false);
});

test("computeAssignmentQueues uses athlete_program_assignments and exact days left", () => {
  const ref = new Date("2027-01-02T12:00:00");
  const athletes = [
    makeAthlete({ id: "a1", name: "No Prog" }),
    makeAthlete({ id: "a2", name: "Expiring" }),
    makeAthlete({ id: "a3", name: "Healthy" }),
    makeAthlete({ id: "a4", name: "Inactive", isActive: false }),
  ];
  const assignments: AthleteProgramAssignment[] = [
    {
      id: "asg-1",
      athleteId: "a2",
      programId: "p1",
      programTitle: "Block 1",
      startDate: "2026-12-01",
      endDate: "2027-01-06", // 4 days left
      status: "active",
    },
    {
      id: "asg-2",
      athleteId: "a3",
      programId: "p1",
      programTitle: "Block 1",
      startDate: "2026-12-01",
      endDate: "2027-02-01",
      status: "active",
    },
  ];
  const pending: PendingOneRmReview[] = [
    {
      id: "r1",
      athleteId: "a2",
      athleteName: "Expiring",
      workoutId: "w1",
      workoutName: "Test Day",
      workoutDate: "2027-01-01",
      blockId: "b1",
      itemId: "i1",
      setIndex: 0,
      sourceSetId: "w1:b1:i1:0",
      exercise: "Back squat",
      exerciseId: "ex-1",
      testMode: "rep_out",
      loggedWeight: 225,
      loggedReps: 5,
      rir: 0,
      previousOneRM: 250,
      currentOneRm: 250,
      proposedOneRM: 263,
      suggestedOneRm: 263,
      deltaPercent: 5.2,
      deltaPct: 5.2,
      unit: "lb",
      warnings: [],
      status: "pending",
      submittedAt: "2027-01-01T10:00:00Z",
    },
  ];

  const queue = computeAssignmentQueues({
    athletes,
    assignments,
    scheduled: [],
    pendingReviews: pending,
    referenceDate: ref,
  });

  assert.equal(queue.pendingApprovals.length, 1);
  assert.deepEqual(queue.noActiveProgram.map((e) => e.athleteId), ["a1"]);
  assert.equal(queue.expiringSoon.length, 1);
  assert.equal(queue.expiringSoon[0]?.daysLeft, 4);
});

test("computeFallbackCoachMetrics computes strict completion, YTD vs Calendar Year, roster movement, and shadow MRR", () => {
  const ref = new Date("2027-01-02T12:00:00");
  const athletes = [
    makeAthlete({
      id: "a1",
      name: "Returning Tier A",
      membershipTierId: "tier-paid-a",
      createdAt: "2026-10-01T00:00:00Z",
    }),
    makeAthlete({
      id: "a2",
      name: "New Tier B",
      membershipTierId: "tier-paid-b",
      createdAt: "2027-01-01T00:00:00Z",
    }),
    makeAthlete({
      id: "a3",
      name: "Reactivated Trial",
      membershipTierId: "tier-trial",
      createdAt: "2026-08-01T00:00:00Z",
      reactivatedAt: "2027-01-02T00:00:00Z",
    }),
  ];
  const scheduled = [
    makeScheduled("s1", "a1", "2027-01-02", true, "completed"),
    makeScheduled("s2", "a1", "2027-01-02", true, "partial"),
    makeScheduled("s3", "a2", "2026-06-15", true, "completed"), // 2026 calendar year, NOT 2026 YTD (Jan 1-2)
  ];

  const m = computeFallbackCoachMetrics({
    athletes,
    scheduled,
    tiers: DEFAULT_MEMBERSHIP_TIERS,
    tierFilter: "All",
    referenceDate: ref,
  });

  // Strict completion: 1 of 2 in 2027 YTD (partial excluded)
  assert.equal(m.ytd.current.programmed, 2);
  assert.equal(m.ytd.current.completed, 1);
  assert.equal(m.ytd.current.completionRate, 50);

  // 2026 YTD (Jan 1-2) is 0, while 2026 Calendar Year includes June session
  assert.equal(m.ytd.previous.programmed, 0);
  assert.equal(m.calendarYear.previous.programmed, 1);
  assert.equal(m.calendarYear.previous.completed, 1);

  // Roster movement
  assert.equal(m.roster.totalThisMonth, 3);
  assert.equal(m.roster.newThisMonth, 1);
  assert.equal(m.roster.reactivated, 1);
  assert.equal(m.roster.returningCarriedOver, 1);

  // Shadow MRR: 99 + 199 + 0 = 298, ARPU = 298 / 3 = 99.33
  assert.equal(m.shadowMrr, 298);
  assert.equal(m.arpu, 99.33);
});

test("normalizeRpcMetricsResponse marks source as rpc and overrides values cleanly", () => {
  const fallback = computeFallbackCoachMetrics({
    athletes: [],
    scheduled: [],
    tiers: DEFAULT_MEMBERSHIP_TIERS,
    tierFilter: "All",
    referenceDate: new Date("2027-01-02T12:00:00"),
  });
  const normalized = normalizeRpcMetricsResponse(
    {
      shadow_mrr: 495,
      arpu: 165,
      week: { current: { programmed: 10, completed: 8, completion_rate: 80 } },
      roster: { total_this_month: 3, returning_carried_over: 2, reactivated: 1, new_this_month: 0 },
    },
    fallback,
  );
  assert.equal(normalized.source, "rpc");
  assert.equal(normalized.shadowMrr, 495);
  assert.equal(normalized.arpu, 165);
  assert.equal(normalized.week.current.completionRate, 80);
  assert.equal(normalized.roster.returningCarriedOver, 2);
});
