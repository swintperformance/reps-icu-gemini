import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  advanceSideSubStepOrStep,
  applyCompletedStepToWorkout,
  buildIntervalQueue,
  buildSetSideSegments,
  computeBlockDurationSec,
  computeExerciseDurationSec,
  computeWorkoutDurationSec,
  firstIncompleteStepIndex,
  formatCountUpClock,
  resetTimerPhase,
  sessionSteps,
  startTimer,
  tickSessionTimer,
  timerElapsed,
} from "./session-timer";
import { calculateWorkload } from "./strength-workload-adapter";
import {
  defaultSideLabels,
  isEligibleForBilateralSideToggle,
  reorderBlockExercises,
  resolveSideMode,
  toggleBlockItemSideSplit,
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

  it("applies 3-tier precedence: Priority 1 exercise work+rest beats roundInterval; Priority 2 fallback adds R/L delta", () => {
    const allDefinedCircuit: Block = {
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
    // Priority 1 wins because every exercise defines both work (30s) and rest (15s)
    assert.equal(computeBlockDurationSec(allDefinedCircuit), 45);
    assert.equal(computeBlockDurationSec({ ...allDefinedCircuit, side_mode: "per_side" }), 90);
    assert.equal(
      computeBlockDurationSec({
        ...allDefinedCircuit,
        side_mode: "alternating_split",
        per_side_work_sec: [20, 40],
      }),
      90,
    );

    // Adding a second exercise without work/rest falls back to Priority 2 (roundInterval: 120)
    // and toggling R/L sides still recomputes duration (+45s for the extra side)
    const fallbackCircuit: Block = {
      ...allDefinedCircuit,
      subExercises: [
        {
          id: "sub-no-timer",
          exercise: "Band Pull-Apart",
          percent: null,
          effort: "RE",
          sets: [{ reps: 12, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 }],
        },
      ],
    };
    const singleSec = computeBlockDurationSec(fallbackCircuit);
    const perSideSec = computeBlockDurationSec({ ...fallbackCircuit, side_mode: "per_side" });
    const splitSec = computeBlockDurationSec({
      ...fallbackCircuit,
      side_mode: "alternating_split",
      per_side_work_sec: [20, 40],
    });
    assert.equal(singleSec, 120);
    assert.equal(perSideSec, 165); // 120 + extra 45s for second side
    assert.equal(splitSec, 165); // 120 + ((20+15)+(40+15) - (30+15))
  });

  it("steps through Left/Right sub-steps on Next without duplicating completed sets, and resets count-up phase to 0:00", () => {
    const workout: Workout = {
      id: "w-rl-step",
      name: "Split List",
      category: "Recovery",
      blocks: [
        {
          id: "l-rl",
          blockType: "list",
          exercise: "Split Squat Hold",
          percent: null,
          effort: "MP",
          effortMode: "MP",
          side_mode: "alternating_split",
          per_side_work_sec: [20, 30],
          sets: [
            { reps: 1, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 20, workIntervalSec: 20, restIntervalSec: 10 },
          ],
        },
      ],
    };
    const steps = sessionSteps(workout);
    assert.equal(steps.length, 1);
    assert.equal(steps[0]?.sideSegments?.length, 4); // R Work (20), R Rest (10), L Work (30), L Rest (10)

    let state = startTimer(0, 0);
    // Advance R Work -> R Rest (sub-step only, no completion)
    const s1 = advanceSideSubStepOrStep(state, steps, 5_000);
    assert.equal(s1.advancedSubStep, true);
    assert.equal(s1.completedStep, null);
    assert.equal(s1.state.cursor, 0);
    assert.equal(timerElapsed(s1.state, 5_000).phase, 20);
    state = s1.state;

    // Advance R Rest -> L Work
    const s2 = advanceSideSubStepOrStep(state, steps, 6_000);
    assert.equal(s2.advancedSubStep, true);
    assert.equal(s2.completedStep, null);
    assert.equal(timerElapsed(s2.state, 6_000).phase, 30);
    state = s2.state;

    // Advance L Work -> L Rest
    const s3 = advanceSideSubStepOrStep(state, steps, 7_000);
    assert.equal(s3.advancedSubStep, true);
    assert.equal(s3.completedStep, null);
    assert.equal(timerElapsed(s3.state, 7_000).phase, 60);
    state = s3.state;

    // Final Next completes the single set step
    const s4 = advanceSideSubStepOrStep(state, steps, 8_000);
    assert.equal(s4.advancedSubStep, false);
    assert.ok(s4.completedStep);
    assert.equal(s4.state.cursor, 1);

    // Count-up stopwatch formatting and phase reset
    assert.equal(formatCountUpClock(0), "0:00");
    assert.equal(formatCountUpClock(0.9), "0:00");
    assert.equal(formatCountUpClock(65), "1:05");
    const elapsedState = startTimer(0, 0);
    assert.equal(formatCountUpClock(timerElapsed(elapsedState, 12_000).phase), "0:12");
    const reset = resetTimerPhase(elapsedState, 12_000);
    assert.equal(formatCountUpClock(timerElapsed(reset, 12_000).phase), "0:00");
    assert.equal(timerElapsed(reset, 12_000).total, 12);
  });

  it("emits 1 or 2 segments in interval-only mode, 2 or 4 in work/rest mode, and prevents cross-exercise bleed", () => {
    const intervalSet = { reps: 1, weight: null, weightSource: null, done: false, interval: 30, intervalSec: 30, workSeconds: 20 };
    const intOff = buildSetSideSegments(
      { id: "ex-a", exercise: "Pallof Hold", side_mode: "none" },
      intervalSet,
    );
    assert.equal(intOff.segments.length, 1);
    assert.equal(intOff.segments[0]?.seconds, 30);
    assert.equal(intOff.segments[0]?.sideLabel, undefined);
    assert.equal(intOff.segments[0]?.exerciseId, "ex-a");

    const intOn = buildSetSideSegments(
      { id: "ex-a", exercise: "Pallof Hold", side_mode: "per_side", side_labels: ["L", "R"] },
      intervalSet,
    );
    assert.equal(intOn.segments.length, 2);
    assert.deepEqual(
      intOn.segments.map((s) => ({ sideLabel: s.sideLabel, seconds: s.seconds, exerciseId: s.exerciseId })),
      [
        { sideLabel: "L", seconds: 30, exerciseId: "ex-a" },
        { sideLabel: "R", seconds: 30, exerciseId: "ex-a" },
      ],
    );

    const wrSet = { reps: 1, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 30, workIntervalSec: 30, restIntervalSec: 15 };
    const wrOff = buildSetSideSegments(
      { id: "ex-b", exercise: "Dead Bug", side_mode: "none" },
      wrSet,
    );
    assert.equal(wrOff.segments.length, 2);
    assert.deepEqual(wrOff.segments.map((s) => s.phase), ["Work", "Rest"]);

    const wrOn = buildSetSideSegments(
      { id: "ex-b", exercise: "Dead Bug", side_mode: "per_side", side_labels: ["L", "R"] },
      wrSet,
    );
    assert.equal(wrOn.segments.length, 4);
    assert.deepEqual(
      wrOn.segments.map((s) => ({ sideLabel: s.sideLabel, phase: s.phase, seconds: s.seconds })),
      [
        { sideLabel: "L", phase: "Work", seconds: 30 },
        { sideLabel: "L", phase: "Rest", seconds: 15 },
        { sideLabel: "R", phase: "Work", seconds: 30 },
        { sideLabel: "R", phase: "Rest", seconds: 15 },
      ],
    );

    // Multi-exercise block: Ex A (split OFF) followed by Ex B (split ON) -> zero cross-exercise bleed
    const multiBlock: Block = {
      id: "blk-multi",
      blockType: "list",
      exercise: "Goblet Squat",
      side_mode: "none",
      percent: null,
      effort: "RE",
      sets: [{ reps: 1, weight: null, weightSource: null, done: false, interval: 40, intervalSec: 40, workSeconds: 0 }],
      subExercises: [
        {
          id: "sub-split",
          exercise: "Side Plank",
          side_mode: "per_side",
          side_labels: ["L", "R"],
          percent: null,
          effort: "MP",
          effortMode: "MP",
          sets: [{ reps: 1, weight: null, weightSource: null, done: false, interval: 30, intervalSec: 30, workSeconds: 0 }],
        },
      ],
    };
    const multiSteps = sessionSteps({ id: "w-multi", name: "Multi", category: "Strength", blocks: [multiBlock] });
    assert.equal(multiSteps.length, 2);
    assert.equal(multiSteps[0]?.exerciseId, "blk-multi");
    assert.equal(multiSteps[0]?.exerciseName, "Goblet Squat");
    assert.equal(multiSteps[0]?.setIndex, 0);
    assert.equal(multiSteps[0]?.sideSegments, undefined);
    assert.equal(multiSteps[1]?.exerciseId, "sub-split");
    assert.equal(multiSteps[1]?.exerciseName, "Side Plank");
    assert.equal(multiSteps[1]?.setIndex, 0);
    const segs = multiSteps[1]?.sideSegments ?? [];
    assert.equal(segs.length, 2);
    assert.equal(segs[0]?.exerciseName, "Side Plank");
    assert.equal(segs[0]?.sideLabel, "L");
    assert.equal(segs[1]?.exerciseName, "Side Plank");
    assert.equal(segs[1]?.sideLabel, "R");

    // Reordering keeps side_mode / side_labels strictly on the moved exercise
    const reordered = reorderBlockExercises(multiBlock, 1, 0);
    assert.equal(reordered.exercise, "Side Plank");
    assert.equal(reordered.side_mode, "per_side");
    assert.deepEqual(reordered.side_labels, ["L", "R"]);
    assert.equal(reordered.subExercises?.[0]?.exercise, "Goblet Squat");
    assert.equal(reordered.subExercises?.[0]?.side_mode, "none");
  });

  it("gates L/R toggle strictly to unilateral non-centered exercises, toggles per exercise, and keeps duration sums consistent", () => {
    // Eligibility: ONLY explicit isUnilateral: true (and non-centered) exercises receive L/R toggle
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Barbell Back Squat", isUnilateral: false }), false);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Barbell Back Squat" }), false);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Front Squat", isUnilateral: false }), false);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Deadlift", isUnilateral: false }), false);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Bench Press", isUnilateral: false }), false);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Lat Stretch", isUnilateral: false }), false);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Bird Dog" }), false);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Bulgarian Split Squat" }), false);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Walking Lunge" }), false);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Single-Arm Row" }), false);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Unknown Custom Move" }), false);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Cat-Cow", isUnilateral: false }), false);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Cat-Cow", isUnilateral: true }), false);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Single-Leg RDL" }, { isUnilateral: true }), true);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Bird Dog", isUnilateral: true }), true);
    assert.equal(isEligibleForBilateralSideToggle({ exercise: "Bulgarian Split Squat", isUnilateral: true }), true);

    // Multi-exercise Priority 1 circuit sums all exercises in each round (no max->sum jump on toggle)
    const circuit: Block = {
      id: "c-bilat",
      blockType: "circuit",
      exercise: "Lat Stretch",
      isUnilateral: true,
      side_mode: "none",
      percent: null,
      effort: "MP",
      effortMode: "MP",
      sets: [
        { reps: 1, weight: null, weightSource: null, done: false, interval: 45, intervalSec: 45, workSeconds: 30, workIntervalSec: 30, restIntervalSec: 15 },
      ],
      subExercises: [
        {
          id: "sub-cat-cow",
          exercise: "Cat-Cow",
          isUnilateral: false,
          percent: null,
          effort: "MP",
          effortMode: "MP",
          sets: [
            { reps: 1, weight: null, weightSource: null, done: false, interval: 30, intervalSec: 30, workSeconds: 30, workIntervalSec: 30, restIntervalSec: 0 },
          ],
        },
        {
          id: "sub-rest",
          kind: "rest",
          restSeconds: 20,
          exercise: "Rest",
          percent: null,
          effort: "Rest",
          sets: [],
        },
      ],
      restAfterSeconds: 60,
    };

    // Inside block: 45 (Lat Stretch) + 30 (Cat-Cow) + 20 (in-block rest) = 95s
    assert.equal(computeBlockDurationSec(circuit, { isLastBlock: true }), 95);
    assert.equal(computeBlockDurationSec(circuit, { isLastBlock: false }), 155);

    // Toggle L/R ON only for item 0 (Lat Stretch): sets ["L", "R"], leaves Cat-Cow untouched
    const toggled = toggleBlockItemSideSplit(circuit, 0, true);
    assert.equal(toggled.side_mode, "per_side");
    assert.deepEqual(toggled.side_labels, ["L", "R"]);
    assert.equal(toggled.subExercises?.[0]?.side_mode, undefined);

    // Exact +45s delta (90 + 30 + 20 = 140s inside block; +60s transition = 200s)
    assert.equal(computeBlockDurationSec(toggled, { isLastBlock: true }), 140);
    assert.equal(computeBlockDurationSec(toggled, { isLastBlock: false }), 200);
    const secondBlock: Block = {
      id: "b-fin",
      blockType: "list",
      exercise: "Front Plank",
      percent: null,
      effort: "MP",
      sets: [{ reps: 1, weight: null, weightSource: null, done: false, interval: 40, intervalSec: 40, workSeconds: 0 }],
    };
    const w: Workout = { id: "w-sum", name: "Sum", category: "Recovery", blocks: [toggled, secondBlock] };
    assert.equal(computeWorkoutDurationSec(w), 240);

    // Queue emits Left Work -> Left Rest -> Right Work -> Right Rest for Lat Stretch, then Cat-Cow once
    const q = buildIntervalQueue(w);
    assert.deepEqual(
      q.slice(0, 5).map((s) => ({ name: s.exerciseName, side: s.sideLabel, phase: s.phase, sec: s.seconds })),
      [
        { name: "Lat Stretch", side: "L", phase: "Work", sec: 30 },
        { name: "Lat Stretch", side: "L", phase: "Rest", sec: 15 },
        { name: "Lat Stretch", side: "R", phase: "Work", sec: 30 },
        { name: "Lat Stretch", side: "R", phase: "Rest", sec: 15 },
        { name: "Cat-Cow", side: undefined, phase: "Work", sec: 30 },
      ],
    );

    // Priority 2 with in-block rest does not double-count inBlockRest when a bilateral exercise is split
    const p2Circuit: Block = {
      ...circuit,
      roundInterval: 100,
      restAfterSeconds: 0,
      subExercises: [
        {
          id: "sub-untimed",
          exercise: "Band Pull-Apart",
          percent: null,
          effort: "RE",
          sets: [{ reps: 10, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 }],
        },
        circuit.subExercises![1]!,
      ],
    };
    assert.equal(computeBlockDurationSec(p2Circuit), 120); // 100 + 20 in-block rest
    assert.equal(computeBlockDurationSec(toggleBlockItemSideSplit(p2Circuit, 0, true)), 165); // 100 + 45 extra side + 20 in-block rest
  });

  it("progresses LIST blocks per exercise+set, checks off immediately, and waits for both R/L sides", () => {
    const listWorkout: Workout = {
      id: "w-list-prog",
      name: "Prep List",
      category: "Mobility/Isometric",
      blocks: [
        {
          id: "ex-cat-cow",
          blockType: "list",
          exercise: "Cat-Cow",
          percent: null,
          effort: "MP",
          effortMode: "MP",
          sets: [
            { reps: 1, weight: null, weightSource: null, done: false, interval: 20, intervalSec: 20, workSeconds: 0 },
            { reps: 1, weight: null, weightSource: null, done: false, interval: 20, intervalSec: 20, workSeconds: 0 },
          ],
          subExercises: [
            {
              id: "ex-bird-dog",
              exercise: "Bird Dog",
              isUnilateral: true,
              side_mode: "per_side",
              side_labels: ["R", "L"],
              percent: null,
              effort: "MP",
              effortMode: "MP",
              sets: [
                { reps: 1, weight: null, weightSource: null, done: false, interval: 15, intervalSec: 15, workSeconds: 0 },
                { reps: 1, weight: null, weightSource: null, done: false, interval: 15, intervalSec: 15, workSeconds: 0 },
              ],
            },
          ],
        },
      ],
    };

    const steps = sessionSteps(listWorkout);
    assert.equal(steps.length, 4);
    assert.deepEqual(
      steps.map((s) => ({ id: s.exerciseId, set: s.setIndex, segs: s.sideSegments?.length ?? 0 })),
      [
        { id: "ex-cat-cow", set: 0, segs: 0 },
        { id: "ex-cat-cow", set: 1, segs: 0 },
        { id: "ex-bird-dog", set: 0, segs: 2 },
        { id: "ex-bird-dog", set: 1, segs: 2 },
      ],
    );

    // Finish Cat-Cow Set 1 -> only Cat-Cow Set 1 checked off
    let state = startTimer(0, 0);
    const r0 = advanceSideSubStepOrStep(state, steps, 20_000);
    assert.equal(r0.advancedSubStep, false);
    assert.ok(r0.completedStep);
    let w = applyCompletedStepToWorkout(listWorkout, r0.completedStep, undefined);
    state = r0.state;
    assert.equal(w.blocks[0]?.sets[0]?.done, true);
    assert.equal(w.blocks[0]?.sets[1]?.done, false);
    assert.equal(w.blocks[0]?.subExercises?.[0]?.sets[0]?.done, false);
    assert.equal(firstIncompleteStepIndex(w), 1);

    // Finish Cat-Cow Set 2 via timer expiry -> advances to Bird Dog Set 1
    const t1 = tickSessionTimer(state, steps, 40_000);
    assert.equal(t1.expired.length, 1);
    w = applyCompletedStepToWorkout(w, t1.expired[0]!, undefined);
    state = t1.state;
    assert.equal(w.blocks[0]?.sets[1]?.done, true);
    assert.equal(w.blocks[0]?.subExercises?.[0]?.sets[0]?.done, false);
    assert.equal(state.cursor, 2);
    assert.equal(firstIncompleteStepIndex(w), 2);

    // Bird Dog Set 1 Side A -> Next advances to Side B WITHOUT checking off Set 1
    const bdSideA = advanceSideSubStepOrStep(state, steps, 45_000);
    assert.equal(bdSideA.advancedSubStep, true);
    assert.equal(bdSideA.completedStep, null);
    assert.equal(bdSideA.state.cursor, 2);
    assert.equal(w.blocks[0]?.subExercises?.[0]?.sets[0]?.done, false);

    // Bird Dog Set 1 Side B -> Next checks off ONLY Bird Dog Set 1 and advances to Set 2
    const bdSideB = advanceSideSubStepOrStep(bdSideA.state, steps, 60_000);
    assert.equal(bdSideB.advancedSubStep, false);
    assert.ok(bdSideB.completedStep);
    w = applyCompletedStepToWorkout(w, bdSideB.completedStep, undefined);
    assert.equal(w.blocks[0]?.subExercises?.[0]?.sets[0]?.done, true);
    assert.equal(w.blocks[0]?.subExercises?.[0]?.sets[1]?.done, false);
    assert.equal(bdSideB.state.cursor, 3);
    assert.equal(firstIncompleteStepIndex(w), 3);

    // Total duration stays consistent with single-source duration math (20+20+30+30 = 100s)
    assert.equal(computeWorkoutDurationSec(listWorkout), 100);
    assert.equal(steps.reduce((sum, s) => sum + s.baseSeconds, 0), 100);
  });
});
