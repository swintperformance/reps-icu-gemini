import { addDays, differenceInCalendarDays, format, parseISO } from "date-fns";
import {
  baseIntensityForEffort,
  calcSessionFatigueIndex,
  calcSetMechanicalStress,
  calcSetMetabolicStress,
  calcSetNeuromuscularStress,
  defaultRirForEffort,
  estimateSession1RMFromSetRir,
  estimateSetRirWithDrift,
  inferExerciseMetadata,
  restDensityFactor,
  type DailyLoadInput,
  type SetLoadInput,
} from "./strengthWorkload";
import {
  blockAllSets,
  blockInBlockRestSeconds,
  blockWorkItems,
  effortLabelToMode,
  exerciseMax,
  findExerciseInLibrary,
  inferImplementCountFromName,
  isListBlock,
  isRestBlock,
  isSetRirManual,
  resolveExerciseFStruct,
  resolveSideMode,
  resolveSideWorkSeconds,
  type Athlete,
  type Exercise,
  type Scheduled,
  type Workout,
} from "./training";

export type Workload = {
  S_mech: number;
  S_neuro: number;
  S_met: number;
  restDensityFactor: number;
  normalizedLoads: (number | null)[];
  unknownLoads: number;
  estimatedWorkSets: number;
};

export interface CalculateWorkloadOptions {
  useActualRestForMetabolic?: boolean;
}

function toAthleteUnit(
  weight: number,
  sourceUnit: "lb" | "kg" | undefined,
  athleteUnit: "lb" | "kg",
): number {
  if (!sourceUnit || sourceUnit === athleteUnit) return weight;
  return sourceUnit === "kg" ? weight * 2.20462 : weight / 2.20462;
}

function hasExplicitSingleSideSuffix(name: string): boolean {
  const trimmed = name.trim();
  return /\s+(?:R|L|Right|Left)$/i.test(trimmed) || /\((?:R|L|Right|Left)\)$/i.test(trimmed);
}

