import { addDays, format, parseISO, startOfWeek } from "date-fns";
import {
  CALIBRATED_V2_CONSTANTS,
  buildThreeStressPmcSeries,
  calcSessionFatigueIndex,
  estimateSession1RMFromSetRir,
  evaluateMechanicalGraphVisibility,
  inferExerciseMetadata,
  type MechanicalVisibilityState,
  type ThreeStressPmcPoint,
} from "./strengthWorkload";
import {
  buildDailyStressInputs,
  buildPlannedDailyStressInputs,
  calculateWorkload,
  completedTrainingDays,
  dayIndex,
  sessionCompletionDate,
} from "./strength-workload-adapter";
import {
  blockAllSets,
  blockWorkItems,
  exerciseMax,
  findExerciseInLibrary,
  inferImplementCountFromName,
  isRestBlock,
  isSetRirManual,
  normalizeExercise,
  resolveSetTestMode,
  type Athlete,
  type Block,
  type Exercise,
  type PendingOneRmReview,
  type Scheduled,
  type SetTestMode,
} from "./training";

export type ReportWindowOption = 14 | 28 | 42 | 84 | "all";

export interface StressTriad {
  mech: number;
  neuro: number;
  met: number;
}

export interface NormalizedPillarBalance {
  normMech: number;
  normNeuro: number;
  normMet: number;
  totalNormalized: number;
  mechPct: number;
  neuroPct: number;
  metPct: number;
}

export interface SessionReportMetrics {
  id: string;
  date: string;
  completionDate: string;
  title: string;
  programName: string;
  status: "completed" | "partial" | "unlogged" | "upcoming";
  plannedStress: StressTriad;
  completedStress: StressTriad;
  plannedVolume: number;
  completedVolume: number;
  plannedSets: number;
  completedSets: number;
  plannedReps: number;
  completedReps: number;
  adherencePct: number;
  missingMaxCount: number;
  durationSeconds: number;
  plannedSource: "prescribed_blocks" | "persisted_stress" | "blocks";
  completedSource: "logged_blocks" | "persisted_stress" | "none";
}

export interface PeriodTotals {
  startDate: string;
  endDate: string;
  plannedStress: StressTriad;
  completedStress: StressTriad;
  plannedCompositeIndex: number;
  completedCompositeIndex: number;
  stressAdherencePct: number;
  plannedVolume: number;
  completedVolume: number;
  volumeAdherencePct: number;
  plannedSets: number;
  completedSets: number;
  plannedReps: number;
  completedReps: number;
  scheduledSessions: number;
  completedSessions: number;
  partialSessions: number;
  unloggedSessions: number;
  sessionAdherencePct: number;
  missingMaxCount: number;
  pillarPlanned: NormalizedPillarBalance;
  pillarCompleted: NormalizedPillarBalance;
}

export interface ReportDayCell {
  daySlot: number; // 0 = Mon .. 6 = Sun
  label: string;
  date: string;
  sessions: SessionReportMetrics[];
  totals: PeriodTotals;
}

export interface ReportWeekBucket {
  weekIndex: number;
  weekNumber: number;
  label: string;
  startDate: string;
  endDate: string;
  totals: PeriodTotals;
  days: ReportDayCell[];
}

export interface LoggedSetSummary {
  id: string;
  date: string;
  workoutName: string;
  exercise: string;
  weight: number | null;
  unit: "lb" | "kg";
  implementCount?: 1 | 2;
  reps: number;
  rir: number | null;
  testMode: SetTestMode;
  e1rm: number | null;
}

export interface AthleteMaxRow {
  exercise: string;
  normalizedKey: string;
  oneRm: number;
  unit: "lb" | "kg";
}

