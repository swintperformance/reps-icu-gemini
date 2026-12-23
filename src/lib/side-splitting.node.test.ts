import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildIntervalQueue,
  computeBlockDurationSec,
  computeExerciseDurationSec,
  computeWorkoutDurationSec,
  sessionSteps,
} from "./session-timer";
import { calculateWorkload } from "./strength-workload-adapter";
import {
  defaultSideLabels,
  resolveSideMode,
  type Athlete,
  type Block,
  type Workout,
} from "./training";

const athlete: Athlete = {
  id: "ath-1",
  name: "Alex",
  initials: "AL",
  sport: "Athlete",
  dob: "1995-01-01",
  bodyweight: 180,
  unit: "lb",
  roundingIncrement: 5,
  program: "Prep",
  maxes: {},
  color: "mint",
};

describe("Unilateral/contralateral R/L interval splitting", () => {
  it("defaults contralateral Bird Dog labels and per_side mode only for unilateral intervals", () => {
    assert.deepEqual(defaultSideLabels("Bird Dog"), ["R Arm / L Leg", "L Arm / R Leg"]);
    assert.deepEqual(defaultSideLabels("Split Squat Hold"), ["R", "L"]);

    // Unilateral + interval tracking defaults to per_side when unset
    assert.equal(
      resolveSideMode({ isUnilateral: true, effortMode: "MP" }, { workSeconds: 30, restIntervalSec: 15, interval: 45, intervalSec: 45 }),
      "per_side",
    );
    // Standard bilateral rep set stays 'none'
    assert.equal(
      resolveSideMode({ isUnilateral: true, effortMode: "RE" }, { workSeconds: 0, restIntervalSec: 0, interval: 0 }),
      "none",
    );
    // Explicit override always wins
    assert.equal(
      resolveSideMode({ side_mode: "none", isUnilateral: true, effortMode: "MP" }, { workSeconds: 30, restIntervalSec: 15, interval: 45 }),
      "none",
    );
  });

  it("computes single-source-of-truth durations for none, per_side, and asymmetric alternating_split", () => {
    const baseItem = {
      exercise: "Bird Dog",
      effortMode: "MP" as const,
      sets: [
        {
          reps: 1,
          weight: null,
          weightSource: null,
          done: false,
          interval: 45,
          intervalSec: 45,
          workSeconds: 30,
          workIntervalSec: 30,
          restIntervalSec: 15,
        },
      ],
    };

    // none: 30 + 15 = 45
    assert.equal(computeExerciseDurationSec({ ...baseItem, side_mode: "none" }), 45);
    // per_side: (30 + 15) * 2 = 90
    assert.equal(computeExerciseDurationSec({ ...baseItem, side_mode: "per_side" }), 90);
    // alternating_split asymmetric [20, 40] + 15 rest each = (20+15) + (40+15) = 90
    assert.equal(
      computeExerciseDurationSec({
        ...baseItem,
        side_mode: "alternating_split",
        per_side_work_sec: [20, 40],
      }),
      90,
    );
    // alternating_split asymmetric [25, 35] + 10 rest -> actually [25, 45] with 15 rest = 40 + 60 = 100
    assert.equal(
      computeExerciseDurationSec({
        ...baseItem,
        side_mode: "alternating_split",
        per_side_work_sec: [25, 45],
      }),
      100,
    );
  });

  it("emits sequential side-labeled queue segments while keeping one completion step per round", () => {
    const block: Block = {
      id: "mp-bird-dog",
      title: "Prep Circuit",
      blockType: "circuit",
      exercise: "Bird Dog",
      percent: null,
      effort: "MP",
      effortMode: "MP",
      side_mode: "alternating_split",
      side_labels: ["R Arm / L Leg", "L Arm / R Leg"],
      per_side_work_sec: [20, 30],
      sets: [
        { reps: 1, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 30, workIntervalSec: 30, restIntervalSec: 15 },
        { reps: 1, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 30, workIntervalSec: 30, restIntervalSec: 15 },
      ],
    };
    const workout: Workout = { id: "w-bd", name: "Prep Day", category: "Recovery", blocks: [block] };

    // Single completion step per round (2 rounds -> 2 steps, NO duplicate rows)
    const steps = sessionSteps(workout);
    assert.equal(steps.length, 2);
    assert.equal(steps[0]?.sideSegments?.length, 4);
    assert.equal(steps[0]?.sideSegments?.[0]?.label, "Bird Dog — R Arm / L Leg");
    assert.equal(steps[0]?.sideSegments?.[0]?.phase, "Work");
    assert.equal(steps[0]?.sideSegments?.[0]?.seconds, 20);
    assert.equal(steps[0]?.sideSegments?.[1]?.phase, "Rest");
    assert.equal(steps[0]?.sideSegments?.[2]?.label, "Bird Dog — L Arm / R Leg");
    assert.equal(steps[0]?.sideSegments?.[2]?.seconds, 30);

    // Flat queue emits all 8 segments (4 per round * 2 rounds)
    const queue = buildIntervalQueue(workout);
    assert.equal(queue.length, 8);
    assert.equal(queue[0]?.label, "Bird Dog — R Arm / L Leg");
    assert.equal(queue[2]?.label, "Bird Dog — L Arm / R Leg");

    // Duration matches sum of queue segments: 2 * ((20+15) + (30+15)) = 160s
    assert.equal(computeBlockDurationSec(block), 160);
    assert.equal(computeWorkoutDurationSec(workout), 160);
  });

  it("supports excludeFinalRoundRest on circuit blocks and keeps list blocks multiplier-free", () => {
    const circuit: Block = {
      id: "c1",
      blockType: "circuit",
      exercise: "Bird Dog",
      percent: null,
      effort: "MP",
      effortMode: "MP",
      side_mode: "per_side",
      restAfterSeconds: 60,
      sets: [
        { reps: 1, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 30, restIntervalSec: 15 },
      ],
    };
    assert.equal(computeBlockDurationSec(circuit, { isLastBlock: false }), 150);
    assert.equal(computeBlockDurationSec(circuit, { isLastBlock: false, excludeFinalRoundRest: true }), 90);

    const listBlock: Block = {
      id: "l1",
      blockType: "list",
      roundInterval: 240, // must be ignored
      exercise: "Bird Dog",
      percent: null,
      effort: "MP",
      effortMode: "MP",
      side_mode: "per_side",
      sets: [
        { reps: 1, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 30, restIntervalSec: 15 },
      ],
    };
    assert.equal(computeBlockDurationSec(listBlock), 90);
  });

  it("scales MP metabolic workload v2 with side_mode work duration without duplicating rows", () => {
    const makeW = (sideMode: "none" | "per_side"): Workout => ({
      id: `w-${sideMode}`,
      name: "Prep",
      category: "Recovery",
      blocks: [
        {
          id: "b1",
          blockType: "list",
          exercise: "Bird Dog",
          percent: null,
          effort: "MP",
          effortMode: "MP",
          side_mode: sideMode,
          sets: [
            { reps: 1, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 30, restIntervalSec: 15 },
          ],
        },
      ],
    });
    const single = calculateWorkload(makeW("none"), athlete, "planned");
    const bothSides = calculateWorkload(makeW("per_side"), athlete, "planned");
    assert.equal(single.normalizedLoads.length, 1);
    assert.equal(bothSides.normalizedLoads.length, 1);
    assert.ok(bothSides.S_met > single.S_met, "per_side MP should produce higher S_met than single");
    assert.equal(single.S_neuro, 0);
    assert.equal(bothSides.S_neuro, 0);
  });

  it("recomputes circuit duration immediately when toggling R/L sides even with block roundInterval", () => {
    const baseCircuit: Block = {
      id: "c-int",
      blockType: "circuit",
      roundInterval: 120,
      exercise: "Bird Dog",
      percent: null,
      effort: "MP",
      effortMode: "MP",
      side_mode: "none",
      sets: [
        { reps: 1, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 30, restIntervalSec: 15 },
      ],
    };
    const singleSec = computeBlockDurationSec(baseCircuit);
    const perSideSec = computeBlockDurationSec({ ...baseCircuit, side_mode: "per_side" });
    const splitSec = computeBlockDurationSec({
      ...baseCircuit,
      side_mode: "alternating_split",
      per_side_work_sec: [20, 40],
    });
    assert.equal(singleSec, 120);
    assert.equal(perSideSec, 165); // 120 + extra 45s for second side
    assert.equal(splitSec, 165); // 120 + ((20+15)+(40+15) - (30+15))
  });
});
