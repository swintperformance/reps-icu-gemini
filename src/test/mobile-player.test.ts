import { describe, expect, it } from 'vitest';
import { assignProgram, sampleAthletes, samplePrograms, sampleWorkouts, exerciseInputMode, type Workout } from '@/lib/training';
import {
  advanceSessionStep,
  applyCompletedStepToWorkout,
  estimateWorkoutSeconds,
  formatProjectedDuration,
  sessionSteps,
  startTimer,
  tickSessionTimer,
  timerElapsed,
} from '@/lib/session-timer';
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
});
