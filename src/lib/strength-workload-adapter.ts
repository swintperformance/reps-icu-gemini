import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import { calcSessionFatigueIndex, calcSetMechanicalStress, calcSetMetabolicStress, inferExerciseMetadata, restDensityFactor, type DailyLoadInput, type SetLoadInput } from './strengthWorkload';
import { blockAllSets, blockItems, exerciseMax, normalizeExercise, type Athlete, type Exercise, type Scheduled, type Workout } from './training';

export type Workload = { S_mech: number; S_met: number; restDensityFactor: number; normalizedLoads: (number | null)[]; unknownLoads: number; estimatedWorkSets: number };

// Legacy E1/M1 labels are not numeric multipliers; use the supplied classifier
// unless the exercise library provides an explicit numeric value.
export function calculateWorkload(workout: Workout, athlete: Athlete, mode: 'planned' | 'completed', library: Exercise[] = []): Workload {
  let S_mech = 0, S_met = 0, density = 0, unknownLoads = 0, count = 0;
  const normalizedLoads: (number | null)[] = [];
  for (const block of workout.blocks) {
    const blockRoundInterval = block.roundInterval !== undefined && block.roundInterval !== null && block.roundInterval > 0 ? block.roundInterval : null;
    for (const item of blockItems(block)) {
      const inferred = inferExerciseMetadata(item.exercise);
      const saved = library.find(ex => normalizeExercise(ex.name) === normalizeExercise(item.exercise));
      const tier = (value: string | undefined, fallback: number) => value && Number.isFinite(Number(value)) && Number(value) > 0 ? Number(value) : fallback;
      const explicitMode = item.effort.match(/\b(ME|RE|DE)\b/i)?.[1]?.toUpperCase();
      const libraryMode = saved?.effort;
      const effortMode = explicitMode === 'ME' || explicitMode === 'RE' || explicitMode === 'DE' ? explicitMode : libraryMode === 'ME' || libraryMode === 'RE' || libraryMode === 'DE' ? libraryMode : inferred.defaultEffortMode;
      const max = exerciseMax(athlete.maxes, item.exercise);
      const rpe = Number(item.effort.match(/RPE\s*(\d+(?:\.\d+)?)/i)?.[1]);
      const rir = Number(item.effort.match(/(\d+(?:\.\d+)?)\s*RIR/i)?.[1]);
      for (const set of item.sets) {
        if (mode === 'completed' && !set.done) continue;
        // Logged/manual weight takes precedence; a written percentage is still
        // valid planned intensity when a saved max is unavailable.
        const normalized = set.weight !== null && max !== undefined && max > 0 ? Math.max(0, set.weight) / max : item.percent !== null ? Math.max(0, item.percent) / 100 : null;
        normalizedLoads.push(normalized);
        if (normalized === null && effortMode !== 'DE') unknownLoads++;
        const subtype = saved?.deSubType;
        const deSubType = subtype === 'DE_loaded' || subtype === 'DE_plyo' || subtype === 'DE_ballistic' ? subtype : inferred.deSubType;
        const prescribedRest = blockRoundInterval ?? set.interval;
        const effectiveRestSeconds = mode === 'completed'
          ? (set.actualRestSeconds ?? (prescribedRest + (set.pausedSeconds ?? 0) + (set.addedSeconds ?? 0)))
          : prescribedRest;
        const input: SetLoadInput = {
          exerciseName: item.exercise, effortMode,
          eTier: tier(saved?.eTier, inferred.eTier), mTier: tier(saved?.mTier, inferred.mTier),
          isUnilateral: saved?.unilateral ?? inferred.isUnilateral,
          reps: Math.max(0, set.reps), percent1RM: normalized,
          prescribedWeight: set.weight, externalLoad: set.weight ?? 0,
          athleteBodyweight: athlete.bodyweight,
          rirEnd: Number.isFinite(rir) ? rir : Number.isFinite(rpe) ? Math.max(0, 10 - rpe) : 3,
          restMinutes: Math.max(0, effectiveRestSeconds) / 60,
          ...(deSubType ? { deSubType } : {}),
          ...((saved?.plyo ?? inferred.defaultPlyoRating) ? { plyoRating: saved?.plyo || inferred.defaultPlyoRating || 0.5 } : {}),
        };
        S_mech += calcSetMechanicalStress(input);
        S_met += calcSetMetabolicStress(input);
        density += restDensityFactor(input.restMinutes);
        count++;
      }
    }
  }
  return { S_mech, S_met, restDensityFactor: count ? density / count : 1, normalizedLoads, unknownLoads, estimatedWorkSets: 0 };
}

export const dayIndex = (date: string) => differenceInCalendarDays(parseISO(date), parseISO('1970-01-01'));

export function completedTrainingDays(sessions: Scheduled[], athleteId: string): number[] {
  return sessions.filter(s => s.athleteId === athleteId && (s.completed || s.blocks.some(b => blockAllSets(b).some(set => set.done)))).map(s => dayIndex(s.date));
}

// Aggregate all same-day sessions before passing one input per day to the PMC.
// Past/today use logged sets only; future days use the plan exactly once.
export function buildDailyStressInputs(sessions: Scheduled[], athlete: Athlete, start: string, end: string, today: string, library: Exercise[] = []): DailyLoadInput[] {
  const own = sessions.filter(s => s.athleteId === athlete.id);
  const totals = new Map<string, { mech: number; met: number }>();
  for (const session of own) {
    if (session.date < start || session.date > end) continue;
    const load = calculateWorkload(session, athlete, session.date > today ? 'planned' : 'completed', library);
    const normalized = calcSessionFatigueIndex(load.S_mech, load.S_met);
    const total = totals.get(session.date) ?? { mech: 0, met: 0 };
    totals.set(session.date, { mech: total.mech + normalized.normMech, met: total.met + normalized.normMet });
  }
  const inputs: DailyLoadInput[] = [];
  for (let date = parseISO(start); date <= parseISO(end); date = addDays(date, 1)) {
    const key = format(date, 'yyyy-MM-dd');
    const total = totals.get(key);
    inputs.push({ date: key, dayIndex: dayIndex(key), normMech: total?.mech ?? 0, normMet: total?.met ?? 0, isProjected: key > today });
  }
  return inputs;
}