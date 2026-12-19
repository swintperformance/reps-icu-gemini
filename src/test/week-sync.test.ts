import { describe, expect, it } from 'vitest';
import {
  cloneWorkout,
  sampleWorkouts,
  syncDayAcrossWeeks,
  syncWeekSlotsAcrossWeeks,
} from '@/lib/training';

describe('week sync helpers', () => {
  it('syncDayAcrossWeeks mirrors a single day workout to all weeks with fresh IDs', () => {
    const sourceWorkout = cloneWorkout(sampleWorkouts[0]!);
    const initialDays = [{ day: 0, workout: sourceWorkout }];

    const synced = syncDayAcrossWeeks(initialDays, 0, 4);
    expect(synced).toHaveLength(4);
    expect(synced.map(d => d.day)).toEqual([0, 7, 14, 21]);

    const ids = new Set(synced.map(d => d.workout.id));
    expect(ids.size).toBe(4);
    expect(synced[3]!.workout.blocks[0]!.exercise).toBe(sourceWorkout.blocks[0]!.exercise);
    expect(synced[1]!.workout.blocks[0]!.id).not.toBe(sourceWorkout.blocks[0]!.id);
  });

  it('syncWeekSlotsAcrossWeeks mirrors populated day slots of selected week without wiping unpopulated slots', () => {
    const w1Day1 = cloneWorkout(sampleWorkouts[0]!);
    const w2Day3 = cloneWorkout(sampleWorkouts[1]!);
    const synced = syncWeekSlotsAcrossWeeks(
      [
        { day: 0, workout: w1Day1 },
        { day: 9, workout: w2Day3 },
      ],
      0,
      3,
    );

    // Day 1 (slot 0) mirrored to weeks 0, 1, 2 (days 0, 7, 14); Day 3 in week 1 (day 9) preserved
    expect(synced.map(d => d.day)).toEqual([0, 7, 9, 14]);
  });
});