export interface AthleteReportSummary {
  athlete: Athlete;
  window: ReportWindowOption;
  range: { startDate: string; endDate: string };
  today: string;
  totals: PeriodTotals;
  sessions: SessionReportMetrics[];
  weeks: ReportWeekBucket[];
  /** Identical weekly buckets & date range used by Load Progression View. */
  progressionWeeks: ReportWeekBucket[];
  dailyComparison: {
    date: string;
    plannedMech: number;
    completedMech: number;
    plannedNeuro: number;
    completedNeuro: number;
    plannedMet: number;
    completedMet: number;
    plannedComposite: number;
    completedComposite: number;
    plannedVolume: number;
    completedVolume: number;
  }[];
  pmcSeries: ThreeStressPmcPoint[];
  plannedPmcSeries: ThreeStressPmcPoint[];
  latestPmc: ThreeStressPmcPoint | null;
  latestPlannedPmc: ThreeStressPmcPoint | null;
  currentMaxes: AthleteMaxRow[];
  pendingReviews: PendingOneRmReview[];
  recentSets: LoggedSetSummary[];
  mechanicalVisibility: MechanicalVisibilityState;
}

export interface CoachAthleteComparisonRow {
  athleteId: string;
  athleteName: string;
  initials: string;
  program: string;
  unit: "lb" | "kg";
  totals: PeriodTotals;
  pendingReviewsCount: number;
  latestPmc: ThreeStressPmcPoint | null;
  latestPlannedPmc: ThreeStressPmcPoint | null;
}

const WEEKDAY_SHORT = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"] as const;

export function safeFinite(value: number | null | undefined, fallback = 0): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

export function safeNonNegative(value: number | null | undefined): number {
  const n = safeFinite(value, 0);
  return n > 0 ? n : 0;
}

export function safePercent(actual: number, target: number): number {
  const a = safeNonNegative(actual);
  const t = safeNonNegative(target);
  if (t <= 0) return 0;
  const pct = (a / t) * 100;
  return Number.isFinite(pct) ? Number(pct.toFixed(1)) : 0;
}

export function emptyStress(): StressTriad {
  return { mech: 0, neuro: 0, met: 0 };
}

export function addStress(a: StressTriad, b: StressTriad): StressTriad {
  return {
    mech: safeNonNegative(a.mech) + safeNonNegative(b.mech),
    neuro: safeNonNegative(a.neuro) + safeNonNegative(b.neuro),
    met: safeNonNegative(a.met) + safeNonNegative(b.met),
  };
}

export function computePillarBalance(stress: StressTriad): NormalizedPillarBalance {
  const idx = calcSessionFatigueIndex(
    safeNonNegative(stress.mech),
    safeNonNegative(stress.met),
    safeNonNegative(stress.neuro),
    CALIBRATED_V2_CONSTANTS.normalizers.mech,
    CALIBRATED_V2_CONSTANTS.normalizers.met,
    CALIBRATED_V2_CONSTANTS.normalizers.neuro,
  );
  const total = idx.normMech + idx.normNeuro + idx.normMet;
  return {
    normMech: Number(idx.normMech.toFixed(3)),
    normNeuro: Number(idx.normNeuro.toFixed(3)),
    normMet: Number(idx.normMet.toFixed(3)),
    totalNormalized: Number(total.toFixed(3)),
    mechPct: total > 0 ? safePercent(idx.normMech, total) : 0,
    neuroPct: total > 0 ? safePercent(idx.normNeuro, total) : 0,
    metPct: total > 0 ? safePercent(idx.normMet, total) : 0,
  };
}

export function resolveReportDateRange(params: {
  window: ReportWindowOption;
  today: string;
  sessions: Scheduled[];
}): { startDate: string; endDate: string } {
  const { window, today, sessions } = params;
  const safeToday = /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : format(new Date(), "yyyy-MM-dd");
  if (window === "all") {
    const dates = sessions
      .flatMap((s) => [s.date, sessionCompletionDate(s)])
      .filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))
      .sort();
    if (dates.length === 0) {
      return {
        startDate: format(addDays(parseISO(safeToday), -27), "yyyy-MM-dd"),
        endDate: safeToday,
      };
    }
    return {
      startDate: dates[0]!,
      endDate: dates.at(-1)! >= safeToday ? dates.at(-1)! : safeToday,
    };
  }
  const startDate = format(addDays(parseISO(safeToday), -(window - 1)), "yyyy-MM-dd");
  const endDate = safeToday;
  return { startDate, endDate };
}

