import { describe, expect, it } from 'vitest';
import { assignProgram, sampleAthletes, samplePrograms, sampleWorkouts, exerciseInputMode, type Workout } from '@/lib/training';
import {
  addIntervalSeconds,
  advanceSessionStep,
  applyCompletedStepToWorkout,
  discardWorkoutSession,
  endWorkoutSession,
  estimateWorkoutSeconds,
  formatProjectedDuration,
  resetWorkoutProgress,
  restoreSessionTimer,
  sessionSteps,
  startTimer,
  tickSessionTimer,
  timerElapsed,
  timerPausedSeconds,
  toggleTimerPause,
} from '@/lib/session-timer';
import { calculateWorkload } from '@/lib/strength-workload-adapter';
import { mesocycleProgressionCards } from '@/lib/workout-zoom';

describe('Mobile workout execution', () => {
  it('uses time inputs for mobility, and weight/reps for percentage-loaded strength', () => {
    expect(exerciseInputMode({ exercise: 'Hip Flexor Stretch', percent: null, effort: 'Mobility' })).toBe('time');
    expect(exerciseInputMode({ exercise: 'Sidelying Windmill', percent: null, effort: 'Time' })).toBe('time');
    expect(exerciseInputMode({ exercise: 'Single-Leg RDL', percent: 75, effort: 'RPE 7' })).toBe('weight-reps');
    expect(exerciseInputMode({ exercise: 'Box jump', percent: null, effort: 'Contacts' })).toBe('reps');
  });
  it('runs the mockup’s 30-second transition after four rounds, before opening the next block', () => {
    const workout = sampleWorkouts[0];
    if (!workout) throw new Error('Missing fixture');
    const steps = sessionSteps(workout);
    expect(steps).toHaveLength(9);
    expect(steps[4]?.intervalKind).toBe('rest');
    expect(steps[4]?.baseSeconds).toBe(30);
    expect(steps[5]?.blockIndex).toBe(1);
    const before = startTimer(0, 4);
    const waiting = tickSessionTimer(before, steps, 29000);
    expect(waiting.state.cursor).toBe(4);
    const expired = tickSessionTimer(before, steps, 30000);
    expect(expired.state.cursor).toBe(5);
    expect(timerElapsed(expired.state, 30000).total).toBe(30);
    const record = expired.expired[0];
    if (!record) throw new Error('Missing rest record');
    const updated = applyCompletedStepToWorkout(workout, record, undefined);
    expect(updated.blocks[1]?.sets.every(s => !s.done)).toBe(true);
  });
  it('does not create extra rest phases when no block transition is prescribed', () => {
    const upper = sampleWorkouts[1];
    if (!upper) throw new Error('Missing fixture');
    expect(sessionSteps(upper).filter(s => s.intervalKind === 'rest')).toHaveLength(0);
  });
  it('preserves recorded mobility time when advancing a round without changing its template', () => {
    const workout = sampleWorkouts[0];
    if (!workout) throw new Error('Missing fixture');
    const assigned: Workout = structuredClone(workout);
    const mobility = assigned.blocks[0]?.subExercises?.[1]?.sets[0];
    if (!mobility) throw new Error('Missing mobility set');
    mobility.workSeconds = 45;
    const transition = advanceSessionStep(startTimer(0), sessionSteps(assigned), 15000);
    const record = transition.completedStep;
    if (!record) throw new Error('Missing round record');
    const logged = applyCompletedStepToWorkout(assigned, record, undefined);
    expect(logged.blocks[0]?.subExercises?.[1]?.sets[0]?.workSeconds).toBe(45);
    expect(logged.blocks[0]?.subExercises?.[1]?.sets[0]?.done).toBe(true);
    expect(workout.blocks[0]?.subExercises?.[1]?.sets[0]?.workSeconds).toBe(30);
  });
  it('calculates and formats projected workout length across round intervals, transition rests, and untimed sets', () => {
    const lower = sampleWorkouts[0];
    const upper = sampleWorkouts[1];
    if (!lower || !upper) throw new Error('Missing fixtures');
    // Lower Body Strength: 4*105 + 30 + 4*105 = 870s -> Est. 14:30
    expect(estimateWorkoutSeconds(lower)).toBe(870);
    expect(formatProjectedDuration(estimateWorkoutSeconds(lower))).toBe('Est. 14:30');
    expect(formatProjectedDuration(2700)).toBe('Est. 45:00');
    // Upper Body Strength: 3*180 (block) + 3*90 (standalone interval) + 3*90 (untimed fallback) = 1080s
    expect(estimateWorkoutSeconds(upper)).toBe(1080);
  });
  it('builds mesocycle progression cards for matching day slots across the block with weekly weight, rep, and time changes', () => {
    const athlete = sampleAthletes[0];
    const program = samplePrograms[0];
    if (!athlete || !program) throw new Error('Missing fixtures');
    const assigned = assignProgram(program, athlete, '2026-11-23');
    const week1Day1 = assigned[0];
    if (!week1Day1) throw new Error('Missing week 1 session');
    const cards = mesocycleProgressionCards(week1Day1, assigned);
    expect(cards).toHaveLength(4);
    expect(cards.map(c => c.weekNumber)).toEqual([1, 2, 3, 4]);
    expect(cards[0]?.isSelected).toBe(true);
    expect(cards[1]?.isSelected).toBe(false);
    // Week 1 -> Week 2 -> Week 3 -> Week 4 progression on Back Squat (315 lb 1RM, 5 lb rounding)
    const squatWeights = cards.map(c => c.session?.blocks[0]?.sets[0]?.weight);
    const squatReps = cards.map(c => c.session?.blocks[0]?.sets[0]?.reps);
    const stretchTimes = cards.map(c => c.session?.blocks[0]?.subExercises?.[1]?.sets[0]?.workSeconds);
    expect(squatWeights).toEqual([235, 245, 250, 220]);
    expect(squatReps).toEqual([8, 7, 6, 6]);
    expect(stretchTimes).toEqual([30, 35, 40, 45]);
  });
  it('ends a partial workout via End confirmation while recording only completed sets and stopping the session timer', () => {
    const athlete = sampleAthletes[0];
    const program = samplePrograms[0];
    if (!athlete || !program) throw new Error('Missing fixtures');
    const session = assignProgram(program, athlete, '2026-11-23')[0];
    if (!session) throw new Error('Missing session');
    const steps = sessionSteps(session);
    // Complete only round 1 (step 0) at t=40s
    const step0Done = advanceSessionStep(startTimer(0), steps, 40000);
    const partial = applyCompletedStepToWorkout(session, step0Done.completedStep!, athlete);
    // Pause on step 1 at t=70s, then End at t=95s
    const paused = toggleTimerPause(step0Done.state, 70000);
    expect(timerElapsed(paused, 95000)).toEqual({ total: 95, phase: 30 });
    const ended = endWorkoutSession(partial, paused, 95000);
    expect(ended.workout.completed).toBe(true);
    expect(ended.workout.completedAt).toBeTruthy();
    expect(ended.workout.status).toBe('completed');
    expect(ended.workout.sessionSeconds).toBe(95);
    expect(ended.timer?.endedAt).toBe(95000);
    // Only round 1 is finished; rounds 2..4 of block 1 and all of block 2 remain incomplete
    expect(ended.workout.blocks[0]?.sets[0]?.done).toBe(true);
    expect(ended.workout.blocks[0]?.sets[1]?.done).toBe(false);
    expect(ended.workout.blocks[1]?.sets.every(s => !s.done)).toBe(true);
    const completedLoad = calculateWorkload(ended.workout, athlete, 'completed');
    const plannedLoad = calculateWorkload(ended.workout, athlete, 'planned');
    expect(completedLoad.S_mech).toBeGreaterThan(0);
    expect(completedLoad.S_mech).toBeLessThan(plannedLoad.S_mech);
  });
  it('discards as in_progress preserving completed sets, logged values, paused/extra interval time, and elapsed session progress, and supports resume or start over', () => {
    const athlete = sampleAthletes[0];
    const program = samplePrograms[0];
    if (!athlete || !program) throw new Error('Missing fixtures');
    const session = assignProgram(program, athlete, '2026-11-23')[0];
    if (!session) throw new Error('Missing session');
    const steps = sessionSteps(session);
    // Finish step 0 at t=50s, then on step 1 add +30s and pause from t=70s to t=90s
    const step0 = advanceSessionStep(startTimer(0), steps, 50000);
    const logged = applyCompletedStepToWorkout(session, step0.completedStep!, athlete);
    logged.blocks[0]!.sets[1]!.weight = 245;
    logged.blocks[0]!.sets[1]!.weightSource = 'manual';
    let state = addIntervalSeconds(step0.state, 30);
    state = toggleTimerPause(state, 70000);

    const discarded = discardWorkoutSession(logged, state, 90000);
    expect(discarded.completed).toBe(false);
    expect(discarded.completedAt).toBeNull();
    expect(discarded.status).toBe('in_progress');
    expect(discarded.sessionSeconds).toBe(90);
    expect(discarded.blocks[0]?.sets[0]?.done).toBe(true);
    expect(discarded.blocks[0]?.sets[1]?.weight).toBe(245);
    expect(discarded.savedTimer).toEqual({
      totalElapsedMs: 90000,
      phaseElapsedMs: 20000,
      phasePausedMs: 20000,
      addedSeconds: 30,
      sessionAddedSeconds: 30,
      cursor: 1,
    });

    // Resume later at t=5_000_000ms: total and interval phase resume from exact saved progress
    const resumed = restoreSessionTimer(discarded.savedTimer!, 5_000_000, false);
    expect(timerElapsed(resumed, 5_000_000)).toEqual({ total: 90, phase: 20 });
    expect(timerPausedSeconds(resumed, 5_000_000)).toBe(20);
    expect(resumed.addedSeconds).toBe(30);
    expect(resumed.sessionAddedSeconds).toBe(30);
    expect(resumed.cursor).toBe(1);

    // Start over resets completion and saved timer
    const restarted = resetWorkoutProgress(discarded);
    expect(restarted.completed).toBe(false);
    expect(restarted.completedAt).toBeNull();
    expect(restarted.status).toBe('not_started');
    expect(restarted.sessionSeconds).toBeUndefined();
    expect(restarted.savedTimer).toBeNull();
    expect(restarted.blocks[0]?.sets[0]?.done).toBe(false);
  });
});
