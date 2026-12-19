import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { estimateBlockSeconds, estimateWorkoutSeconds } from './session-timer';
import { swapExerciseInBlock } from './workoutBuilderParser';
import { STOCK_EXERCISES } from './exercise-library';
import type { Block, Workout } from './training';

function makeBlock(partial: Partial<Block> = {}): Block {
  return {
    id: 'blk-1',
    title: 'Primary Block',
    exercise: 'Back Squat',
    percent: 80,
    effort: 'ME',
    effortMode: 'ME',
    roundInterval: 180,
    sets: [
      { reps: 4, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 50 },
      { reps: 4, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 65 },
      { reps: 4, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 90 },
    ],
    ...partial,
  };
}

describe('estimateBlockSeconds and workout rollup', () => {
  it('computes rounds x interval for timed blocks and adds restAfterSeconds only when not last block', () => {
    const b1 = makeBlock({ id: 'b1', roundInterval: 40, restAfterSeconds: 30 });
    const b2 = makeBlock({
      id: 'b2',
      roundInterval: 240,
      sets: [
        { reps: 4, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 75 },
        { reps: 4, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 75 },
        { reps: 4, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 75 },
        { reps: 4, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 75 },
      ],
    });
    const restBlock: Block = {
      id: 'r1',
      kind: 'rest',
      restSeconds: 45,
      exercise: 'Rest',
      percent: null,
      effort: 'Rest',
      sets: [],
    };
    const workout: Workout = { id: 'w1', name: 'Day 1', category: 'Strength', blocks: [b1, restBlock, b2] };

    assert.equal(estimateBlockSeconds(b1, { isLastBlock: false }), 150);
    assert.equal(estimateBlockSeconds(b1, { isLastBlock: true }), 120);
    assert.equal(estimateBlockSeconds(restBlock, { isLastBlock: false }), 45);
    assert.equal(estimateBlockSeconds(b2, { isLastBlock: true }), 960);

    const summed =
      estimateBlockSeconds(b1, { isLastBlock: false }) +
      estimateBlockSeconds(restBlock, { isLastBlock: false }) +
      estimateBlockSeconds(b2, { isLastBlock: true });
    assert.equal(summed, estimateWorkoutSeconds(workout));
  });

  it('computes untimed default and timed workSeconds blocks accurately', () => {
    const timed = makeBlock({
      roundInterval: null,
      sets: [
        { reps: 1, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 20 },
        { reps: 1, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 20 },
        { reps: 1, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 20 },
      ],
    });
    assert.equal(estimateBlockSeconds(timed), 60);

    const untimed = makeBlock({
      roundInterval: null,
      sets: [
        { reps: 8, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
        { reps: 8, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
      ],
    });
    assert.equal(estimateBlockSeconds(untimed), 180);
  });
});

describe('swapExerciseInBlock', () => {
  it('swaps primary 1RM exercise to another 1RM exercise while preserving %1RM ramp and reps', () => {
    const block = makeBlock();
    const swapped = swapExerciseInBlock(block, 0, 'Front Squat', STOCK_EXERCISES);
    assert.equal(swapped.id, block.id);
    assert.equal(swapped.title, block.title);
    assert.equal(swapped.roundInterval, 180);
    assert.equal(swapped.exercise, 'Front Squat');
    assert.deepEqual(
      swapped.sets.map(s => ({ pct: s.percent, reps: s.reps })),
      [
        { pct: 50, reps: 4 },
        { pct: 65, reps: 4 },
        { pct: 90, reps: 4 },
      ],
    );
  });

  it('swaps subExercise in-place without changing slot position or other exercises', () => {
    const block = makeBlock({
      exercise: 'Wide Base Diagonal Chop R',
      percent: null,
      effort: 'RE',
      effortMode: 'RE',
      subExercises: [
        {
          id: 'sub-1',
          exercise: 'Wide Base Diagonal Chop L',
          percent: null,
          effort: 'RE',
          effortMode: 'RE',
          sets: [
            { reps: 10, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, externalUnit: 'lb' },
            { reps: 10, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, externalUnit: 'lb' },
            { reps: 10, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, externalUnit: 'lb' },
          ],
        },
        {
          id: 'sub-2',
          exercise: 'Hip Flexor Stretch',
          percent: null,
          effort: 'Time · RE',
          effortMode: 'RE',
          sets: [
            { reps: 1, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 20 },
            { reps: 1, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 20 },
            { reps: 1, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 20 },
          ],
        },
      ],
    });

    const swappedSub1 = swapExerciseInBlock(block, 1, 'Pallof Press', STOCK_EXERCISES);
    assert.equal(swappedSub1.exercise, 'Wide Base Diagonal Chop R');
    assert.equal(swappedSub1.subExercises?.[0]?.id, 'sub-1');
    assert.equal(swappedSub1.subExercises?.[0]?.exercise, 'Pallof Press');
    assert.equal(swappedSub1.subExercises?.[0]?.sets[0]?.reps, 10);
    assert.equal(swappedSub1.subExercises?.[1]?.exercise, 'Hip Flexor Stretch');
  });

  it('adapts set structure cleanly between time_only and weight-reps exercises', () => {
    const timedBlock = makeBlock({
      exercise: 'Hip Flexor Stretch',
      percent: null,
      effort: 'Time · RE',
      effortMode: 'RE',
      sets: [
        { reps: 1, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 25 },
        { reps: 1, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 25 },
      ],
    });

    const to1RM = swapExerciseInBlock(timedBlock, 0, 'Bulgarian Split Squat', STOCK_EXERCISES);
    assert.equal(to1RM.exercise, 'Bulgarian Split Squat');
    assert.equal(to1RM.sets.length, 2);
    assert.equal(to1RM.sets[0]?.workSeconds, 0);
    assert.equal(to1RM.sets[0]?.reps, 8);
    assert.equal(to1RM.sets[0]?.percent, 75);

    const toExternal = swapExerciseInBlock(timedBlock, 0, 'Incline Dumbbell Press', STOCK_EXERCISES);
    assert.equal(toExternal.exercise, 'Incline Dumbbell Press');
    assert.equal(toExternal.sets.length, 2);
    assert.equal(toExternal.sets[0]?.workSeconds, 0);
    assert.equal(toExternal.sets[0]?.reps, 8);
    assert.equal(toExternal.sets[0]?.externalUnit, 'lb');
    assert.equal(toExternal.percent, null);

    const backToTimed = swapExerciseInBlock(toExternal, 0, 'Front Plank', STOCK_EXERCISES);
    assert.equal(backToTimed.exercise, 'Front Plank');
    assert.equal(backToTimed.sets.length, 2);
    assert.equal(backToTimed.sets[0]?.workSeconds, 20);
    assert.equal(backToTimed.sets[0]?.reps, 1);
    assert.equal(backToTimed.percent, null);
  });
});