function toAthleteUnit(
  weight: number,
  sourceUnit: "lb" | "kg" | undefined,
  athleteUnit: "lb" | "kg",
): number {
  if (!Number.isFinite(weight) || weight <= 0) return 0;
  if (!sourceUnit || sourceUnit === athleteUnit) return weight;
  return sourceUnit === "kg" ? weight * 2.20462 : weight / 2.20462;
}

function hasExplicitSingleSideSuffix(name: string): boolean {
  const trimmed = name.trim();
  return /\s+(?:R|L|Right|Left)$/i.test(trimmed) || /\((?:R|L|Right|Left)\)$/i.test(trimmed);
}

export function computeBlocksVolumeMetrics(
  blocks: Block[],
  athlete: Athlete,
  library: Exercise[],
  mode: "planned" | "completed",
): { volume: number; sets: number; reps: number; missingMaxCount: number } {
  let volume = 0;
  let sets = 0;
  let reps = 0;
  let missingMaxCount = 0;

  for (const block of blocks) {
    if (isRestBlock(block)) continue;
    for (const item of blockWorkItems(block)) {
      const saved = findExerciseInLibrary(library, item.exercise);
      const inferred = inferExerciseMetadata(item.exercise);
      const implementCount: 1 | 2 =
        item.implementCount ??
        saved?.implementCount ??
        inferred.implementCount ??
        inferImplementCountFromName(item.exercise);
      const repMultiplier =
        saved?.repMultiplier !== undefined &&
        Number.isFinite(saved.repMultiplier) &&
        saved.repMultiplier > 0
          ? saved.repMultiplier
          : (inferred.repMultiplier ?? 1);
      const isUnilateral = item.isUnilateral ?? saved?.isUnilateral ?? inferred.isUnilateral;
      const unilateralEa = isUnilateral && !hasExplicitSingleSideSuffix(item.exercise);
      const sideMultiplier = unilateralEa ? 2 : 1;
      const hasMax = Boolean(exerciseMax(athlete.maxes, item.exercise));

      for (const set of item.sets) {
        if (mode === "completed" && !set.done) continue;
        const rawReps = safeNonNegative(set.reps);
        const totalReps = rawReps * sideMultiplier * repMultiplier;
        const effectivePercent = set.percent !== undefined ? set.percent : item.percent;
        if (mode === "planned" && effectivePercent !== null && effectivePercent > 0 && !hasMax) {
          missingMaxCount++;
        }
        const weight =
          set.weight !== null && Number.isFinite(set.weight) && set.weight > 0
            ? toAthleteUnit(set.weight, set.externalUnit, athlete.unit)
            : 0;
        sets++;
        reps += totalReps;
        volume += weight * implementCount * totalReps;
      }
    }
  }

  return {
    volume: Number(safeNonNegative(volume).toFixed(1)),
    sets,
    reps: Math.round(reps),
    missingMaxCount,
  };
}

export function resolveSessionPlannedStress(
  session: Scheduled,
  athlete: Athlete,
  library: Exercise[],
): { stress: StressTriad; source: SessionReportMetrics["plannedSource"]; blocks: Block[] } {
  const hasPrescribed = Boolean(session.prescribedBlocks && session.prescribedBlocks.length > 0);
  const blocks = hasPrescribed ? session.prescribedBlocks! : session.blocks;
  const computed = calculateWorkload(
    { ...session, blocks },
    athlete,
    "planned",
    library,
  );
  const hasComputed = computed.S_mech > 0 || computed.S_neuro > 0 || computed.S_met > 0;
  if (hasComputed) {
    return {
      stress: {
        mech: safeNonNegative(computed.S_mech),
        neuro: safeNonNegative(computed.S_neuro),
        met: safeNonNegative(computed.S_met),
      },
      source: hasPrescribed ? "prescribed_blocks" : "blocks",
      blocks,
    };
  }
  if (session.plannedStress) {
    return {
      stress: {
        mech: safeNonNegative(session.plannedStress.mech),
        neuro: safeNonNegative(session.plannedStress.neuro),
        met: safeNonNegative(session.plannedStress.met),
      },
      source: "persisted_stress",
      blocks,
    };
  }
  return { stress: emptyStress(), source: hasPrescribed ? "prescribed_blocks" : "blocks", blocks };
}

