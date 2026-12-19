import { describe, expect, it } from "vitest";
import { calculateWorkload, buildDailyStressInputs } from "@/lib/strength-workload-adapter";
import { calcStaggeredFatigueOnDay } from "@/lib/strengthWorkload";
import {
  addIntervalSeconds,
  advanceSessionStep,
  applyCompletedStepToWorkout,
  nextTimerSegment,
  sessionSteps,
  startTimer,
  stepTargetSeconds,
  tickSessionTimer,
  tickTimer,
  timerElapsed,
  timerPausedSeconds,
  toggleTimerPause,
} from "@/lib/session-timer";
import { workoutZoomWeeks } from "@/lib/workout-zoom";
import {
  assignProgram,
  sampleAthletes,
  samplePrograms,
  sampleWorkouts,
  type Scheduled,
  type Workout,
} from "@/lib/training";

const athlete = sampleAthletes[0];
const program = samplePrograms[0];
if (!athlete || !program) throw new Error("Missing fixtures");
const athleteFixture = athlete;
const assignments = assignProgram(program, athlete, "2026-11-23");
const first = assignments[0];
if (!first) throw new Error("Missing session");
const session: Scheduled = first;

describe("Pass 2 workload", () => {
  it("uses v2 residual decays: tau_mech=6.0d, tau_neuro=3.5d, tau_met=1.2d", () => {
    expect(
      calcStaggeredFatigueOnDay([{ dayIndex: 0, normMech: 1, normNeuro: 0, normMet: 0 }], 6.0)
        .rMech,
    ).toBeCloseTo(1 / Math.E);
    expect(
      calcStaggeredFatigueOnDay([{ dayIndex: 0, normMech: 0, normNeuro: 1, normMet: 0 }], 3.5)
        .rNeuro,
    ).toBeCloseTo(1 / Math.E);
    expect(
      calcStaggeredFatigueOnDay([{ dayIndex: 0, normMech: 0, normNeuro: 0, normMet: 1 }], 1.2).rMet,
    ).toBeCloseTo(1 / Math.E);
  });
  it("separates planned sets from logged sets using normalized aliased loads and v2 S_neuro/S_mech", () => {
    const workout = {
      ...session,
      blocks: [
        {
          id: "rdl",
          exercise: "Barbell RDL",
          percent: 50,
          effort: "RPE 7",
          sets: [
            { reps: 10, weight: 100, done: true, interval: 60, workSeconds: 60 },
            { reps: 10, weight: 100, done: false, interval: 60, workSeconds: 60 },
          ],
        },
      ],
    };
    const a = { ...athleteFixture, maxes: { "Romanian deadlift": 200 } };
    // ME at 10 reps / RIR 3: 2 × 1.4 × 0.5³ × (1.85 + 5 × 0.25) = 1.085 for S_neuro.
    expect(calculateWorkload(workout, a, "planned").S_neuro).toBeCloseTo(1.085);
    expect(calculateWorkload(workout, a, "completed").S_neuro).toBeCloseTo(0.5425);
    // S_mech: 1.4 * 10 * ((100 + 0.85 * 185) / 200)^1.25 per set
    const expectedSingleMech = 1.4 * 10 * ((100 + 0.85 * 185) / 200) ** 1.25;
    expect(calculateWorkload(workout, a, "completed").S_mech).toBeCloseTo(expectedSingleMech);
    expect(calculateWorkload(workout, a, "planned").S_mech).toBeCloseTo(2 * expectedSingleMech);
    expect(calculateWorkload(workout, a, "completed").S_met).toBeCloseTo(16.875);
    expect(calculateWorkload(workout, a, "completed").restDensityFactor).toBeCloseTo(5 / 3);
    expect(calculateWorkload(workout, a, "completed").normalizedLoads).toEqual([0.5]);
  });
  it("never double counts completed sets in future projections", () => {
    const w = structuredClone(session);
    w.completed = true;
    w.blocks.forEach((b) =>
      b.sets.forEach((set) => {
        set.done = true;
      }),
    );
    const points = buildDailyStressInputs([w], athleteFixture, w.date, "2026-11-24", w.date);
    const actual = calculateWorkload(w, athleteFixture, "completed");
    expect(points[0]?.isProjected).toBe(false);
    expect(points[0]?.normMech).toBeCloseTo(actual.S_mech / 100);
    expect(points[0]?.normNeuro).toBeCloseTo(actual.S_neuro / 20);
    expect(points[1]?.isProjected).toBe(true);
    expect(points[1]?.normMech).toBe(0);
  });
  it("excludes other athletes from daily loads", () => {
    expect(
      buildDailyStressInputs(
        [{ ...session, athleteId: "other" }],
        athleteFixture,
        session.date,
        session.date,
        session.date,
      )[0]?.normMech,
    ).toBe(0);
  });
});
describe("Continuous session clock", () => {
  it("keeps total running while work/rest is paused", () => {
    const paused = toggleTimerPause(startTimer(0), 10000);
    expect(timerElapsed(paused, 30000)).toEqual({ total: 30, phase: 10 });
    const resumed = toggleTimerPause(paused, 30000);
    expect(timerElapsed(resumed, 40000)).toEqual({ total: 40, phase: 20 });
  });
  it("advances timed work/rest without drift after background delays", () => {
    const segments = [
      { label: "Set 1", phase: "Work" as const, seconds: 10 },
      { label: "Set 1", phase: "Rest" as const, seconds: 20 },
      { label: "Set 2", phase: "Work" as const, seconds: 10 },
    ];
    const state = tickTimer(startTimer(0), segments, 35000);
    expect(state.cursor).toBe(2);
    expect(timerElapsed(state, 35000)).toEqual({ total: 35, phase: 5 });
  });
  it("keeps total running across manually advanced open-work intervals", () => {
    const segments = [{ label: "Open", phase: "Work" as const, seconds: 0 }];
    const state = startTimer(0);
    expect(tickTimer(state, segments, 30000).cursor).toBe(0);
    expect(timerElapsed(nextTimerSegment(state, 30000), 45000).total).toBe(45);
  });
});
describe("Sequential round intervals, circuits, and actual rest density", () => {
  const circuitWorkout: Workout = {
    id: "circuit-test",
    name: "Upper Circuit",
    category: "Strength",
    blocks: [
      {
        id: "b1",
        exercise: "Bench press",
        percent: 75,
        effort: "RPE 7",
        roundInterval: 180,
        sets: [
          { reps: 5, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
          { reps: 5, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
        ],
        subExercises: [
          {
            id: "b1-s1",
            exercise: "3-Pt Row",
            percent: null,
            effort: "RPE 7",
            sets: [
              {
                reps: 10,
                weight: null,
                weightSource: null,
                done: false,
                interval: 0,
                workSeconds: 0,
              },
              {
                reps: 10,
                weight: null,
                weightSource: null,
                done: false,
                interval: 0,
                workSeconds: 0,
              },
            ],
          },
          {
            id: "b1-s2",
            exercise: "Lat Stretch",
            percent: null,
            effort: "Mobility",
            sets: [
              {
                reps: 1,
                weight: null,
                weightSource: null,
                done: false,
                interval: 0,
                workSeconds: 30,
              },
              {
                reps: 1,
                weight: null,
                weightSource: null,
                done: false,
                interval: 0,
                workSeconds: 30,
              },
            ],
          },
        ],
      },
      {
        id: "b2",
        exercise: "Pull-up",
        percent: null,
        effort: "RPE 7",
        sets: [
          { reps: 8, weight: null, weightSource: null, done: false, interval: 90, workSeconds: 0 },
        ],
      },
      {
        id: "b3",
        exercise: "Overhead press",
        percent: 70,
        effort: "RPE 7",
        sets: [
          { reps: 5, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
        ],
      },
    ],
  };

  it("classifies block round intervals (with no sub-timers), standalone intervals, and no-interval steps", () => {
    const steps = sessionSteps(circuitWorkout);
    expect(steps).toHaveLength(4);
    expect(steps[0]?.intervalKind).toBe("block");
    expect(steps[0]?.baseSeconds).toBe(180);
    expect(steps[1]?.intervalKind).toBe("block");
    expect(steps[2]?.intervalKind).toBe("exercise");
    expect(steps[2]?.baseSeconds).toBe(90);
    expect(steps[3]?.intervalKind).toBe("none");
    expect(steps[3]?.baseSeconds).toBe(0);
  });

  it("auto-checks remaining circuit items with prescribed reps and calculated 1RM weight on round expiry", () => {
    const steps = sessionSteps(circuitWorkout);
    const started = startTimer(0);
    const { state: afterExpiry, expired } = tickSessionTimer(started, steps, 180000);
    expect(afterExpiry.cursor).toBe(1);
    expect(expired).toHaveLength(1);
    expect(expired[0]?.actualRestSeconds).toBe(180);

    const updated = applyCompletedStepToWorkout(circuitWorkout, expired[0]!, athleteFixture);
    // Bench press 75% of 225 lb rounded to 5 lb = 170 lb
    expect(updated.blocks[0]?.sets[0]?.done).toBe(true);
    expect(updated.blocks[0]?.sets[0]?.reps).toBe(5);
    expect(updated.blocks[0]?.sets[0]?.weight).toBe(170);
    expect(updated.blocks[0]?.sets[0]?.weightSource).toBe("1rm");
    // Sub-exercises without 1RM auto-check with prescribed reps and blank weight
    expect(updated.blocks[0]?.subExercises?.[0]?.sets[0]?.done).toBe(true);
    expect(updated.blocks[0]?.subExercises?.[0]?.sets[0]?.reps).toBe(10);
    expect(updated.blocks[0]?.subExercises?.[0]?.sets[0]?.weight).toBeNull();
    expect(updated.blocks[0]?.subExercises?.[1]?.sets[0]?.done).toBe(true);
    // Round 2 remains untouched/incomplete
    expect(updated.blocks[0]?.sets[1]?.done).toBe(false);
  });

  it("tracks +30s extensions and interval pauses while keeping continuous clock running, lowering metabolic density", () => {
    const steps = sessionSteps(circuitWorkout);
    let state = startTimer(0);
    // Pause for 30s at t=10s -> resume at t=40s
    state = toggleTimerPause(state, 10000);
    expect(timerElapsed(state, 40000).total).toBe(40);
    expect(timerPausedSeconds(state, 40000)).toBe(30);
    state = toggleTimerPause(state, 40000);
    // Add +30s extension -> target becomes 210s
    state = addIntervalSeconds(state, 30);
    expect(stepTargetSeconds(steps[0], state)).toBe(210);

    // Advance step at t=100s -> total clock is 100s, actualRest = 180 + 30 (paused) + 30 (added) = 240s
    const { state: nextState, completedStep } = advanceSessionStep(state, steps, 100000);
    expect(nextState.cursor).toBe(1);
    expect(timerElapsed(nextState, 120000).total).toBe(120);
    expect(completedStep?.pausedSeconds).toBe(30);
    expect(completedStep?.addedSeconds).toBe(30);
    expect(completedStep?.actualRestSeconds).toBe(240);

    const baselineWorkout = applyCompletedStepToWorkout(
      circuitWorkout,
      {
        step: steps[0]!,
        baseSeconds: 180,
        pausedSeconds: 0,
        addedSeconds: 0,
        actualRestSeconds: 180,
      },
      athleteFixture,
    );
    const extendedWorkout = applyCompletedStepToWorkout(
      circuitWorkout,
      completedStep!,
      athleteFixture,
    );
    const baselineLoad = calculateWorkload(baselineWorkout, athleteFixture, "completed");
    const extendedLoad = calculateWorkload(extendedWorkout, athleteFixture, "completed");
    // v2 default S_met uses prescribed rest (while tracking actual rest in restDensityFactor);
    // passing useActualRestForMetabolic: true uses actualRestSeconds for S_met.
    const extendedActualRestLoad = calculateWorkload(
      extendedWorkout,
      athleteFixture,
      "completed",
      undefined,
      {
        useActualRestForMetabolic: true,
      },
    );
    expect(extendedLoad.restDensityFactor).toBeLessThan(baselineLoad.restDensityFactor);
    expect(extendedLoad.S_met).toBeCloseTo(baselineLoad.S_met);
    expect(extendedActualRestLoad.S_met).toBeLessThan(baselineLoad.S_met);
    // Sample Upper Body Strength includes circuit + standalone interval + no-interval blocks
    expect(sampleWorkouts[1]?.blocks[0]?.roundInterval).toBe(180);
  });
});
describe("Linked workout zoom", () => {
  it("includes previous/current/following microcycle weeks when written", () => {
    const focus = assignments.find((s) => s.dayOffset === 14);
    if (!focus) throw new Error("Missing week");
    expect(workoutZoomWeeks(focus, assignments, "microcycle").weeks.map((w) => w.start)).toEqual([
      "2026-11-30",
      "2026-12-07",
      "2026-12-14",
    ]);
  });
  it("includes the prior block final week on the first week of a mesocycle", () => {
    const focus = assignments.find((s) => s.dayOffset === 28);
    if (!focus) throw new Error("Missing week");
    const window = workoutZoomWeeks(focus, assignments, "mesocycle");
    expect(window.weeks[0]?.start).toBe("2026-12-14");
    expect(window.weeks[0]?.context).toBe(true);
    expect(window.length).toBe(4);
  });
  it("includes the next block first week on the final week of a mesocycle", () => {
    const focus = assignments.find((s) => s.dayOffset === 21);
    if (!focus) throw new Error("Missing week");
    expect(workoutZoomWeeks(focus, assignments, "mesocycle").weeks.at(-1)?.start).toBe(
      "2026-12-21",
    );
  });
  it("reports first-ever and unwritten-future boundaries", () => {
    expect(workoutZoomWeeks(session, assignments, "microcycle").hasPrevious).toBe(false);
    const last = assignments.at(-1);
    if (!last) throw new Error("Missing last");
    expect(workoutZoomWeeks(last, assignments, "mesocycle").hasNext).toBe(false);
  });
  it("supports every 3–6 week comparison length", () => {
    for (const length of [3, 4, 5, 6] as const) {
      expect(
        workoutZoomWeeks(
          { ...session, blockLength: length },
          assignments,
          "mesocycle",
        ).weeks.filter((w) => !w.context),
      ).toHaveLength(length);
    }
  });
  it("includes neighboring assignments without relying on template edits", () => {
    const previous = {
      ...session,
      id: "previous",
      date: "2026-11-16",
      programStartDate: "2026-11-16",
      programWeeks: 1,
    };
    expect(workoutZoomWeeks(session, [...assignments, previous], "mesocycle").weeks[0]?.start).toBe(
      "2026-11-16",
    );
  });
});