// Use explicit numeric exercise metadata from the saved library when available,
// falling back to the classifier when an exercise is not yet in the library.
export function calculateWorkload(
  workout: Workout,
  athlete: Athlete,
  mode: "planned" | "completed",
  library: Exercise[] = [],
  options: CalculateWorkloadOptions = {},
): Workload {
  let S_mech = 0;
  let S_neuro = 0;
  let S_met = 0;
  let density = 0;
  let unknownLoads = 0;
  let count = 0;
  const normalizedLoads: (number | null)[] = [];

  for (const block of workout.blocks) {
    if (isRestBlock(block)) continue;
    const isCircuitBlock = !isListBlock(block);
    const blockRoundInterval =
      isCircuitBlock &&
      block.roundInterval !== undefined &&
      block.roundInterval !== null &&
      block.roundInterval > 0
        ? block.roundInterval
        : null;
    const inBlockRest = blockInBlockRestSeconds(block);

    for (const item of blockWorkItems(block)) {
      const inferred = inferExerciseMetadata(item.exercise);
      const saved = findExerciseInLibrary(library, item.exercise);
      const tier = (value: number | string | undefined, fallback: number) =>
        typeof value === "number" && Number.isFinite(value) && value >= 0
          ? value
          : typeof value === "string" && Number.isFinite(Number(value)) && Number(value) >= 0
            ? Number(value)
            : fallback;

      const explicitMode = item.effort.match(/\b(ME|RE|DE|MP)\b/i)?.[1]?.toUpperCase();
      const savedEffort = saved ? effortLabelToMode(saved.defaultEffort) : null;
      const effortMode =
        item.effortMode ??
        (explicitMode === "ME" ||
        explicitMode === "RE" ||
        explicitMode === "DE" ||
        explicitMode === "MP"
          ? explicitMode
          : savedEffort
            ? savedEffort.effortMode
            : inferred.defaultEffortMode);

      const max = exerciseMax(athlete.maxes, item.exercise);
      const hasSaved1RM = max !== undefined && Number.isFinite(max) && max > 0;
      const rpe = Number(item.effort.match(/RPE\s*(\d+(?:\.\d+)?)/i)?.[1]);
      const effortRir = Number(item.effort.match(/(\d+(?:\.\d+)?)\s*RIR/i)?.[1]);

      const resolvedETier = item.eTier ?? tier(saved?.eTier, inferred.eTier);
      const resolvedFStruct =
        item.fStruct ??
        (saved
          ? resolveExerciseFStruct({ eTier: resolvedETier, fStruct: saved.fStruct })
          : resolvedETier);
      const resolvedImplementCount: 1 | 2 =
        item.implementCount ??
        saved?.implementCount ??
        inferred.implementCount ??
        inferImplementCountFromName(item.exercise);
      const resolvedRepMultiplier =
        saved?.repMultiplier !== undefined &&
        Number.isFinite(saved.repMultiplier) &&
        saved.repMultiplier > 0
          ? saved.repMultiplier
          : (inferred.repMultiplier ?? 1);
      const resolvedBaseIntensity =
        saved?.baseIntensity !== undefined &&
        saved.baseIntensity !== null &&
        Number.isFinite(saved.baseIntensity) &&
        saved.baseIntensity > 0
          ? saved.baseIntensity
          : baseIntensityForEffort(effortMode);
      const resolvedBodyweightFactor = saved?.bodyweightFactor ?? inferred.bodyweightFactor;
      const isUnilateral = item.isUnilateral ?? saved?.isUnilateral ?? inferred.isUnilateral;
      const unilateralEa = isUnilateral && !hasExplicitSingleSideSuffix(item.exercise);

      const isPrep =
        effortMode === "MP" ||
        Boolean(inferred.isPrep && !saved) ||
        Boolean(
          saved &&
            (saved.defaultEffort === "Isometric / Mobility" ||
              saved.defaultEffort === "Movement Prep (MP)") &&
            saved.eTier === 0,
        ) ||
        resolvedETier === 0 ||
        /\b(mobility|stretch|warm[- ]?up|movement)\b/i.test(item.effort ?? "");

      // When saved 1RM is null, optionally back-calculate session e1RM from final-set (or any set) weight + reps + RIR
      let sessionE1RM: number | null = null;
      let sessionRirForAnchor: number | null = null;
      if (!hasSaved1RM && !isPrep) {
        const candidateSets = item.sets.filter((s) => (mode === "completed" ? s.done : true));
        const searchPool = candidateSets.length > 0 ? candidateSets : item.sets;
        for (let idx = searchPool.length - 1; idx >= 0; idx--) {
          const candidate = searchPool[idx]!;
          if (candidate.weight === null || candidate.weight <= 0 || candidate.reps < 1) continue;
          const explicitSetRir = isSetRirManual(candidate)
            ? candidate.rir!
            : idx === searchPool.length - 1 && Number.isFinite(effortRir)
              ? effortRir
              : idx === searchPool.length - 1 && Number.isFinite(rpe)
                ? Math.max(0, 10 - rpe)
                : null;
          if (explicitSetRir === null) continue;
          const weightInUnit = toAthleteUnit(
            candidate.weight,
            candidate.externalUnit,
            athlete.unit,
          );
          const derived = estimateSession1RMFromSetRir(
            weightInUnit,
            candidate.reps,
            explicitSetRir,
          );
          if (derived && derived > 0) {
            sessionE1RM = derived;
            sessionRirForAnchor = explicitSetRir;
            break;
          }
        }
      }

      item.sets.forEach((set, setIndex) => {
        if (mode === "completed" && !set.done) return;

        const effectivePercent = set.percent !== undefined ? set.percent : item.percent;
        const rawExternalLoad = set.weight ?? 0;
        const externalLoadInAthleteUnit = toAthleteUnit(
          rawExternalLoad,
          set.externalUnit,
          athlete.unit,
        );

        let normalized: number | null = null;
        if (set.weight !== null && set.weight > 0 && hasSaved1RM) {
          normalized = Math.max(0, externalLoadInAthleteUnit) / max!;
        } else if (
          set.weight !== null &&
          set.weight > 0 &&
          sessionE1RM !== null &&
          sessionE1RM > 0
        ) {
          normalized = Math.min(1.25, Math.max(0, externalLoadInAthleteUnit / sessionE1RM));
        } else if (effectivePercent !== null) {
          normalized = Math.max(0, effectivePercent) / 100;
        }

        normalizedLoads.push(normalized);
        if (normalized === null && effortMode !== "DE" && !isPrep) {
          unknownLoads++;
        }

        const subtype = saved?.deSubType ?? undefined;
        const deSubType =
          item.deSubType ??
          (subtype === "DE_loaded" || subtype === "DE_plyo" || subtype === "DE_ballistic"
            ? subtype
            : inferred.deSubType);

        const prescribedRestSeconds = resolvePrescribedSetRestSeconds(
          blockRoundInterval,
          inBlockRest,
          set,
          effortMode,
        );

        const effectiveRestSeconds =
          mode === "completed"
            ? (set.actualRestSeconds ??
              prescribedRestSeconds + (set.pausedSeconds ?? 0) + (set.addedSeconds ?? 0))
            : prescribedRestSeconds;

        // Calibrated v2: prescribed rest delta_t_i is the default for BOTH planned and completed S_met
        const metRestSeconds = options.useActualRestForMetabolic
          ? effectiveRestSeconds
          : prescribedRestSeconds;

        let resolvedRir: number;
        if (isSetRirManual(set)) {
          resolvedRir = set.rir!;
        } else if (Number.isFinite(effortRir)) {
          resolvedRir = effortRir;
        } else if (Number.isFinite(rpe)) {
          resolvedRir = Math.max(0, 10 - rpe);
        } else if (hasSaved1RM || normalized !== null) {
          resolvedRir = estimateSetRirWithDrift({
            percent1RM: normalized !== null ? normalized * 100 : effectivePercent,
            reps: Math.max(1, set.reps),
            effortMode,
            setIndex,
          });
        } else if (sessionRirForAnchor !== null) {
          resolvedRir = sessionRirForAnchor;
        } else {
          resolvedRir = defaultRirForEffort(effortMode);
        }

        const resolvedPlyo = item.plyoRating ?? saved?.plyoRating ?? inferred.defaultPlyoRating;
        const rawIntervalSec = Math.max(0, set.intervalSec ?? set.interval ?? 0);
        const sideMode = resolveSideMode(item, set, {
          isIntervalTracking: isPrep || set.workSeconds > 0 || rawIntervalSec > 0,
          isUnilateralFallback: isUnilateral,
        });
        const explicitSideMode = set.side_mode ?? item.side_mode;
        const applySideWork =
          explicitSideMode === "per_side" || explicitSideMode === "alternating_split";
        const sideWorkTotal = applySideWork
          ? resolveSideWorkSeconds(
              set.workIntervalSec ?? set.workSeconds ?? 0,
              sideMode,
              set.per_side_work_sec ?? item.per_side_work_sec ?? null,
            ).reduce((sum, s) => sum + s, 0)
          : set.workSeconds;
        const effectiveWorkSeconds = sideWorkTotal > 0 ? sideWorkTotal : set.workSeconds;
        const effectiveIntervalSec =
          applySideWork && effectiveWorkSeconds === 0 && rawIntervalSec > 0
            ? rawIntervalSec * 2
            : rawIntervalSec;
        const durationMinutes =
          effectiveWorkSeconds > 0
            ? effectiveWorkSeconds / 60
            : isPrep && effectiveIntervalSec > 0
              ? effectiveIntervalSec / 60
              : Math.max(0.25, set.reps * 0.05);

        const baseInput: SetLoadInput = {
          exerciseName: item.exercise,
          effortMode,
          eTier: isPrep ? 0 : resolvedETier,
          fStruct: isPrep
            ? externalLoadInAthleteUnit > 0
              ? resolvedFStruct
              : 0
            : resolvedFStruct,
          mTier: isPrep ? 0.25 : (item.mTier ?? tier(saved?.mTier, inferred.mTier)),
          isUnilateral,
          unilateralEa,
          implementCount: resolvedImplementCount,
          repMultiplier: resolvedRepMultiplier,
          bodyweightFactor: resolvedBodyweightFactor,
          weightUnit: athlete.unit,
          ...(isPrep ? { isPrep: true, durationMinutes } : {}),
          reps: Math.max(0, set.reps),
          percent1RM: normalized,
          baseIntensity: resolvedBaseIntensity,
          prescribedWeight: set.weight,
          externalLoad: externalLoadInAthleteUnit,
          athleteBodyweight: athlete.bodyweight,
          rirEnd: resolvedRir,
          restMinutes: Math.max(0, metRestSeconds) / 60,
          workSeconds: effectiveWorkSeconds,
          ...(deSubType ? { deSubType } : {}),
          ...(resolvedPlyo ? { plyoRating: resolvedPlyo } : {}),
        };

        S_mech += calcSetMechanicalStress(baseInput);
        S_neuro += calcSetNeuromuscularStress(baseInput);
        S_met += calcSetMetabolicStress(baseInput);
        density += restDensityFactor(Math.max(0, effectiveRestSeconds) / 60);
        count++;
      });
    }
  }

  const safe = (n: number) => (Number.isFinite(n) && n >= 0 ? n : 0);
  return {
    S_mech: safe(S_mech),
    S_neuro: safe(S_neuro),
    S_met: safe(S_met),
    restDensityFactor: count && Number.isFinite(density / count) ? density / count : 1,
    normalizedLoads,
    unknownLoads,
    estimatedWorkSets: 0,
  };
}