export function resolveSessionCompletedStress(
  session: Scheduled,
  athlete: Athlete,
  library: Exercise[],
): { stress: StressTriad; source: SessionReportMetrics["completedSource"]; blocks: Block[] } {
  const hasLogged = Boolean(session.loggedBlocks && session.loggedBlocks.length > 0);
  const blocks = hasLogged ? session.loggedBlocks! : session.blocks;
  const hasDoneSets = blocks.some((b) => blockAllSets(b).some((s) => s.done));
  if (hasDoneSets) {
    const computed = calculateWorkload(
      { ...session, blocks },
      athlete,
      "completed",
      library,
    );
    return {
      stress: {
        mech: safeNonNegative(computed.S_mech),
        neuro: safeNonNegative(computed.S_neuro),
        met: safeNonNegative(computed.S_met),
      },
      source: "logged_blocks",
      blocks,
    };
  }
  if (session.completedStress) {
    return {
      stress: {
        mech: safeNonNegative(session.completedStress.mech),
        neuro: safeNonNegative(session.completedStress.neuro),
        met: safeNonNegative(session.completedStress.met),
      },
      source: "persisted_stress",
      blocks,
    };
  }
  return { stress: emptyStress(), source: "none", blocks };
}

export function buildSessionReportMetrics(
  session: Scheduled,
  athlete: Athlete,
  library: Exercise[],
  today: string,
): SessionReportMetrics {
  const planned = resolveSessionPlannedStress(session, athlete, library);
  const completed = resolveSessionCompletedStress(session, athlete, library);
  const plannedVol = computeBlocksVolumeMetrics(planned.blocks, athlete, library, "planned");
  const completedVol = computeBlocksVolumeMetrics(completed.blocks, athlete, library, "completed");

  const completionDate = sessionCompletionDate(session);
  const status: SessionReportMetrics["status"] = session.completed
    ? "completed"
    : completedVol.sets > 0 || completed.source === "persisted_stress"
      ? "partial"
      : session.date > today
        ? "upcoming"
        : "unlogged";

  const plannedIdx = calcSessionFatigueIndex(
    planned.stress.mech,
    planned.stress.met,
    planned.stress.neuro,
  ).fatigueIndex;
  const completedIdx = calcSessionFatigueIndex(
    completed.stress.mech,
    completed.stress.met,
    completed.stress.neuro,
  ).fatigueIndex;

  return {
    id: session.id,
    date: session.date,
    completionDate,
    title: session.name,
    programName: session.programName ?? athlete.program ?? "Assigned",
    status,
    plannedStress: planned.stress,
    completedStress: completed.stress,
    plannedVolume: plannedVol.volume,
    completedVolume: completedVol.volume,
    plannedSets: plannedVol.sets,
    completedSets: completedVol.sets,
    plannedReps: plannedVol.reps,
    completedReps: completedVol.reps,
    adherencePct: safePercent(completedIdx, plannedIdx),
    missingMaxCount: plannedVol.missingMaxCount,
    durationSeconds: safeNonNegative(session.sessionSeconds),
    plannedSource: planned.source,
    completedSource: completed.source,
  };
}

