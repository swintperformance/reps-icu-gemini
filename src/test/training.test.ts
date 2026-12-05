import { describe, expect, it } from 'vitest';
import {
  BLOCK_LENGTH_OPTIONS,
  DEFAULT_BLOCK_LENGTH,
  MESOCYCLE_BOUNDARY_NEXT,
  MESOCYCLE_BOUNDARY_PREV,
  age,
  assignProgram,
  compareProgramMesocycleDays,
  compareScheduledMesocycleDays,
  getMesocycleWindow,
  stepMesocycleBlock,
  syncAthleteScheduledWeights,
  workingWeight,
  exerciseMax,
  setExerciseMax,
  cloneWorkout,
  newBlock,
  samplePrograms,
  sampleAthletes,
  sampleWorkouts,
  type BlockLength,
} from '@/lib/training';
describe('Training rules', () => {
  it('defaults to rounding percentage loads to 5 lb', () => { expect(workingWeight(75, 315)).toBe(235); });
  it('rounds percentage loads to the selected 2.5 lb increment', () => { expect(workingWeight(75, 315, 2.5)).toBe(237.5); });
  it('looks up maxes without case or whitespace differences', () => { expect(exerciseMax({'  Romanian   DEADLIFT  ':200}, 'romanian deadlift')).toBe(200); });
  it('matches the RDL alias in both directions', () => {
    expect(exerciseMax({'Romanian Deadlift':200}, 'RDL')).toBe(200);
    expect(exerciseMax({rdl:200}, 'Romanian deadlift')).toBe(200);
    expect(exerciseMax({'Barbell RDL':275}, 'Romanian deadlift')).toBe(275);
    expect(exerciseMax({'Romanian deadlift':275}, 'barbell rdl')).toBe(275);
  });
  it('matches Split Squat to Bulgarian Split Squat in both directions', () => {
    expect(exerciseMax({'Split Squat':100}, 'Bulgarian split squat')).toBe(100);
    expect(exerciseMax({'Bulgarian Split Squat':100}, ' split squat ')).toBe(100);
  });
  it('edits and clears an aliased max without leaving stale duplicates', () => {
    const maxes = setExerciseMax({RDL:200}, 'Romanian deadlift', 250);
    expect(maxes).toEqual({'Romanian deadlift':250});
    expect(setExerciseMax(maxes, 'RDL', undefined)).toEqual({});
  });
  it('uses aliased exercise maxes and the athlete increment during assignment', () => {
    const athlete = sampleAthletes[0]; if (!athlete) throw new Error('Missing fixture');
    const block = newBlock('RDL'); block.percent=75;
    const program = {id:'test',name:'Alias program',weeks:1,blockLength:4 as const,category:'Strength',days:[{day:0,workout:{id:'w',name:'RDL workout',category:'Strength',blocks:[block]}}]};
    const assigned = assignProgram(program, {...athlete,roundingIncrement:2.5,maxes:{'Romanian Deadlift':315}}, '2026-11-25');
    expect(assigned[0]?.blocks[0]?.sets[0]?.weight).toBe(237.5);
    expect(assigned[0]?.blocks[0]?.sets[0]?.weightSource).toBe('1rm');
    expect(assignProgram(program,{...athlete,maxes:{}},'2026-11-25')[0]?.blocks[0]?.sets[0]?.weight).toBeNull();
  });
  it('auto-populates working weights for ALL exercises using % of 1RM (not just index 0) and tracks 1RM vs manual source', () => {
    const athlete = sampleAthletes[0]; if (!athlete) throw new Error('Missing fixture');
    const squat = newBlock('Back squat'); squat.percent = 75;
    const rdl = newBlock('Romanian deadlift'); rdl.percent = 70;
    const bss = newBlock('Bulgarian split squat'); bss.percent = 65;
    const pullup = newBlock('Pull-up'); pullup.percent = null;
    const program = {
      id: 'multi',
      name: 'Multi-block',
      weeks: 4,
      blockLength: 4 as const,
      category: 'Strength',
      days: [{ day: 0, workout: { id: 'w-multi', name: 'Lower', category: 'Strength', blocks: [squat, rdl, bss, pullup] } }],
    };
    const assigned = assignProgram(program, { ...athlete, roundingIncrement: 5, maxes: { 'Back squat': 315, 'Barbell RDL': 275 } }, '2026-11-25');
    const blocks = assigned[0]?.blocks;
    expect(blocks?.[0]?.sets[0]?.weight).toBe(235);
    expect(blocks?.[0]?.sets[0]?.weightSource).toBe('1rm');
    expect(blocks?.[1]?.sets[0]?.weight).toBe(195);
    expect(blocks?.[1]?.sets[0]?.weightSource).toBe('1rm');
    expect(blocks?.[2]?.sets[0]?.weight).toBeNull();
    expect(blocks?.[2]?.sets[0]?.weightSource).toBeNull();
    expect(blocks?.[3]?.sets[0]?.weight).toBeNull();
    expect(blocks?.[3]?.sets[0]?.weightSource).toBeNull();

    // Updating athlete maxes populates previously blank % sets without overwriting manual overrides
    const rdlSet0 = blocks?.[1]?.sets[0];
    if (!rdlSet0) throw new Error('Missing RDL set');
    rdlSet0.weight = 205;
    rdlSet0.weightSource = 'manual';
    const synced = syncAthleteScheduledWeights(assigned, { ...athlete, roundingIncrement: 2.5, maxes: { 'Back squat': 315, 'Barbell RDL': 275, 'Split Squat': 135 } });
    expect(synced[0]?.blocks[0]?.sets[0]?.weight).toBe(237.5);
    expect(synced[0]?.blocks[0]?.sets[0]?.weightSource).toBe('1rm');
    expect(synced[0]?.blocks[1]?.sets[0]?.weight).toBe(205);
    expect(synced[0]?.blocks[1]?.sets[0]?.weightSource).toBe('manual');
    expect(synced[0]?.blocks[1]?.sets[1]?.weight).toBe(192.5);
    expect(synced[0]?.blocks[1]?.sets[1]?.weightSource).toBe('1rm');
    expect(synced[0]?.blocks[2]?.sets[0]?.weight).toBe(87.5);
    expect(synced[0]?.blocks[2]?.sets[0]?.weightSource).toBe('1rm');
  });
  it('supports selectable 3, 4, 5, or 6 week block lengths (default 4) and preserves mesocycle boundary messages', () => {
    expect(DEFAULT_BLOCK_LENGTH).toBe(4);
    expect(BLOCK_LENGTH_OPTIONS).toEqual([3, 4, 5, 6]);
    const workout = sampleWorkouts[0]; const athlete = sampleAthletes[0];
    if (!workout || !athlete) throw new Error('Missing fixture');
    for (const len of [3, 4, 5, 6] as BlockLength[]) {
      const program = {
        id: `p-${len}`,
        name: `${len}-week block`,
        weeks: len,
        blockLength: len,
        category: 'Strength',
        days: Array.from({ length: len }, (_, week) => ({ day: week * 7, workout: cloneWorkout(workout) })),
      };
      const comparison = compareProgramMesocycleDays(program, 0);
      expect(comparison.window.weekIndices).toHaveLength(len);
      expect(comparison.rows[0]?.cells).toHaveLength(len);
      expect(stepMesocycleBlock(program.weeks, program.blockLength, 0, 'prev').boundaryMessage).toBe(MESOCYCLE_BOUNDARY_PREV);
      expect(stepMesocycleBlock(program.weeks, program.blockLength, 0, 'next').boundaryMessage).toBe(MESOCYCLE_BOUNDARY_NEXT);

      const scheduled = assignProgram(program, athlete, '2026-11-23');
      expect(scheduled[0]?.blockLength).toBe(len);
      const calComparison = compareScheduledMesocycleDays(scheduled, len, 0);
      expect(calComparison.window.weekIndices).toHaveLength(len);
      expect(calComparison.rows[0]?.cells.every(c => c.sessions.length === 1)).toBe(true);
    }

    // Multi-block stepping (e.g. 8 weeks with 4-week blocks)
    const block1 = getMesocycleWindow(8, 4, 0);
    expect(block1.hasPrevious).toBe(false);
    expect(block1.hasNext).toBe(true);
    expect(block1.previousBoundaryMessage).toBe('No previous weeks to view');
    const nextStep = stepMesocycleBlock(8, 4, 0, 'next');
    expect(nextStep.blockIndex).toBe(1);
    expect(nextStep.boundaryMessage).toBeNull();
    const pastEnd = stepMesocycleBlock(8, 4, 1, 'next');
    expect(pastEnd.blockIndex).toBe(1);
    expect(pastEnd.boundaryMessage).toBe('Future weeks have not yet been created');
  });
  it('copies work and rest intervals without linking to library or other assignments', () => {
    const workout = sampleWorkouts[0]; const athlete = sampleAthletes[0];
    if (!workout || !athlete) throw new Error('Missing fixture');
    const dayWorkout = cloneWorkout(workout); const set = dayWorkout.blocks[0]?.sets[0];
    if (!set) throw new Error('Missing set');
    set.workSeconds=45;set.interval=90;set.reps=8;
    const program={id:'test',name:'Intervals',weeks:1,blockLength:4 as const,category:'Strength',days:[{day:0,workout:dayWorkout}]};
    const first=assignProgram(program,athlete,'2026-11-25');const second=assignProgram(program,athlete,'2026-11-25');
    const assignedSet=first[0]?.blocks[0]?.sets[0];if (!assignedSet) throw new Error('Missing assignment');
    expect(assignedSet.workSeconds).toBe(45);expect(assignedSet.interval).toBe(90);
    assignedSet.workSeconds=5;assignedSet.interval=10;
    expect(second[0]?.blocks[0]?.sets[0]?.workSeconds).toBe(45);
    expect(set.interval).toBe(90);expect(workout.blocks[0]?.sets[0]?.workSeconds).toBe(0);
  });
  it('leaves percentage weights blank when no exercise max exists', () => { expect(workingWeight(75, undefined)).toBeNull(); });
  it('calculates percentage of an athlete exercise max', () => { expect(workingWeight(75, 200)).toBe(150); });
  it('calendar weight and set changes never mutate program templates', () => {
    const program = samplePrograms[0]; const athlete = sampleAthletes[0];
    if (!program || !athlete) throw new Error('Missing fixture');
    const before = structuredClone(program);
    const assigned = assignProgram(program, athlete, '2026-11-24');
    const set = assigned[0]?.blocks[0]?.sets[0];
    if (!set) throw new Error('Missing assigned set');
    set.weight = 99; set.done = true; set.reps = 12;
    expect(program).toEqual(before); expect(assigned[0]?.blocks[0]?.sets[0]?.weight).toBe(99);
  });
  it('assigns every week starting at the chosen calendar date', () => {
    const program = samplePrograms[0]; const athlete = sampleAthletes[0];
    if (!program || !athlete) throw new Error('Missing fixture');
    const assigned = assignProgram(program, athlete, '2026-11-24');
    expect(assigned).toHaveLength(24); expect(assigned[0]?.date).toBe('2026-11-24'); expect(assigned.at(-1)?.date).toBe('2027-01-16');
  });
  it('displays the current age, changing on the birthday', () => { expect(age('2000-11-25', new Date(2026,10,24))).toBe(25); expect(age('2000-11-25', new Date(2026,10,25))).toBe(26); });
  it('coaches can assign themselves workouts using the athlete path', () => {
    const program = samplePrograms[0]; const coach = sampleAthletes.find(a=>a.sport==='Self-coached');
    if (!program || !coach) throw new Error('Missing fixture');
    expect(assignProgram(program, coach, '2026-11-24')[0]?.athleteId).toBe(coach.id);
  });
});