/**
 * Resolves a set's prescribed rest duration without double-counting block vs. exercise timers:
 * - When a block-level roundInterval > 0 is set, it overrides exercise-level interval / restIntervalSec.
 * - Explicit intra-block rest items (kind: "rest") are added separately.
 * - Falls back to effort defaults (ME: 120s, DE: 90s, RE: 60s) when unset.
 */
export function resolvePrescribedSetRestSeconds(
  blockRoundInterval: number | null,
  inBlockRestSeconds: number,
  set: { interval?: number; restIntervalSec?: number; intervalSec?: number },
  effortMode: "ME" | "RE" | "DE" | "MP",
): number {
  const safeSec = (v: number | null | undefined) =>
    v !== null && v !== undefined && Number.isFinite(v) && v > 0 ? v : 0;
  const blockSec = safeSec(blockRoundInterval);
  const exRest =
    safeSec(set.restIntervalSec) || safeSec(set.interval) || safeSec(set.intervalSec);
  const baseRest = blockSec > 0 ? blockSec : exRest;
  const combined = baseRest + safeSec(inBlockRestSeconds);
  if (combined > 0) return combined;
  return effortMode === "ME" ? 120 : effortMode === "DE" ? 90 : effortMode === "MP" ? 15 : 60;
}

export const dayIndex = (date: string) =>
  differenceInCalendarDays(parseISO(date), parseISO("1970-01-01"));