export function aggregatePeriodTotals(
  sessions: SessionReportMetrics[],
  startDate: string,
  endDate: string,
): PeriodTotals {
  let plannedStress = emptyStress();
  let completedStress = emptyStress();
  let plannedVolume = 0;
  let completedVolume = 0;
  let plannedSets = 0;
  let completedSets = 0;
  let plannedReps = 0;
  let completedReps = 0;
  let completedSessions = 0;
  let partialSessions = 0;
  let unloggedSessions = 0;
  let missingMaxCount = 0;

  for (const s of sessions) {
    plannedStress = addStress(plannedStress, s.plannedStress);
    completedStress = addStress(completedStress, s.completedStress);
    plannedVolume += s.plannedVolume;
    completedVolume += s.completedVolume;
    plannedSets += s.plannedSets;
    completedSets += s.completedSets;
    plannedReps += s.plannedReps;
    completedReps += s.completedReps;
    missingMaxCount += s.missingMaxCount;
    if (s.status === "completed") completedSessions++;
    else if (s.status === "partial") partialSessions++;
    else if (s.status === "unlogged") unloggedSessions++;
  }

  const plannedCompositeIndex = calcSessionFatigueIndex(
    plannedStress.mech,
    plannedStress.met,
    plannedStress.neuro,
  ).fatigueIndex;
  const completedCompositeIndex = calcSessionFatigueIndex(
    completedStress.mech,
    completedStress.met,
    completedStress.neuro,
  ).fatigueIndex;

  return {
    startDate,
    endDate,
    plannedStress: {
      mech: Number(plannedStress.mech.toFixed(1)),
      neuro: Number(plannedStress.neuro.toFixed(1)),
      met: Number(plannedStress.met.toFixed(1)),
    },
    completedStress: {
      mech: Number(completedStress.mech.toFixed(1)),
      neuro: Number(completedStress.neuro.toFixed(1)),
      met: Number(completedStress.met.toFixed(1)),
    },
    plannedCompositeIndex: Number(plannedCompositeIndex.toFixed(1)),
    completedCompositeIndex: Number(completedCompositeIndex.toFixed(1)),
    stressAdherencePct: safePercent(completedCompositeIndex, plannedCompositeIndex),
    plannedVolume: Number(plannedVolume.toFixed(1)),
    completedVolume: Number(completedVolume.toFixed(1)),
    volumeAdherencePct: safePercent(completedVolume, plannedVolume),
    plannedSets,
    completedSets,
    plannedReps,
    completedReps,
    scheduledSessions: sessions.length,
    completedSessions,
    partialSessions,
    unloggedSessions,
    sessionAdherencePct: safePercent(completedSessions, sessions.length),
    missingMaxCount,
    pillarPlanned: computePillarBalance(plannedStress),
    pillarCompleted: computePillarBalance(completedStress),
  };
}

/**
 * Single aligned source of truth for Week View and Load Progression View:
 * groups report sessions into Monday-Sunday calendar weeks inside [startDate, endDate].
 */
export function buildAlignedWeeklyReport(
  sessions: SessionReportMetrics[],
  startDate: string,
  endDate: string,
): ReportWeekBucket[] {
  const firstMonday = startOfWeek(parseISO(startDate), { weekStartsOn: 1 });
  const endLimit = parseISO(endDate);
  const byDate = new Map<string, SessionReportMetrics[]>();

  for (const s of sessions) {
    if (s.date < startDate || s.date > endDate) continue;
    const bucket = byDate.get(s.date) ?? [];
    bucket.push(s);
    byDate.set(s.date, bucket);
  }

  const weeks: ReportWeekBucket[] = [];
  let cursor = firstMonday;
  let weekIndex = 0;

  while (cursor <= endLimit) {
    const weekStart = cursor;
    const weekEnd = addDays(cursor, 6);
    const clampedStart = format(weekStart, "yyyy-MM-dd") < startDate
      ? startDate
      : format(weekStart, "yyyy-MM-dd");
    const clampedEnd = format(weekEnd, "yyyy-MM-dd") > endDate
      ? endDate
      : format(weekEnd, "yyyy-MM-dd");

    const days: ReportDayCell[] = [];
    const weekSessions: SessionReportMetrics[] = [];

    for (let slot = 0; slot < 7; slot++) {
      const dayDate = addDays(weekStart, slot);
      const key = format(dayDate, "yyyy-MM-dd");
      const inRange = key >= startDate && key <= endDate;
      const daySessions = inRange ? (byDate.get(key) ?? []) : [];
      weekSessions.push(...daySessions);
      days.push({
        daySlot: slot,
        label: WEEKDAY_SHORT[slot]!,
        date: key,
        sessions: daySessions,
        totals: aggregatePeriodTotals(daySessions, key, key),
      });
    }

    weeks.push({
      weekIndex,
      weekNumber: weekIndex + 1,
      label: `Wk ${weekIndex + 1} (${format(parseISO(clampedStart), "MMM d")}–${format(parseISO(clampedEnd), "MMM d")})`,
      startDate: clampedStart,
      endDate: clampedEnd,
      totals: aggregatePeriodTotals(weekSessions, clampedStart, clampedEnd),
      days,
    });

    cursor = addDays(cursor, 7);
    weekIndex++;
  }

  return weeks;
}

