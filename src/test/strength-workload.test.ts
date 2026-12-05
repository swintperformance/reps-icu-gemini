import { describe, expect, it } from 'vitest';
import { buildDualStressPmcSeries, classifyFormZone, calcSetMechanicalStress, calcSetMetabolicStress, evaluateMechanicalGraphVisibility, canViewMechanicalGraph, toggleAthleteMechanicalGraph, parseWorkoutLineToSets, FORM_ZONE_METADATA } from '@/lib/strengthWorkload';
import { buildDailyStressInputs, calculateWorkload, completedTrainingDays, dayIndex } from '@/lib/strength-workload-adapter';
import { sampleAthletes, samplePrograms, assignProgram } from '@/lib/training';
const athlete = sampleAthletes[0];
const program = samplePrograms[0];
if (!athlete || !program) throw new Error('Missing fixtures');
const a = athlete;
const first = assignProgram(program, a, '2026-11-28')[0];
if (!first) throw new Error('Missing session');
const session = first;
const input = { effortMode: 'ME' as const, eTier: 1.4, mTier: 1.35, reps: 5, percent1RM: 0.75, rirEnd: 3, restMinutes: 2 };

describe('Uploaded workload formulas', () => {
  it('uses cubic mechanical intensity and the ME rep effort table', () => { expect(calcSetMechanicalStress(input)).toBeCloseTo(1.4 * 0.75 ** 3 * 1.85); });
  it('uses metabolic tier, intensity, reps and rest density', () => { expect(calcSetMetabolicStress(input)).toBeCloseTo(1.35 * 5 * 0.875 * 1.4); });
  it('uses RE linear accumulation', () => { expect(calcSetMechanicalStress({ ...input, effortMode: 'RE' })).toBeCloseTo(1.4 * 0.75 ** 3 * 1.25); });
  it('uses loaded DE intensity', () => { expect(calcSetMechanicalStress({ ...input, effortMode: 'DE', deSubType: 'DE_loaded' })).toBeCloseTo(1.4 * Math.max(0.75 ** 3, 0.7 * 0.75 ** 1.5) * 1.35 * 3.25); });
  it('preserves RDL aliases and 2.5 lb rounding in the uploaded parser', () => {
    expect(parseWorkoutLineToSets('Barbell RDL | 3x5 @ 75%', { oneRmMap: { ' Romanian Deadlift ': 275 }, roundingIncrement: 2.5 })[0]?.prescribedWeight).toBe(207.5);
  });
});
describe('Dual-track fitness and Form', () => {
  const point = buildDualStressPmcSeries([{ date: '2026-11-28', dayIndex: 0, normMech: 1, normMet: 1, isProjected: false }])[0];
  it('uses the 42-day Metabolic fitness baseline', () => { expect(point?.metabolic.fitness).toBe(Number((1 - Math.exp(-1 / 42)).toFixed(3))); });
  it('uses the 88-day Mechanical fitness baseline', () => { expect(point?.mechanical.fitness).toBe(Number((1 - Math.exp(-1 / 88)).toFixed(3))); });
  it('computes Form as fitness minus fatigue before rounding', () => { expect(point?.mechanical.form).toBe(Number((1 - Math.exp(-1 / 88) - (1 - Math.exp(-1 / 7))).toFixed(3))); });
  it('marks completed data solid and future daily data projected including rest days', () => {
    const series = buildDualStressPmcSeries(buildDailyStressInputs([], a, '2026-11-28', '2026-11-30', '2026-11-28'));
    expect(series.map(p => p.isProjected)).toEqual([false, true, true]);
    expect(series.map(p => p.mechanical.isProjected)).toEqual([false, true, true]);
  });
  it('classifies Fresh / Recovery at +0.05', () => { expect(classifyFormZone(0.05)).toBe('fresh_recovery'); expect(FORM_ZONE_METADATA.fresh_recovery.label).toBe('Fresh / Recovery'); });
  it('classifies low-stress adaptation from -0.2 to below +0.05', () => { expect(classifyFormZone(-0.2)).toBe('low_stress_adaptive'); expect(classifyFormZone(0.049)).toBe('low_stress_adaptive'); });
  it('classifies high-stress adaptation from -0.5 to below -0.2', () => { expect(classifyFormZone(-0.5)).toBe('high_stress_adaptive'); expect(classifyFormZone(-0.201)).toBe('high_stress_adaptive'); });
  it('classifies high structural load below -0.5', () => { expect(classifyFormZone(-0.501)).toBe('high_structural_load'); });
  it('aggregates multiple same-day sessions', () => {
    const done = { ...session, blocks: session.blocks.map(b => ({ ...b, sets: b.sets.map(set => ({ ...set, done: true })) })) };
    const load = calculateWorkload(done, a, 'completed');
    const result = buildDailyStressInputs([done, { ...done, id: 'second' }], a, done.date, done.date, done.date);
    expect(result).toHaveLength(1); expect(result[0]?.normMech).toBeCloseTo(2 * load.S_mech / 20);
  });
  it('does not treat unlogged past plans as completed', () => { expect(buildDailyStressInputs([session], a, session.date, session.date, '2026-11-29')[0]?.normMet).toBe(0); });
  it('future plans count each set once even when a set is logged early', () => {
    const future = { ...session, date: '2026-11-29', blocks: session.blocks.map(b => ({ ...b, sets: b.sets.map(set => ({ ...set, done: true })) })) };
    expect(buildDailyStressInputs([future], a, future.date, future.date, '2026-11-28')[0]?.normMet).toBeCloseTo(calculateWorkload(future, a, 'planned').S_met / 180);
  });
});
describe('Mechanical athlete visibility', () => {
  const gate = (days: number[], override?: boolean) => evaluateMechanicalGraphVisibility({ completedSessionDayIndices: days, currentDayIndex: 100, ...(override !== undefined ? { coachAthleteToggleOverride: override } : {}) });
  it('always permits coach viewing even with no history and a hide override', () => { expect(canViewMechanicalGraph('coach', gate([], false))).toBe(true); });
  it('defaults to hidden for an athlete with no history', () => { expect(canViewMechanicalGraph('athlete', gate([]))).toBe(false); });
  it('requires strictly more than 1.5 days/week: nine days do not unlock', () => { const v = gate(Array.from({ length: 9 }, (_, i) => 100 - i)); expect(v.avgDaysPerWeek).toBe(1.5); expect(v.visibleToAthlete).toBe(false); });
  it('unlocks at ten unique training days across 42 days', () => { expect(gate(Array.from({ length: 10 }, (_, i) => 100 - i)).visibleToAthlete).toBe(true); });
  it('includes day 59 but excludes day 58 and future days for a day-100 gate', () => { expect(gate([58, 59, 100, 101]).activeDaysInWindow).toBe(2); });
  it('counts training days rather than number of sessions', () => { expect(gate(Array(10).fill(100)).activeDaysInWindow).toBe(1); });
  it('allows coach show override below the gate', () => { expect(canViewMechanicalGraph('athlete', gate([], true))).toBe(true); });
  it('allows coach hide override above the gate', () => { expect(gate(Array.from({ length: 10 }, (_, i) => 100 - i), false).visibleToAthlete).toBe(false); });
  it('toggles the effective athlete state without altering coach visibility', () => { expect(toggleAthleteMechanicalGraph(null, false)).toBe(true); expect(toggleAthleteMechanicalGraph(null, true)).toBe(false); expect(toggleAthleteMechanicalGraph(true, false)).toBe(false); });
  it('excludes other athletes and unlogged plans from consistency', () => {
    const done = { ...session, completed: true };
    expect(completedTrainingDays([session, done, { ...done, athleteId: 'other' }], a.id)).toEqual([dayIndex(session.date)]);
  });
});