export function sessionCompletionDate(session: Pick<Scheduled, "date" | "completedAt">): string {
  const raw = session.completedAt?.trim();
  if (!raw) return session.date;
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (!Number.isNaN(parsed.getTime())) return format(parsed, "yyyy-MM-dd");
  return session.date;
}

export function completedTrainingDays(sessions: Scheduled[], athleteId: string): number[] {
  return sessions
    .filter(
      (s) =>
        s.athleteId === athleteId &&
        (s.completed || s.blocks.some((b) => blockAllSets(b).some((set) => set.done))),
    )
    .map((s) => dayIndex(sessionCompletionDate(s)));
}

function resolveSessionPlannedForPmc(
  session: Scheduled,
  athlete: Athlete,
  library: Exercise[],
): { mech: number; neuro: number; met: number } {
  const plannedSource =
    session.prescribedBlocks && session.prescribedBlocks.length > 0
      ? { ...session, blocks: session.prescribedBlocks }
      : session;
  const computed = calculateWorkload(plannedSource, athlete, "planned", library);
  if (
    (computed.S_mech > 0 || computed.S_neuro > 0 || computed.S_met > 0) ||
    !session.plannedStress
  ) {
    return { mech: computed.S_mech, neuro: computed.S_neuro, met: computed.S_met };
  }
  return {
    mech: Number.isFinite(session.plannedStress.mech) ? Math.max(0, session.plannedStress.mech) : 0,
    neuro: Number.isFinite(session.plannedStress.neuro)
      ? Math.max(0, session.plannedStress.neuro)
      : 0,
    met: Number.isFinite(session.plannedStress.met) ? Math.max(0, session.plannedStress.met) : 0,
  };
}

