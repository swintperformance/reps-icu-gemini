import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  ONE_RM_APPROVAL_THRESHOLD_PCT,
  assignProgram,
  buildPendingOneRmProposal,
  computeCoachTodoQueues,
  deriveOneRmUpdateFromSet,
  formatDaysLeftLabel,
  sampleAthletes,
  samplePrograms,
  upsertPendingOneRmReview,
  type Block,
  type Scheduled,
  type TrainingSet,
} from "./training";
import { buildStepRestRecord, resolveBlockTimer, sessionSteps, startTimer, stepTargetSeconds } from "./session-timer";

describe("Pass 5: RIR -> 1RM Approval Queue, Strict Block Timers, and Coach To-Do Queues", () => {
  it("computes e1RM from effective reps (reps + RIR), enforces >= 3% threshold, and never auto-mutates athlete maxes", () => {
    const athlete = structuredClone(sampleAthletes[0]!); // Back squat: 315, roundingIncrement: 5
    const initialMax = athlete.maxes["Back squat"];

    // 255 lb x 5 @ 2 RIR -> effective reps = 7 -> 255 * (1 + 7/30) = 314.5 -> rounds to 315 (0% delta vs 315)
    const minorSet: TrainingSet = {
      reps: 5,
      weight: 255,
      weightSource: "manual",
      done: true,
      interval: 120,
      workSeconds: 0,
      rir: 2,
      rirManual: true,
      testMode: "rep_out",
      isTestSet: true,
    };
    const derivedMinor = deriveOneRmUpdateFromSet({
      exercise: "Back Squat",
      set: minorSet,
      roundingIncrement: athlete.roundingIncrement,
    });
    assert.ok(derivedMinor);
    assert.equal(derivedMinor.rir, 2);
    assert.equal(derivedMinor.estimatedOneRM, 315);

    const minorProposal = buildPendingOneRmProposal({
      athlete,
      workout: { id: "w-1", name: "Lower", date: "2026-12-10" },
      blockId: "b-1",
      itemId: "b-1",
      setIndex: 0,
      exercise: "Back Squat",
      set: minorSet,
    });
    assert.equal(minorProposal, null, "delta under 3% should not create pending review");
    assert.equal(athlete.maxes["Back squat"], initialMax, "athlete max must remain untouched");

    // Change RIR to 4 (255 x (5 + 4 = 9) = 331.5 -> 330 lb, +4.8% >= 3%)
    const significantSet: TrainingSet = {
      ...minorSet,
      rir: 4,
    };
    const sigProposal = buildPendingOneRmProposal({
      athlete,
      workout: { id: "w-1", name: "Lower", date: "2026-12-10" },
      blockId: "b-1",
      itemId: "b-1",
      setIndex: 0,
      exercise: "Back Squat",
      set: significantSet,
    });
    assert.ok(sigProposal);
    assert.equal(sigProposal.rir, 4);
    assert.equal(sigProposal.currentOneRm, 315);
    assert.equal(sigProposal.suggestedOneRm, 330);
    assert.ok(Math.abs(sigProposal.deltaPct ?? 0) >= ONE_RM_APPROVAL_THRESHOLD_PCT);
    assert.equal(sigProposal.status, "pending");
    assert.equal(athlete.maxes["Back squat"], initialMax, "RIR edit must never auto-overwrite 1RM");

    // Updating the same sourceSetId updates the existing pending record rather than duplicating
    const updatedSet: TrainingSet = { ...significantSet, rir: 5 }; // 255 * (1 + 10/30) = 340
    const updatedProposal = buildPendingOneRmProposal({
      athlete,
      workout: { id: "w-1", name: "Lower", date: "2026-12-10" },
      blockId: "b-1",
      itemId: "b-1",
      setIndex: 0,
      exercise: "Back Squat",
      set: updatedSet,
    });
    assert.ok(updatedProposal);
    const queue = upsertPendingOneRmReview([sigProposal], updatedProposal);
    assert.equal(queue.length, 1);
    assert.equal(queue[0]!.suggestedOneRm, 340);
    assert.equal(queue[0]!.rir, 5);

    // Non-test set ("none") never triggers a pending proposal even with high RIR
    const normalSet: TrainingSet = { ...updatedSet, testMode: "none", isTestSet: false };
    assert.equal(
      buildPendingOneRmProposal({
        athlete,
        workout: { id: "w-1", name: "Lower", date: "2026-12-10" },
        blockId: "b-1",
        itemId: "b-1",
        setIndex: 0,
        exercise: "Back Squat",
        set: normalSet,
      }),
      null,
    );
  });

  it("resolves block timers strictly across ALL exercises in the block and respects timerEnabled toggle", () => {
    const baseSet = (overrides: Partial<TrainingSet> = {}): TrainingSet => ({
      reps: 5,
      weight: null,
      weightSource: null,
      done: false,
      interval: 0,
      workSeconds: 0,
      ...overrides,
    });
    const stepsFor = (blk: Block) =>
      sessionSteps({ id: "w-timer", name: "Timer", category: "Strength", blocks: [blk] });

    // 1. All exercises have work + rest -> work_rest
    const workRestBlock: Block = {
      id: "blk-wr",
      exercise: "Kettlebell Swing",
      percent: null,
      effort: "RE",
      sets: [baseSet({ workSeconds: 40, restIntervalSec: 20 })],
      subExercises: [
        {
          id: "sub-1",
          exercise: "Plank",
          percent: null,
          effort: "RE",
          sets: [baseSet({ workIntervalSec: 30, restIntervalSec: 15 })],
        },
      ],
    };
    const wrResolved = resolveBlockTimer(workRestBlock);
    assert.equal(wrResolved.mode, "work_rest");
    assert.equal(wrResolved.workIntervalSec, 40);
    assert.equal(wrResolved.restIntervalSec, 20);

    const wrSteps = stepsFor(workRestBlock);
    assert.equal(wrSteps[0]!.timerMode, "work_rest");
    assert.equal(wrSteps[0]!.workSeconds, 40);
    assert.equal(wrSteps[0]!.restIntervalSec, 20);
    assert.equal(wrSteps[0]!.baseSeconds, 105);
    const t0 = 1_000_000;
    const restRec = buildStepRestRecord(wrSteps[0]!, startTimer(t0, 0), t0);
    assert.equal(restRec.actualRestSeconds, 20);

    // 2. Lone restIntervalSec (no work) on primary + missing on sub-exercise must NOT hijack -> off
    const loneRestBlock: Block = {
      id: "blk-lone-rest",
      exercise: "Back Squat",
      percent: 75,
      effort: "RE",
      sets: [baseSet({ restIntervalSec: 90 })],
      subExercises: [
        {
          id: "sub-2",
          exercise: "Hip Flexor Stretch",
          percent: null,
          effort: "Mobility",
          sets: [baseSet()],
        },
      ],
    };
    assert.equal(resolveBlockTimer(loneRestBlock).mode, "off");
    const loneStep = stepsFor(loneRestBlock)[0]!;
    assert.equal(loneStep.intervalKind, "none");
    assert.equal(loneStep.timerMode, "off");
    assert.equal(stepTargetSeconds(loneStep, startTimer(t0, 0)), 0);

    // 3. Partial intervals (primary has interval, sub-exercise does not) -> off (must not hijack live timer)
    const partialIntervalBlock: Block = {
      id: "blk-partial-int",
      exercise: "Back Squat",
      percent: 75,
      effort: "RE",
      sets: [baseSet({ interval: 120 })],
      subExercises: [
        {
          id: "sub-3",
          exercise: "RDL",
          percent: null,
          effort: "RE",
          sets: [baseSet({ interval: 0 })],
        },
      ],
    };
    assert.equal(resolveBlockTimer(partialIntervalBlock).mode, "off");
    const partialStep = stepsFor(partialIntervalBlock)[0]!;
    assert.equal(partialStep.intervalKind, "none");
    assert.equal(partialStep.timerMode, "off");
    assert.equal(stepTargetSeconds(partialStep, startTimer(t0, 0)), 0);

    // 4. All exercises have interval > 0 -> interval
    const allIntervalBlock: Block = {
      id: "blk-all-int",
      exercise: "Back Squat",
      percent: 75,
      effort: "RE",
      sets: [baseSet({ interval: 120 })],
      subExercises: [
        {
          id: "sub-4",
          exercise: "RDL",
          percent: null,
          effort: "RE",
          sets: [baseSet({ intervalSec: 90 })],
        },
      ],
    };
    assert.equal(resolveBlockTimer(allIntervalBlock).mode, "interval");
    assert.equal(stepsFor(allIntervalBlock)[0]!.intervalKind, "exercise");
    assert.equal(stepsFor(allIntervalBlock)[0]!.baseSeconds, 210);

    // 5. timerEnabled: false disables header timer completely
    const disabledBlock: Block = { ...workRestBlock, timerEnabled: false };
    assert.equal(resolveBlockTimer(disabledBlock).mode, "off");
    const disabledStep = stepsFor(disabledBlock)[0]!;
    assert.equal(disabledStep.intervalKind, "none");
    assert.equal(disabledStep.timerMode, "off");
    assert.equal(stepTargetSeconds(disabledStep, startTimer(t0, 0)), 0);
  });

  it("computes Coach To-Do queues with 0-day/expired as noActiveProgram and singular/plural days left", () => {
    const program = samplePrograms[0]!;
    const aActive = sampleAthletes[0]!;
    const aExpiring1 = sampleAthletes[1]!;
    const aExpiring4 = sampleAthletes[2]!;
    const aExpired = sampleAthletes[3]!;
    const aNone = sampleAthletes[4]!;

    const refDate = new Date("2026-12-10T12:00:00Z");
    const makeSession = (athleteId: string, date: string): Scheduled => ({
      ...assignProgram(program, sampleAthletes[0]!, date, "todo")[0]!,
      id: `s-${athleteId}-${date}`,
      athleteId,
      date,
    });

    const scheduled: Scheduled[] = [
      makeSession(aActive.id, "2026-12-20"), // 10 days left -> active
      makeSession(aExpiring1.id, "2026-12-11"), // 1 day left -> expiringSoon
      makeSession(aExpiring4.id, "2026-12-14"), // 4 days left -> expiringSoon
      makeSession(aExpired.id, "2026-12-10"), // 0 days left -> noActiveProgram
    ];

    const queues = computeCoachTodoQueues({
      athletes: [aActive, aExpiring1, aExpiring4, aExpired, aNone],
      scheduled,
      pendingReviews: [],
      referenceDate: refDate,
    });

    assert.equal(queues.athleteStatuses[aActive.id]?.status, "active");
    assert.equal(queues.expiringSoon.length, 2);
    assert.equal(queues.expiringSoon[0]!.label, formatDaysLeftLabel(aExpiring1.name, 1));
    assert.ok(queues.expiringSoon[0]!.label.endsWith("(1 day left)"));
    assert.ok(queues.expiringSoon[1]!.label.endsWith("(4 days left)"));

    assert.equal(queues.noActiveProgram.length, 2);
    assert.deepEqual(
      queues.noActiveProgram.map((e) => e.athleteId),
      [aExpired.id, aNone.id],
    );
  });
});
