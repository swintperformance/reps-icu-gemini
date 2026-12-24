import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  groupAssignedProgramBatches,
  selectSessionsForProgramRemoval,
  type Program,
  type Scheduled,
} from "./training";

const programs: Program[] = [
  { id: "prog-1", name: "Strength Block", weeks: 4, blockLength: 4, category: "Strength", days: [] },
  { id: "prog-2", name: "Power Phase", weeks: 3, blockLength: 3, category: "Power", days: [] },
];

function makeSession(overrides: Partial<Scheduled> & { id: string; date: string }): Scheduled {
  return {
    name: "Day 1",
    category: "Strength",
    blocks: [],
    athleteId: "ath-1",
    completed: false,
    ...overrides,
  };
}

describe("Assigned program batch grouping & safe removal", () => {
  it("groups sessions by assignmentId, then programId+athleteId+startDate, then programId+athleteId fallback, ignoring standalone workouts", () => {
    const sessions: Scheduled[] = [
      makeSession({ id: "s1", date: "2026-12-01", programId: "prog-1", programStartDate: "2026-12-01", completed: true, completedAt: "2026-12-01T10:00:00Z" }),
      makeSession({ id: "s2", date: "2026-12-03", programId: "prog-1", programStartDate: "2026-12-01" }),
      makeSession({ id: "s3", date: "2027-01-05", programId: "prog-1", programStartDate: "2027-01-05" }),
      makeSession({ id: "s4", date: "2026-12-10", programId: "prog-2", athleteId: "ath-1" }),
      makeSession({ id: "s5", date: "2026-12-12", programId: "prog-2", athleteId: "ath-1" }),
      makeSession({ id: "s6", date: "2026-12-10", programId: "prog-2", athleteId: "ath-2" }),
      makeSession({ id: "s7", date: "2026-12-15", programId: "prog-1", assignmentId: "batch-xyz" }),
      makeSession({ id: "standalone", date: "2026-12-02" }),
    ];

    const allForAth1 = groupAssignedProgramBatches(sessions, programs, "ath-1");
    assert.equal(allForAth1.length, 4);

    const first = allForAth1.find((b) => b.key === "prog-1::ath-1::2026-12-01");
    assert.ok(first);
    assert.equal(first.programName, "Strength Block");
    assert.equal(first.sessions.length, 2);
    assert.equal(first.completedCount, 1);
    assert.equal(first.incompleteCount, 1);

    const fallback = allForAth1.find((b) => b.key === "prog-2::ath-1");
    assert.ok(fallback);
    assert.equal(fallback.startDate, "2026-12-10");
    assert.equal(fallback.sessions.length, 2);

    const explicitBatch = allForAth1.find((b) => b.key === "assignment::batch-xyz");
    assert.ok(explicitBatch);
    assert.equal(explicitBatch.sessions.length, 1);
  });

  it("protects completed logs by default in incomplete_future mode and removes everything in all mode", () => {
    const batchSessions: Scheduled[] = [
      makeSession({ id: "done-1", date: "2026-12-01", programId: "prog-1", completed: true, completedAt: "2026-12-01T12:00:00Z" }),
      makeSession({ id: "done-2", date: "2026-12-03", programId: "prog-1", completed: false, completedAt: "2026-12-03T12:00:00Z" }),
      makeSession({ id: "todo-1", date: "2026-12-05", programId: "prog-1", completed: false }),
      makeSession({ id: "todo-2", date: "2026-12-07", programId: "prog-1", completed: false }),
    ];

    const safe = selectSessionsForProgramRemoval(batchSessions, "incomplete_future");
    assert.deepEqual(safe.toRemove.map((s) => s.id), ["todo-1", "todo-2"]);
    assert.deepEqual(safe.protectedSessions.map((s) => s.id), ["done-1", "done-2"]);

    const all = selectSessionsForProgramRemoval(batchSessions, "all");
    assert.deepEqual(all.toRemove.map((s) => s.id), ["done-1", "done-2", "todo-1", "todo-2"]);
    assert.equal(all.protectedSessions.length, 0);
  });
});