function resolveSessionCompletedForPmc(
  session: Scheduled,
  athlete: Athlete,
  library: Exercise[],
): { mech: number; neuro: number; met: number } {
  const completedSource =
    session.loggedBlocks && session.loggedBlocks.length > 0
      ? { ...session, blocks: session.loggedBlocks }
      : session;
  const hasDoneSets = completedSource.blocks.some((b) =>
    blockAllSets(b).some((set) => set.done),
  );
  if (hasDoneSets) {
    const computed = calculateWorkload(completedSource, athlete, "completed", library);
    return { mech: computed.S_mech, neuro: computed.S_neuro, met: computed.S_met };
  }
  if (session.completedStress) {
    return {
      mech: Number.isFinite(session.completedStress.mech)
        ? Math.max(0, session.completedStress.mech)
        : 0,
      neuro: Number.isFinite(session.completedStress.neuro)
        ? Math.max(0, session.completedStress.neuro)
        : 0,
      met: Number.isFinite(session.completedStress.met)
        ? Math.max(0, session.completedStress.met)
        : 0,
    };
  }
  return { mech: 0, neuro: 0, met: 0 };
}

// Aggregate all same-day sessions before passing one input per day to the PMC.
// Completed work is attributed to completionDate (completedAt fallback to scheduled date);
// uncompleted future days use planned load tied to scheduled_date.
export function buildDailyStressInputs(
  sessions: Scheduled[],
  athlete: Athlete,
  start: string,
  end: string,
  today: string,
  library: Exercise[] = [],
): DailyLoadInput[] {
  const own = sessions.filter((s) => s.athleteId === athlete.id);
  const totals = new Map<string, { mech: number; neuro: number; met: number }>();

  const addLoad = (dateKey: string, load: { mech: number; neuro: number; met: number }) => {
    if (dateKey < start || dateKey > end) return;
    const normalized = calcSessionFatigueIndex(load.mech, load.met, load.neuro);
    const total = totals.get(dateKey) ?? { mech: 0, neuro: 0, met: 0 };
    totals.set(dateKey, {
      mech: total.mech + normalized.normMech,
      neuro: total.neuro + normalized.normNeuro,
      met: total.met + normalized.normMet,
    });
  };

  for (const session of own) {
    const completionDate = sessionCompletionDate(session);
    const loggedBlocks =
      session.loggedBlocks && session.loggedBlocks.length > 0
        ? session.loggedBlocks
        : session.blocks;
    const hasDoneSets = loggedBlocks.some((b) => blockAllSets(b).some((set) => set.done));

    if (session.completed || (hasDoneSets && completionDate <= today)) {
      if (completionDate <= today) {
        addLoad(completionDate, resolveSessionCompletedForPmc(session, athlete, library));
        if (session.completed) continue;
      }
    }

    if (session.date > today) {
      addLoad(session.date, resolveSessionPlannedForPmc(session, athlete, library));
    }
  }

  const inputs: DailyLoadInput[] = [];
  for (let date = parseISO(start); date <= parseISO(end); date = addDays(date, 1)) {
    const key = format(date, "yyyy-MM-dd");
    const total = totals.get(key);
    inputs.push({
      date: key,
      dayIndex: dayIndex(key),
      normMech: total?.mech ?? 0,
      normNeuro: total?.neuro ?? 0,
      normMet: total?.met ?? 0,
      isProjected: key > today,
    });
  }
  return inputs;
}

// Aggregate planned stress strictly by scheduled_date regardless of early or late completion.
export function buildPlannedDailyStressInputs(
  sessions: Scheduled[],
  athlete: Athlete,
  start: string,
  end: string,
  library: Exercise[] = [],
): DailyLoadInput[] {
  const own = sessions.filter((s) => s.athleteId === athlete.id);
  const totals = new Map<string, { mech: number; neuro: number; met: number }>();

  for (const session of own) {
    if (session.date < start || session.date > end) continue;
    const load = resolveSessionPlannedForPmc(session, athlete, library);
    const normalized = calcSessionFatigueIndex(load.mech, load.met, load.neuro);
    const total = totals.get(session.date) ?? { mech: 0, neuro: 0, met: 0 };
    totals.set(session.date, {
      mech: total.mech + normalized.normMech,
      neuro: total.neuro + normalized.normNeuro,
      met: total.met + normalized.normMet,
    });
  }

  const inputs: DailyLoadInput[] = [];
  for (let date = parseISO(start); date <= parseISO(end); date = addDays(date, 1)) {
    const key = format(date, "yyyy-MM-dd");
    const total = totals.get(key);
    inputs.push({
      date: key,
      dayIndex: dayIndex(key),
      normMech: total?.mech ?? 0,
      normNeuro: total?.neuro ?? 0,
      normMet: total?.met ?? 0,
      isProjected: true,
    });
  }
  return inputs;
}