export function extractRecentLoggedSets(
  sessions: Scheduled[],
  athlete: Athlete,
  limit = 15,
  library: Exercise[] = [],
): LoggedSetSummary[] {
  const own = sessions
    .filter((s) => s.athleteId === athlete.id)
    .sort((a, b) => {
      const da = sessionCompletionDate(a);
      const db = sessionCompletionDate(b);
      return db.localeCompare(da);
    });

  const rows: LoggedSetSummary[] = [];
  for (const session of own) {
    const blocks =
      session.loggedBlocks && session.loggedBlocks.length > 0
        ? session.loggedBlocks
        : session.blocks;
    const date = sessionCompletionDate(session);
    for (const block of blocks) {
      if (isRestBlock(block)) continue;
      for (const item of blockWorkItems(block)) {
        const saved = findExerciseInLibrary(library, item.exercise);
        const implementCount: 1 | 2 =
          item.implementCount ??
          saved?.implementCount ??
          inferImplementCountFromName(item.exercise);
        item.sets.forEach((set, idx) => {
          if (!set.done) return;
          const weight =
            set.weight !== null && Number.isFinite(set.weight) && set.weight > 0
              ? toAthleteUnit(set.weight, set.externalUnit, athlete.unit)
              : null;
          const rir = isSetRirManual(set)
            ? set.rir ?? null
            : typeof set.rir === "number" && Number.isFinite(set.rir)
              ? set.rir
              : null;
          const e1rm =
            weight !== null && set.reps >= 1
              ? estimateSession1RMFromSetRir(weight, set.reps, rir ?? 0)
              : null;
          rows.push({
            id: `${session.id}-${item.id}-${idx}`,
            date,
            workoutName: session.name,
            exercise: item.exercise,
            weight: weight !== null ? Number(weight.toFixed(1)) : null,
            unit: athlete.unit,
            implementCount,
            reps: Math.max(0, Math.round(safeFinite(set.reps))),
            rir,
            testMode: resolveSetTestMode(set),
            e1rm,
          });
        });
      }
    }
    if (rows.length >= limit) break;
  }

  return rows.slice(0, limit);
}

export function extractCurrentMaxRows(athlete: Athlete): AthleteMaxRow[] {
  return Object.entries(athlete.maxes)
    .filter((entry): entry is [string, number] => typeof entry[1] === "number" && Number.isFinite(entry[1]) && entry[1] > 0)
    .map(([exercise, oneRm]) => ({
      exercise,
      normalizedKey: normalizeExercise(exercise),
      oneRm: Number(oneRm.toFixed(1)),
      unit: athlete.unit,
    }))
    .sort((a, b) => a.exercise.localeCompare(b.exercise));
}

export function buildAthleteReport(params: {
  athlete: Athlete;
  sessions: Scheduled[];
  exercises: Exercise[];
  reviews: PendingOneRmReview[];
  today: string;
  window: ReportWindowOption;
  mechanicalOverride?: boolean | null;
}): AthleteReportSummary {
  const { athlete, sessions, exercises, reviews, today, window, mechanicalOverride } = params;
  const own = sessions.filter((s) => s.athleteId === athlete.id);
  const range = resolveReportDateRange({ window, today, sessions: own });

  const inRangeSessions = own
    .filter((s) => s.date >= range.startDate && s.date <= range.endDate)
    .sort((a, b) => a.date.localeCompare(b.date));

  const sessionMetrics = inRangeSessions.map((s) =>
    buildSessionReportMetrics(s, athlete, exercises, today),
  );
  const totals = aggregatePeriodTotals(sessionMetrics, range.startDate, range.endDate);
  const weeks = buildAlignedWeeklyReport(sessionMetrics, range.startDate, range.endDate);

  // Build daily comparison series across exact [startDate, endDate]
  const byDate = new Map<string, SessionReportMetrics[]>();
  for (const m of sessionMetrics) {
    const bucket = byDate.get(m.date) ?? [];
    bucket.push(m);
    byDate.set(m.date, bucket);
  }
  const dailyComparison: AthleteReportSummary["dailyComparison"] = [];
  for (
    let cursor = parseISO(range.startDate);
    cursor <= parseISO(range.endDate);
    cursor = addDays(cursor, 1)
  ) {
    const key = format(cursor, "yyyy-MM-dd");
    const dayTotals = aggregatePeriodTotals(byDate.get(key) ?? [], key, key);
    dailyComparison.push({
      date: key,
      plannedMech: dayTotals.plannedStress.mech,
      completedMech: dayTotals.completedStress.mech,
      plannedNeuro: dayTotals.plannedStress.neuro,
      completedNeuro: dayTotals.completedStress.neuro,
      plannedMet: dayTotals.plannedStress.met,
      completedMet: dayTotals.completedStress.met,
      plannedComposite: dayTotals.plannedCompositeIndex,
      completedComposite: dayTotals.completedCompositeIndex,
      plannedVolume: dayTotals.plannedVolume,
      completedVolume: dayTotals.completedVolume,
    });
  }

  // Initialize PMC from full trailing history so fitness never resets when zooming windows.
  const ownDates = own.flatMap((s) => [s.date, sessionCompletionDate(s)]);
  const pmcStart =
    [format(addDays(parseISO(today), -365), "yyyy-MM-dd"), range.startDate, ...ownDates].sort()[0] ??
    range.startDate;
  const pmcEnd =
    [format(addDays(parseISO(today), 42), "yyyy-MM-dd"), range.endDate, ...ownDates].sort().at(-1) ??
    range.endDate;

  const fullPmc = buildThreeStressPmcSeries(
    buildDailyStressInputs(own, athlete, pmcStart, pmcEnd, today, exercises),
  );
  const fullPlannedPmc = buildThreeStressPmcSeries(
    buildPlannedDailyStressInputs(own, athlete, pmcStart, pmcEnd, exercises),
  );

  const pmcSeries = fullPmc.filter((p) => p.date >= range.startDate && p.date <= range.endDate);
  const plannedPmcSeries = fullPlannedPmc.filter(
    (p) => p.date >= range.startDate && p.date <= range.endDate,
  );
  const latestPmc =
    pmcSeries.filter((p) => p.date <= today).at(-1) ?? pmcSeries.at(-1) ?? null;
  const latestPlannedPmc =
    plannedPmcSeries.filter((p) => p.date <= today).at(-1) ?? plannedPmcSeries.at(-1) ?? null;

  const mechanicalVisibility = evaluateMechanicalGraphVisibility({
    completedSessionDayIndices: completedTrainingDays(own, athlete.id),
    currentDayIndex: dayIndex(today),
    coachAthleteToggleOverride: mechanicalOverride ?? null,
  });

  const athleteReviews = reviews.filter(
    (r) => r.athleteId === athlete.id && r.status === "pending",
  );

  return {
    athlete,
    window,
    range,
    today,
    totals,
    sessions: sessionMetrics,
    weeks,
    // Shared reference guarantees Week View and Load Progression View stay 100% aligned.
    progressionWeeks: weeks,
    dailyComparison,
    pmcSeries,
    plannedPmcSeries,
    latestPmc,
    latestPlannedPmc,
    currentMaxes: extractCurrentMaxRows(athlete),
    pendingReviews: athleteReviews,
    recentSets: extractRecentLoggedSets(own, athlete, 15, exercises),
    mechanicalVisibility,
  };
}

export function buildCoachComparisonRows(params: {
  athletes: Athlete[];
  sessions: Scheduled[];
  exercises: Exercise[];
  reviews: PendingOneRmReview[];
  today: string;
  window: ReportWindowOption;
}): CoachAthleteComparisonRow[] {
  const { athletes, sessions, exercises, reviews, today, window } = params;
  return athletes.map((athlete) => {
    const report = buildAthleteReport({
      athlete,
      sessions,
      exercises,
      reviews,
      today,
      window,
    });
    return {
      athleteId: athlete.id,
      athleteName: athlete.name,
      initials: athlete.initials,
      program: athlete.program,
      unit: athlete.unit,
      totals: report.totals,
      pendingReviewsCount: report.pendingReviews.length,
      latestPmc: report.latestPmc,
      latestPlannedPmc: report.latestPlannedPmc,
    };
  });
}
