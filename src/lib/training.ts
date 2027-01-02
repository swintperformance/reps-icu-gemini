import { addDays, differenceInCalendarDays, differenceInYears, format, parseISO, startOfDay } from "date-fns";
import {
  STOCK_EXERCISES,
  effortLabelToMode,
  exerciseRequiresWeight,
  resolveEffectiveDefaultAttributes,
  type CoachExerciseAttributeToken,
  type DefaultEffortLabel,
  type Exercise,
  type ExerciseCategory,
  type ExerciseLoadBasis,
} from "./exercise-library";

export {
  COACH_EXERCISE_ATTRIBUTE_LABELS,
  COACH_EXERCISE_ATTRIBUTE_TOKENS,
  EXERCISE_CATALOG_VERSION,
  EXERCISE_CATEGORIES,
  DEFAULT_EFFORT_OPTIONS,
  EXERCISE_LOAD_BASIS_OPTIONS,
  EXERCISE_TIER_PRESETS,
  EXERCISE_LIBRARY_STORAGE_KEY,
  LEGACY_EXERCISE_LIBRARY_STORAGE_KEYS,
  STOCK_EXERCISES,
  V7_EXERCISE_CATEGORIES,
  builderAttrsToCoachTokens,
  clearLegacyExerciseCatalogCache,
  coachTokensToBuilderAttrs,
  compactEffortBadge,
  createCustomExerciseRecord,
  deriveBankFallbackAttributes,
  duplicateExerciseInLibrary,
  effortLabelToMode,
  exerciseRequiresWeight,
  findExerciseInLibrary,
  inferExerciseDefaultsFromName,
  inferImplementCountFromName,
  isSafeMediaUrl,
  loadBasisLabel,
  loadPersistedExerciseLibrary,
  mergeExerciseLibraryState,
  modeToDefaultEffort,
  normalizeCoachAttributeTokens,
  removeCustomExerciseFromLibrary,
  resolveDefaultMpIntervalSeconds,
  resolveDefaultMpWorkSeconds,
  resolveEffectiveDefaultAttributes,
  resolveExerciseFStruct,
  savePersistedExerciseLibrary,
  toYouTubeNoCookieEmbedUrl,
  updateExerciseDefaultEffortInLibrary,
  upsertExerciseInLibrary,
  type CoachExerciseAttributeToken,
  type CoachExerciseDefault,
  type CreateCustomExerciseInput,
  type DefaultEffortLabel,
  type Exercise,
  type ExerciseCategory,
  type ExerciseLoadBasis,
  type ExerciseTierPreset,
  type PersistedExerciseLibrary,
  type V7ExerciseCategory,
} from "./exercise-library";

export const BLOCK_LENGTH_OPTIONS = [3, 4, 5, 6] as const;
export type BlockLength = (typeof BLOCK_LENGTH_OPTIONS)[number];
export const DEFAULT_BLOCK_LENGTH: BlockLength = 4;
export const MESOCYCLE_BOUNDARY_PREV = "No previous weeks to view";
export const MESOCYCLE_BOUNDARY_NEXT = "Future weeks have not yet been created";
export const ONE_RM_APPROVAL_THRESHOLD_PCT = 3;

export type WeightSource = "1rm" | "manual" | null;
export type BuilderEffortMode = "ME" | "RE" | "DE" | "MP";
export type BuilderDeSubType = "DE_loaded" | "DE_plyo" | "DE_ballistic";
export type ExerciseAttributeKey =
  | "percent"
  | "weight"
  | "reps"
  | "time"
  | "interval"
  | "restInterval"
  | "rir";
export type EffortPresetKey =
  "max_effort" | "de_heavy" | "de_light" | "de_plyo" | "repetition_effort" | "movement";
export type SetTestMode = "none" | "rep_out" | "rep_max";
export const SET_TEST_MODE_OPTIONS: ReadonlyArray<{
  value: SetTestMode;
  label: string;
  title: string;
  athleteLabel: string;
}> = [
  {
    value: "none",
    label: "NT",
    title: "Normal working set (no 1RM review triggered)",
    athleteLabel: "Normal set",
  },
  {
    value: "rep_out",
    label: "Reps",
    title: "AMRAP / max reps at prescribed load (triggers 1RM review)",
    athleteLabel: "Reps Test",
  },
  {
    value: "rep_max",
    label: "Load",
    title: "Rep-max / max load at prescribed reps (triggers 1RM review)",
    athleteLabel: "Load Test",
  },
];
export type TrainingSet = {
  reps: number;
  weight: number | null;
  weightSource?: WeightSource;
  done: boolean;
  interval: number;
  workSeconds: number;
  workIntervalSec?: number;
  restIntervalSec?: number;
  intervalSec?: number;
  percent?: number | null;
  rir?: number;
  rirManual?: boolean;
  testMode?: SetTestMode;
  isTestSet?: boolean;
  externalUnit?: "lb" | "kg";
  actualRestSeconds?: number;
  pausedSeconds?: number;
  addedSeconds?: number;
  side_mode?: SideMode;
  side_labels?: SideLabels;
  per_side_work_sec?: PerSideWorkSec;
};
export type SideMode = "none" | "per_side" | "alternating_split";
export type SideLabels = [string, string];
export type PerSideWorkSec = [number | null, number | null];
export type SubExercise = {
  id: string;
  kind?: "exercise" | "rest";
  restSeconds?: number;
  exercise: string;
  percent: number | null;
  effort: string;
  effortMode?: BuilderEffortMode;
  deSubType?: BuilderDeSubType;
  eTier?: number;
  fStruct?: number;
  mTier?: number;
  isUnilateral?: boolean;
  implementCount?: 1 | 2;
  plyoRating?: number;
  attributes?: ExerciseAttributeKey[];
  side_mode?: SideMode;
  side_labels?: SideLabels;
  per_side_work_sec?: PerSideWorkSec;
  sets: TrainingSet[];
};
export type BlockType = "circuit" | "list";
export type Block = {
  id: string;
  blockType?: BlockType;
  kind?: "work" | "rest";
  restSeconds?: number;
  title?: string;
  exercise: string;
  sets: TrainingSet[];
  percent: number | null;
  effort: string;
  effortMode?: BuilderEffortMode;
  deSubType?: BuilderDeSubType;
  eTier?: number;
  fStruct?: number;
  mTier?: number;
  isUnilateral?: boolean;
  implementCount?: 1 | 2;
  plyoRating?: number;
  attributes?: ExerciseAttributeKey[];
  side_mode?: SideMode;
  side_labels?: SideLabels;
  per_side_work_sec?: PerSideWorkSec;
  roundInterval?: number | null;
  restAfterSeconds?: number | null;
  timerEnabled?: boolean;
  subExercises?: SubExercise[];
};
export type BlockItem = {
  id: string;
  kind?: "exercise" | "rest";
  restSeconds?: number;
  exercise: string;
  percent: number | null;
  effort: string;
  effortMode?: BuilderEffortMode;
  deSubType?: BuilderDeSubType;
  eTier?: number;
  fStruct?: number;
  mTier?: number;
  isUnilateral?: boolean;
  implementCount?: 1 | 2;
  plyoRating?: number;
  attributes?: ExerciseAttributeKey[];
  side_mode?: SideMode;
  side_labels?: SideLabels;
  per_side_work_sec?: PerSideWorkSec;
  sets: TrainingSet[];
  isPrimary: boolean;
  subIndex: number | null;
};
export type SavedBlock = {
  id: string;
  name: string;
  category: string;
  tags?: string[];
  block: Block;
};
export type WorkoutStatus = "not_started" | "in_progress" | "completed" | "partial" | "skipped";
export type SavedTimerSnapshot = {
  totalElapsedMs: number;
  phaseElapsedMs: number;
  phasePausedMs: number;
  addedSeconds: number;
  sessionAddedSeconds?: number;
  segmentAddedSeconds?: Record<number, number>;
  workAddedSeconds?: number;
  cursor: number;
};
export type Athlete = {
  id: string;
  name: string;
  initials: string;
  sport: string;
  dob: string;
  bodyweight: number;
  unit: "lb" | "kg";
  roundingIncrement: 5 | 2.5;
  program: string;
  maxes: Record<string, number>;
  color: string;
  email?: string;
  phone?: string;
  crmNotes?: string;
  isActive?: boolean;
  membershipTierId?: string | null;
  membershipTierName?: string | null;
  createdAt?: string | null;
  reactivatedAt?: string | null;
};
export type Workout = { id: string; name: string; category: string; blocks: Block[] };
export type Program = {
  id: string;
  name: string;
  weeks: number;
  blockLength: BlockLength;
  days: { day: number; workout: Workout }[];
  category: string;
};
export type ScheduledStressTotals = {
  mech: number;
  neuro: number;
  met: number;
};
export type Scheduled = Workout & {
  athleteId: string;
  date: string;
  completed: boolean;
  completedAt?: string | null;
  status?: WorkoutStatus;
  savedTimer?: SavedTimerSnapshot | null;
  programId?: string;
  programName?: string;
  programStartDate?: string;
  assignmentId?: string;
  blockLength?: BlockLength;
  dayOffset?: number;
  programWeeks?: number;
  sessionSeconds?: number;
  weekNumber?: number;
  mesocycleIndex?: number;
  daySlot?: string;
  prescribedBlocks?: Block[];
  loggedBlocks?: Block[];
  plannedStress?: ScheduledStressTotals;
  completedStress?: ScheduledStressTotals | null;
  sourceType?: "coach_assigned" | "personal_draft";
  assignedByCoachId?: string | null;
};

export function age(dob: string, today = new Date()) {
  return differenceInYears(today, parseISO(dob));
}
export function normalizeBlockLength(value: number | undefined): BlockLength {
  return value === 3 || value === 4 || value === 5 || value === 6 ? value : DEFAULT_BLOCK_LENGTH;
}
export function normalizeExercise(name: string): string {
  const normalized = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  const aliases: Record<string, string> = {
    rdl: "romanian deadlift",
    "barbell rdl": "romanian deadlift",
    "bb rdl": "romanian deadlift",
    "barbell romanian deadlift": "romanian deadlift",
    "bb romanian deadlift": "romanian deadlift",
    "romanian dead lift": "romanian deadlift",
    "single leg romanian deadlift": "single leg rdl",
    "single leg romanian dead lift": "single leg rdl",
    "sl rdl": "single leg rdl",
    "sl romanian deadlift": "single leg rdl",
    "split squat": "bulgarian split squat",
    "split squats": "bulgarian split squat",
    "bulgarian split squats": "bulgarian split squat",
    bss: "bulgarian split squat",
    rfess: "bulgarian split squat",
    "rear foot elevated split squat": "bulgarian split squat",
    "barbell back squat": "back squat",
    "bb back squat": "back squat",
    "back squats": "back squat",
    "barbell bench press": "bench press",
    "bb bench press": "bench press",
    bench: "bench press",
    "barbell deadlift": "deadlift",
    "bb deadlift": "deadlift",
    "conventional deadlift": "deadlift",
    ohp: "overhead press",
    "barbell overhead press": "overhead press",
    "bb overhead press": "overhead press",
    "strict press": "overhead press",
    "mb slam": "med ball slam",
    "medball slam": "med ball slam",
  };
  return aliases[normalized] ?? normalized;
}
export function exerciseMaxEntry(
  maxes: Record<string, number>,
  exercise: string,
): { key: string; value: number } | undefined {
  const key = normalizeExercise(exercise);
  const entry = Object.entries(maxes).find(([name]) => normalizeExercise(name) === key);
  return entry ? { key: entry[0], value: entry[1] } : undefined;
}
export function exerciseMax(maxes: Record<string, number>, exercise: string): number | undefined {
  return exerciseMaxEntry(maxes, exercise)?.value;
}
export function setExerciseMax(
  maxes: Record<string, number>,
  exercise: string,
  value: number | undefined,
): Record<string, number> {
  const next = Object.fromEntries(
    Object.entries(maxes).filter(
      ([name]) => normalizeExercise(name) !== normalizeExercise(exercise),
    ),
  );
  if (value !== undefined && Number.isFinite(value) && value > 0) next[exercise.trim()] = value;
  return next;
}
export function workingWeight(
  percent: number | null,
  max: number | undefined,
  increment = 5,
): number | null {
  if (
    percent === null ||
    max === undefined ||
    !Number.isFinite(max) ||
    max <= 0 ||
    !Number.isFinite(percent) ||
    !Number.isFinite(increment) ||
    increment <= 0
  )
    return null;
  return Math.round((max * percent) / 100 / increment) * increment;
}
export function calculateEstimated1RM(
  weight: number,
  reps: number,
  roundingIncrement?: number,
): number | null {
  if (!Number.isFinite(weight) || weight <= 0 || !Number.isFinite(reps) || reps < 1) {
    return null;
  }
  const safeReps = Math.max(1, Math.round(reps));
  const raw = safeReps === 1 ? weight : weight * (1 + safeReps / 30);
  if (roundingIncrement && Number.isFinite(roundingIncrement) && roundingIncrement > 0) {
    return Math.round(raw / roundingIncrement) * roundingIncrement;
  }
  return Math.round(raw * 10) / 10;
}
export function estimateSession1RMFromRir(
  weight: number,
  reps: number,
  rir = 0,
  roundingIncrement?: number,
): number | null {
  if (!Number.isFinite(weight) || weight <= 0 || !Number.isFinite(reps) || reps < 1) {
    return null;
  }
  const effectiveReps = Math.max(1, reps + Math.max(0, Number.isFinite(rir) ? rir : 0));
  const raw = effectiveReps <= 1 ? weight : weight * (1 + effectiveReps / 30);
  if (roundingIncrement && Number.isFinite(roundingIncrement) && roundingIncrement > 0) {
    return Math.round(raw / roundingIncrement) * roundingIncrement;
  }
  return Math.round(raw * 10) / 10;
}
export function isFinalWorkingSet(sets: readonly unknown[], setIndex: number): boolean {
  return sets.length > 0 && setIndex === sets.length - 1;
}
export function isSetRirManual(
  set: Pick<TrainingSet, "rir" | "rirManual"> | null | undefined,
): boolean {
  if (!set || set.rir === undefined || !Number.isFinite(set.rir)) return false;
  return set.rirManual !== false;
}
export function resolveAutoProjectedRir(
  set: Pick<TrainingSet, "percent" | "reps"> & { weight?: number | null },
  effortMode: BuilderEffortMode = "RE",
  itemPercent: number | null = null,
  setIndex = 0,
  athleteMax?: number | null,
): number {
  let pct = set.percent !== undefined ? set.percent : itemPercent;
  if (
    (pct === null || !Number.isFinite(pct) || pct <= 0) &&
    athleteMax !== undefined &&
    athleteMax !== null &&
    Number.isFinite(athleteMax) &&
    athleteMax > 0 &&
    set.weight !== undefined &&
    set.weight !== null &&
    Number.isFinite(set.weight) &&
    set.weight > 0
  ) {
    pct = (set.weight / athleteMax) * 100;
  }
  const safeReps = Math.max(1, set.reps);
  const safeIndex = Math.max(0, setIndex);
  if (effortMode === "MP") {
    return 5;
  }
  if (effortMode === "DE") {
    const base = pct !== null && Number.isFinite(pct) ? (pct >= 80 ? 2 : pct >= 65 ? 3 : 4) : 5;
    return Math.round(Math.max(1, base - 0.25 * safeIndex) * 2) / 2;
  }
  if (pct === null || !Number.isFinite(pct) || pct <= 0) {
    const fallback = effortMode === "ME" ? 3 : 5;
    if (effortMode === "ME") {
      return Math.round(Math.max(0, fallback - 0.5 * safeIndex) * 2) / 2;
    }
    return fallback;
  }
  const repsToFailure = pct >= 100 ? 1 : Math.max(1, (100 / pct - 1) * 30 + 1);
  const rawRir = repsToFailure - safeReps;
  const baseRir = Math.max(0, Math.min(4, rawRir));
  const drifted = Math.max(0, baseRir - 0.5 * safeIndex);
  return Math.round(drifted * 2) / 2;
}
export function resolveFinalSetRir(
  set: Pick<TrainingSet, "rir" | "rirManual" | "percent" | "reps"> & { weight?: number | null },
  effortMode: BuilderEffortMode = "RE",
  itemPercent: number | null = null,
  setIndex = 0,
  athleteMax?: number | null,
): number {
  if (isSetRirManual(set)) {
    return Math.max(0, Math.min(6, set.rir!));
  }
  return resolveAutoProjectedRir(set, effortMode, itemPercent, setIndex, athleteMax);
}
export function resolveSetTestMode(
  set: Pick<TrainingSet, "testMode" | "isTestSet"> | null | undefined,
): SetTestMode {
  if (!set) return "none";
  if (set.testMode === "rep_out" || set.testMode === "rep_max" || set.testMode === "none") {
    return set.testMode;
  }
  return set.isTestSet ? "rep_max" : "none";
}
export function isTestSetModeActive(
  set: Pick<TrainingSet, "testMode" | "isTestSet"> | null | undefined,
): boolean {
  return resolveSetTestMode(set) !== "none";
}
export type DerivedOneRmUpdate = {
  exercise: string;
  estimatedOneRM: number;
  testMode: Exclude<SetTestMode, "none">;
  rir: number;
  reason: "test_set";
};
export type OneRmAnomalyWarning = {
  code: "high_reps" | "large_jump" | "drop_vs_saved" | "extreme_load";
  severity: "warning" | "high";
  message: string;
};
export type PendingOneRmReview = {
  id: string;
  athleteId: string;
  athleteName: string;
  workoutId: string;
  workoutName: string;
  workoutDate: string;
  blockId: string;
  itemId: string;
  setIndex: number;
  sourceSetId: string;
  exercise: string;
  exerciseId: string;
  testMode: Exclude<SetTestMode, "none">;
  loggedWeight: number;
  loggedReps: number;
  rir: number;
  unit: "lb" | "kg";
  previousOneRM: number | null;
  currentOneRm: number | null;
  proposedOneRM: number;
  suggestedOneRm: number;
  deltaPercent: number | null;
  deltaPct: number | null;
  warnings: OneRmAnomalyWarning[];
  status: "pending" | "approved" | "dismissed";
  submittedAt: string;
  reviewedAt?: string;
};
export function detectOneRmAnomalies(params: {
  loggedWeight: number;
  loggedReps: number;
  proposedOneRM: number;
  previousOneRM: number | null;
  unit?: "lb" | "kg";
}): OneRmAnomalyWarning[] {
  const { loggedWeight, loggedReps, proposedOneRM, previousOneRM, unit = "lb" } = params;
  const warnings: OneRmAnomalyWarning[] = [];
  if (loggedReps > 12) {
    warnings.push({
      code: "high_reps",
      severity: loggedReps > 18 ? "high" : "warning",
      message: `${loggedReps} reps exceeds typical Epley accuracy range (>12 reps).`,
    });
  }
  if (loggedWeight > 1500) {
    warnings.push({
      code: "extreme_load",
      severity: "high",
      message: `Logged weight (${loggedWeight} ${unit}) is unusually high—verify entry.`,
    });
  }
  if (previousOneRM !== null && previousOneRM > 0) {
    const pctDelta = ((proposedOneRM - previousOneRM) / previousOneRM) * 100;
    if (pctDelta >= 25) {
      warnings.push({
        code: "large_jump",
        severity: "high",
        message: `+${Math.round(pctDelta)}% jump over saved ${previousOneRM} ${unit} 1RM.`,
      });
    } else if (pctDelta >= 15) {
      warnings.push({
        code: "large_jump",
        severity: "warning",
        message: `+${Math.round(pctDelta)}% increase over saved ${previousOneRM} ${unit} 1RM.`,
      });
    } else if (pctDelta <= -15) {
      warnings.push({
        code: "drop_vs_saved",
        severity: "warning",
        message: `${Math.round(pctDelta)}% below saved ${previousOneRM} ${unit} 1RM.`,
      });
    }
  }
  return warnings;
}
export function deriveOneRmUpdateFromSet(params: {
  exercise: string;
  set: TrainingSet;
  rir?: number;
  roundingIncrement?: number;
}): DerivedOneRmUpdate | null {
  const { exercise, set, rir, roundingIncrement } = params;
  const cleanExercise = exercise.trim();
  const testMode = resolveSetTestMode(set);
  if (
    testMode === "none" ||
    !cleanExercise ||
    !set.done ||
    set.weight === null ||
    !Number.isFinite(set.weight) ||
    set.weight <= 0 ||
    set.reps < 1
  ) {
    return null;
  }
  const effectiveRir =
    rir !== undefined && Number.isFinite(rir)
      ? Math.max(0, Math.min(6, rir))
      : set.rir !== undefined && Number.isFinite(set.rir)
        ? Math.max(0, Math.min(6, set.rir))
        : 0;
  const estimatedOneRM = estimateSession1RMFromRir(
    set.weight,
    set.reps,
    effectiveRir,
    roundingIncrement,
  );
  if (estimatedOneRM === null) return null;
  return {
    exercise: cleanExercise,
    estimatedOneRM,
    testMode,
    rir: effectiveRir,
    reason: "test_set",
  };
}
export function buildPendingOneRmProposal(params: {
  athlete: Athlete;
  workout: Pick<Scheduled, "id" | "name" | "date">;
  blockId: string;
  itemId: string;
  setIndex: number;
  exercise: string;
  exerciseId?: string;
  set: TrainingSet;
  rir?: number;
  thresholdPct?: number;
  submittedAt?: string;
}): PendingOneRmReview | null {
  const {
    athlete,
    workout,
    blockId,
    itemId,
    setIndex,
    exercise,
    exerciseId,
    set,
    rir,
    thresholdPct = ONE_RM_APPROVAL_THRESHOLD_PCT,
    submittedAt,
  } = params;
  const derived = deriveOneRmUpdateFromSet({
    exercise,
    set,
    ...(rir !== undefined ? { rir } : {}),
    roundingIncrement: athlete.roundingIncrement,
  });
  if (!derived || set.weight === null) return null;
  const prevEntry = exerciseMaxEntry(athlete.maxes, derived.exercise);
  const previousOneRM = prevEntry ? prevEntry.value : null;
  const deltaPercent =
    previousOneRM !== null && previousOneRM > 0
      ? Math.round(((derived.estimatedOneRM - previousOneRM) / previousOneRM) * 1000) / 10
      : null;
  if (
    previousOneRM !== null &&
    previousOneRM > 0 &&
    deltaPercent !== null &&
    Math.abs(deltaPercent) < thresholdPct
  ) {
    return null;
  }
  const warnings = detectOneRmAnomalies({
    loggedWeight: set.weight,
    loggedReps: set.reps + derived.rir,
    proposedOneRM: derived.estimatedOneRM,
    previousOneRM,
    unit: athlete.unit,
  });
  const sourceSetId = `${workout.id}:${blockId}:${itemId}:${setIndex}`;
  return {
    id: `rev-${athlete.id}-${workout.id}-${itemId}-${setIndex}`,
    athleteId: athlete.id,
    athleteName: athlete.name,
    workoutId: workout.id,
    workoutName: workout.name,
    workoutDate: workout.date,
    blockId,
    itemId,
    setIndex,
    sourceSetId,
    exercise: derived.exercise,
    exerciseId: exerciseId ?? normalizeExercise(derived.exercise),
    testMode: derived.testMode,
    loggedWeight: set.weight,
    loggedReps: set.reps,
    rir: derived.rir,
    unit: athlete.unit,
    previousOneRM,
    currentOneRm: previousOneRM,
    proposedOneRM: derived.estimatedOneRM,
    suggestedOneRm: derived.estimatedOneRM,
    deltaPercent,
    deltaPct: deltaPercent,
    warnings,
    status: "pending",
    submittedAt: submittedAt ?? new Date().toISOString(),
  };
}
export function upsertPendingOneRmReview(
  existing: PendingOneRmReview[],
  proposal: PendingOneRmReview,
): PendingOneRmReview[] {
  const idx = existing.findIndex(
    (r) =>
      r.id === proposal.id ||
      (r.status === "pending" && Boolean(proposal.sourceSetId) && r.sourceSetId === proposal.sourceSetId),
  );
  if (idx >= 0) {
    return existing.map((r, i) => (i === idx ? proposal : r));
  }
  return [proposal, ...existing];
}
export function cloneWorkout(workout: Workout): Workout {
  return structuredClone(workout);
}
export function cloneWorkoutFresh(workout: Workout): Workout {
  const cloned = structuredClone(workout);
  cloned.id = crypto.randomUUID();
  cloned.blocks = cloned.blocks.map((block) => {
    const blockId = crypto.randomUUID();
    return {
      ...block,
      id: blockId,
      ...(block.subExercises?.length
        ? {
            subExercises: block.subExercises.map((sub, idx) => ({
              ...sub,
              id: `${blockId}-sub-${idx + 1}`,
            })),
          }
        : {}),
    };
  });
  return cloned;
}
export function syncDayAcrossWeeks(
  days: Program["days"],
  sourceDayOffset: number,
  totalWeeks: number,
): Program["days"] {
  const safeWeeks = Math.max(1, totalWeeks);
  const srcWeek = Math.floor(sourceDayOffset / 7);
  const daySlot = sourceDayOffset % 7;
  const sourceEntries = days.filter((d) => d.day === sourceDayOffset);
  const withoutSlot = days.filter((d) => d.day % 7 !== daySlot || d.day >= safeWeeks * 7);
  const mirrored: Program["days"] = [];
  for (let w = 0; w < safeWeeks; w += 1) {
    const targetDay = w * 7 + daySlot;
    for (const src of sourceEntries) {
      mirrored.push({
        day: targetDay,
        workout: w === srcWeek ? cloneWorkout(src.workout) : cloneWorkoutFresh(src.workout),
      });
    }
  }
  return [...withoutSlot, ...mirrored].sort((a, b) => a.day - b.day);
}
export function syncWeekSlotsAcrossWeeks(
  days: Program["days"],
  sourceWeek: number,
  totalWeeks: number,
): Program["days"] {
  let next = days;
  for (let slot = 0; slot < 7; slot += 1) {
    const sourceDayOffset = sourceWeek * 7 + slot;
    if (next.some((d) => d.day === sourceDayOffset)) {
      next = syncDayAcrossWeeks(next, sourceDayOffset, totalWeeks);
    }
  }
  return next;
}
const LEGACY_LIST_STRIP_KEYS = [
  "roundInterval",
  "rounds",
  "round_count",
  "interval_seconds",
  "interval",
  "block_type",
] as const;
export function normalizeBlockType(raw: unknown): BlockType {
  if (typeof raw !== "string") return "circuit";
  const normalized = raw.trim().toLowerCase();
  if (normalized === "list") return "list";
  if (normalized === "circuit" || normalized === "superset") return "circuit";
  return "circuit";
}
export function isListBlock(block: { blockType?: unknown; block_type?: unknown }): boolean {
  return normalizeBlockType(block.blockType ?? block.block_type) === "list";
}
function stripLegacyKeysForList(rawObj: Record<string, unknown>): Block {
  const cleaned: Record<string, unknown> = { ...rawObj };
  for (const key of LEGACY_LIST_STRIP_KEYS) {
    delete cleaned[key];
  }
  cleaned["blockType"] = "list";
  return cleaned as unknown as Block;
}
export function setBlockType(block: Block, nextType: BlockType): Block {
  const normalized = normalizeBlockType(nextType);
  if (normalized === "list") {
    return stripLegacyKeysForList(block as unknown as Record<string, unknown>);
  }
  const rawObj = { ...(block as unknown as Record<string, unknown>) };
  delete rawObj["block_type"];
  rawObj["blockType"] = "circuit";
  return rawObj as unknown as Block;
}
export function normalizeBlockForRead(block: Block): Block {
  const rawObj = { ...(block as unknown as Record<string, unknown>) };
  const resolvedType = normalizeBlockType(rawObj["blockType"] ?? rawObj["block_type"]);
  if (resolvedType === "list") {
    return stripLegacyKeysForList(rawObj);
  }
  delete rawObj["block_type"];
  rawObj["blockType"] = "circuit";
  return rawObj as unknown as Block;
}
export function normalizeBlocksForRead(blocks: Block[]): Block[] {
  return blocks.map(normalizeBlockForRead);
}
export function normalizeBlocksForSave(blocks: Block[]): Block[] {
  return blocks.map((block) => normalizeBlockForRead(block));
}
export function isRestBlock(block: { kind?: string | undefined }): boolean {
  return block.kind === "rest";
}
export function isRestBlockItem(item: { kind?: string | undefined }): boolean {
  return item.kind === "rest";
}
export function blockItems(block: Block): BlockItem[] {
  if (isRestBlock(block)) return [];
  const primary: BlockItem = {
    id: block.id,
    kind: "exercise",
    exercise: block.exercise,
    percent: block.percent,
    effort: block.effort,
    sets: block.sets,
    isPrimary: true,
    subIndex: null,
    ...(block.effortMode !== undefined ? { effortMode: block.effortMode } : {}),
    ...(block.deSubType !== undefined ? { deSubType: block.deSubType } : {}),
    ...(block.eTier !== undefined ? { eTier: block.eTier } : {}),
    ...(block.fStruct !== undefined ? { fStruct: block.fStruct } : {}),
    ...(block.mTier !== undefined ? { mTier: block.mTier } : {}),
    ...(block.isUnilateral !== undefined ? { isUnilateral: block.isUnilateral } : {}),
    ...(block.implementCount !== undefined ? { implementCount: block.implementCount } : {}),
    ...(block.plyoRating !== undefined ? { plyoRating: block.plyoRating } : {}),
    ...(block.attributes !== undefined ? { attributes: [...block.attributes] } : {}),
    ...(block.side_mode !== undefined ? { side_mode: block.side_mode } : {}),
    ...(block.side_labels !== undefined
      ? { side_labels: [block.side_labels[0], block.side_labels[1]] as SideLabels }
      : {}),
    ...(block.per_side_work_sec !== undefined
      ? {
          per_side_work_sec: [
            block.per_side_work_sec[0],
            block.per_side_work_sec[1],
          ] as PerSideWorkSec,
        }
      : {}),
  };
  return [
    primary,
    ...(block.subExercises ?? []).map((sub, subIndex) => ({ ...sub, isPrimary: false, subIndex })),
  ];
}
export function normalizeSideMode(raw: unknown): SideMode {
  if (raw === "per_side" || raw === "alternating_split" || raw === "none") return raw;
  return "none";
}
export function defaultSideLabels(exerciseName: string): SideLabels {
  if (/bird\s*dog|dead\s*bug|contralateral|opposite|cross[- ]?body/i.test(exerciseName)) {
    return ["R Arm / L Leg", "L Arm / R Leg"];
  }
  return ["R", "L"];
}
export function resolveSideMode(
  item: Pick<BlockItem, "side_mode" | "isUnilateral" | "effortMode" | "attributes">,
  set?: Pick<TrainingSet, "side_mode" | "workSeconds" | "workIntervalSec" | "restIntervalSec" | "interval" | "intervalSec"> | null,
  options?: { isIntervalTracking?: boolean; isUnilateralFallback?: boolean },
): SideMode {
  const explicit = set?.side_mode ?? item.side_mode;
  if (explicit === "none" || explicit === "per_side" || explicit === "alternating_split") {
    return explicit;
  }
  const hasInterval =
    options?.isIntervalTracking ??
    Boolean(
      item.effortMode === "MP" ||
        item.attributes?.includes("interval") ||
        (set &&
          ((set.restIntervalSec ?? 0) > 0 ||
            (set.intervalSec ?? set.interval ?? 0) > 0 ||
            (set.workIntervalSec ?? set.workSeconds ?? 0) > 0)),
    );
  const unilateral = Boolean(item.isUnilateral ?? options?.isUnilateralFallback);
  if (hasInterval && unilateral) {
    return "per_side";
  }
  return "none";
}
export function resolveSideLabels(
  item: Pick<BlockItem, "exercise" | "side_labels">,
  set?: Pick<TrainingSet, "side_labels"> | null,
): SideLabels {
  const raw = set?.side_labels ?? item.side_labels;
  if (raw && raw[0]?.trim() && raw[1]?.trim()) {
    return [raw[0].trim(), raw[1].trim()];
  }
  return defaultSideLabels(item.exercise);
}
export function resolveSideWorkSeconds(
  baseWorkSec: number,
  sideMode: SideMode,
  perSideWorkSec?: PerSideWorkSec | null,
): number[] {
  const fallback = Number.isFinite(baseWorkSec) && baseWorkSec > 0 ? Math.round(baseWorkSec) : 0;
  if (sideMode === "none") return [fallback];
  const s0 =
    perSideWorkSec?.[0] !== null &&
    perSideWorkSec?.[0] !== undefined &&
    Number.isFinite(perSideWorkSec[0]) &&
    perSideWorkSec[0] > 0
      ? Math.round(perSideWorkSec[0])
      : fallback;
  const s1 =
    perSideWorkSec?.[1] !== null &&
    perSideWorkSec?.[1] !== undefined &&
    Number.isFinite(perSideWorkSec[1]) &&
    perSideWorkSec[1] > 0
      ? Math.round(perSideWorkSec[1])
      : fallback;
  return [s0, s1];
}
const CENTERED_EXERCISE_NAME_RE =
  /\b(cat[- ]?cow|cat[- ]?camel|cobra|child'?s?\s*pose|downward\s*dog|superman)\b/i;
export function isCenteredExerciseName(exerciseName: string): boolean {
  return CENTERED_EXERCISE_NAME_RE.test(exerciseName.trim());
}
export function isEligibleForBilateralSideToggle(
  item: Pick<BlockItem, "exercise" | "isUnilateral" | "side_mode">,
  savedExercise?: { isUnilateral?: boolean } | null,
): boolean {
  if (isCenteredExerciseName(item.exercise)) return false;
  return Boolean(item.isUnilateral ?? savedExercise?.isUnilateral ?? false);
}
export function toggleBlockItemSideSplit(
  block: Block,
  itemIndex: number,
  enabled: boolean,
): Block {
  if (isRestBlock(block)) return block;
  const target = blockItems(block)[itemIndex];
  if (!target || isRestBlockItem(target)) return block;
  const next = structuredClone(block);
  const apply = (obj: Pick<Block, "side_mode" | "side_labels" | "per_side_work_sec">) => {
    if (enabled) {
      obj.side_mode = "per_side";
      obj.side_labels =
        obj.side_labels && obj.side_labels[0]?.trim() && obj.side_labels[1]?.trim()
          ? [obj.side_labels[0].trim(), obj.side_labels[1].trim()]
          : ["L", "R"];
      delete obj.per_side_work_sec;
    } else {
      obj.side_mode = "none";
      delete obj.per_side_work_sec;
    }
  };
  if (target.isPrimary) {
    apply(next);
  } else if (target.subIndex !== null && next.subExercises?.[target.subIndex]) {
    apply(next.subExercises[target.subIndex]!);
  }
  return next;
}
export function blockWorkItems(block: Block): BlockItem[] {
  return blockItems(block).filter((item) => !isRestBlockItem(item));
}
export function blockRestItems(block: Block): BlockItem[] {
  return blockItems(block).filter((item) => isRestBlockItem(item));
}
export function blockInBlockRestSeconds(block: Block): number {
  return blockRestItems(block).reduce((sum, item) => sum + Math.max(0, item.restSeconds ?? 30), 0);
}
export function blockAllSets(block: Block): TrainingSet[] {
  return blockWorkItems(block).flatMap((item) => item.sets);
}
export function blockDisplayName(block: Block): string {
  if (isRestBlock(block)) return block.title?.trim() || "Rest";
  const workSubs = (block.subExercises ?? []).filter((sub) => sub.kind !== "rest");
  return workSubs.length
    ? [block.exercise, ...workSubs.map((s) => s.exercise)].join(" + ")
    : block.exercise;
}
export function blockBannerTitle(block: Block, blockIndex: number, category = "Strength"): string {
  if (isRestBlock(block)) return block.title?.trim().toUpperCase() || "REST";
  if (block.title && block.title.trim()) return block.title.trim().toUpperCase();
  return `TIER ${blockIndex + 1} ${category.toUpperCase()} BLOCK`;
}
export function reorderBlocks(blocks: Block[], fromIndex: number, toIndex: number): Block[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= blocks.length ||
    toIndex >= blocks.length
  ) {
    return blocks;
  }
  const next = [...blocks];
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return blocks;
  next.splice(toIndex, 0, moved);
  return next;
}
export function reorderBlockExercises(
  block: Block,
  fromItemIndex: number,
  toItemIndex: number,
): Block {
  const items = blockItems(block);
  if (
    fromItemIndex === toItemIndex ||
    fromItemIndex < 0 ||
    toItemIndex < 0 ||
    fromItemIndex >= items.length ||
    toItemIndex >= items.length
  ) {
    return block;
  }
  const reordered = [...items];
  const [moved] = reordered.splice(fromItemIndex, 1);
  if (!moved) return block;
  reordered.splice(toItemIndex, 0, moved);

  const primaryItem = reordered[0];
  if (!primaryItem || isRestBlockItem(primaryItem)) return block;
  const remainingSubs: SubExercise[] = reordered.slice(1).map((item, idx) => ({
    id: item.isPrimary ? `${block.id}-sub-promoted-${idx}` : item.id,
    exercise: item.exercise,
    percent: item.percent,
    effort: item.effort,
    sets: structuredClone(item.sets),
    ...(item.kind !== undefined ? { kind: item.kind } : {}),
    ...(item.restSeconds !== undefined ? { restSeconds: item.restSeconds } : {}),
    ...(item.effortMode !== undefined ? { effortMode: item.effortMode } : {}),
    ...(item.deSubType !== undefined ? { deSubType: item.deSubType } : {}),
    ...(item.eTier !== undefined ? { eTier: item.eTier } : {}),
    ...(item.fStruct !== undefined ? { fStruct: item.fStruct } : {}),
    ...(item.mTier !== undefined ? { mTier: item.mTier } : {}),
    ...(item.isUnilateral !== undefined ? { isUnilateral: item.isUnilateral } : {}),
    ...(item.implementCount !== undefined ? { implementCount: item.implementCount } : {}),
    ...(item.plyoRating !== undefined ? { plyoRating: item.plyoRating } : {}),
    ...(item.attributes !== undefined ? { attributes: [...item.attributes] } : {}),
    ...copySideFields(item),
  }));

  const next: Block = {
    id: block.id,
    exercise: primaryItem.exercise,
    percent: primaryItem.percent,
    effort: primaryItem.effort,
    sets: structuredClone(primaryItem.sets),
    ...(block.blockType !== undefined ? { blockType: normalizeBlockType(block.blockType) } : {}),
    ...(block.kind !== undefined ? { kind: block.kind } : {}),
    ...(block.restSeconds !== undefined ? { restSeconds: block.restSeconds } : {}),
    ...(block.title !== undefined ? { title: block.title } : {}),
    ...(block.roundInterval !== undefined ? { roundInterval: block.roundInterval } : {}),
    ...(block.restAfterSeconds !== undefined ? { restAfterSeconds: block.restAfterSeconds } : {}),
    ...(block.timerEnabled !== undefined ? { timerEnabled: block.timerEnabled } : {}),
    ...(primaryItem.effortMode !== undefined ? { effortMode: primaryItem.effortMode } : {}),
    ...(primaryItem.deSubType !== undefined ? { deSubType: primaryItem.deSubType } : {}),
    ...(primaryItem.eTier !== undefined ? { eTier: primaryItem.eTier } : {}),
    ...(primaryItem.fStruct !== undefined ? { fStruct: primaryItem.fStruct } : {}),
    ...(primaryItem.mTier !== undefined ? { mTier: primaryItem.mTier } : {}),
    ...(primaryItem.isUnilateral !== undefined ? { isUnilateral: primaryItem.isUnilateral } : {}),
    ...(primaryItem.implementCount !== undefined
      ? { implementCount: primaryItem.implementCount }
      : {}),
    ...(primaryItem.plyoRating !== undefined ? { plyoRating: primaryItem.plyoRating } : {}),
    ...(primaryItem.attributes !== undefined ? { attributes: [...primaryItem.attributes] } : {}),
    ...copySideFields(primaryItem),
    ...(remainingSubs.length > 0 ? { subExercises: remainingSubs } : {}),
  };
  return next;
}
export function moveWorkoutBlock(
  blocks: Block[],
  fromIndex: number,
  targetSlotIndex: number,
): Block[] {
  if (fromIndex < 0 || fromIndex >= blocks.length) return blocks;
  const clampedSlot = Math.max(0, Math.min(blocks.length, targetSlotIndex));
  if (clampedSlot === fromIndex || clampedSlot === fromIndex + 1) return blocks;
  const next = [...blocks];
  const [moved] = next.splice(fromIndex, 1);
  if (!moved) return blocks;
  const insertAt = clampedSlot > fromIndex ? clampedSlot - 1 : clampedSlot;
  next.splice(insertAt, 0, moved);
  return next;
}
function copySideFields(
  source: Pick<BlockItem, "side_mode" | "side_labels" | "per_side_work_sec">,
) {
  return {
    ...(source.side_mode !== undefined ? { side_mode: source.side_mode } : {}),
    ...(source.side_labels !== undefined
      ? { side_labels: [source.side_labels[0], source.side_labels[1]] as SideLabels }
      : {}),
    ...(source.per_side_work_sec !== undefined
      ? {
          per_side_work_sec: [
            source.per_side_work_sec[0],
            source.per_side_work_sec[1],
          ] as PerSideWorkSec,
        }
      : {}),
  };
}
function blockItemToSubExercise(item: BlockItem, fallbackId: string): SubExercise {
  return {
    id: item.isPrimary ? fallbackId : item.id,
    exercise: item.exercise,
    percent: item.percent,
    effort: item.effort,
    sets: structuredClone(item.sets),
    ...(item.kind !== undefined ? { kind: item.kind } : {}),
    ...(item.restSeconds !== undefined ? { restSeconds: item.restSeconds } : {}),
    ...(item.effortMode !== undefined ? { effortMode: item.effortMode } : {}),
    ...(item.deSubType !== undefined ? { deSubType: item.deSubType } : {}),
    ...(item.eTier !== undefined ? { eTier: item.eTier } : {}),
    ...(item.fStruct !== undefined ? { fStruct: item.fStruct } : {}),
    ...(item.mTier !== undefined ? { mTier: item.mTier } : {}),
    ...(item.isUnilateral !== undefined ? { isUnilateral: item.isUnilateral } : {}),
    ...(item.implementCount !== undefined ? { implementCount: item.implementCount } : {}),
    ...(item.plyoRating !== undefined ? { plyoRating: item.plyoRating } : {}),
    ...(item.attributes !== undefined ? { attributes: [...item.attributes] } : {}),
    ...copySideFields(item),
  };
}
function rebuildBlockFromItems(template: Block, items: BlockItem[]): Block | null {
  if (items.length === 0) return null;
  const primaryIdx = items.findIndex((it) => !isRestBlockItem(it));
  if (primaryIdx === -1) {
    const firstRest = items[0]!;
    return newRestBlock(firstRest.restSeconds ?? 30, "Rest");
  }
  const ordered =
    primaryIdx === 0
      ? items
      : [items[primaryIdx]!, ...items.filter((_, idx) => idx !== primaryIdx)];
  const primary = ordered[0]!;
  const subs = ordered
    .slice(1)
    .map((it) =>
      blockItemToSubExercise(it, `${template.id}-sub-${crypto.randomUUID().slice(0, 6)}`),
    );
  const next: Block = {
    id: template.id,
    exercise: primary.exercise,
    percent: primary.percent,
    effort: primary.effort,
    sets: structuredClone(primary.sets),
    ...(template.blockType !== undefined
      ? { blockType: normalizeBlockType(template.blockType) }
      : {}),
    ...(template.kind !== undefined ? { kind: template.kind } : {}),
    ...(template.restSeconds !== undefined ? { restSeconds: template.restSeconds } : {}),
    ...(template.title !== undefined ? { title: template.title } : {}),
    ...(template.roundInterval !== undefined ? { roundInterval: template.roundInterval } : {}),
    ...(template.restAfterSeconds !== undefined
      ? { restAfterSeconds: template.restAfterSeconds }
      : {}),
    ...(template.timerEnabled !== undefined ? { timerEnabled: template.timerEnabled } : {}),
    ...(primary.effortMode !== undefined ? { effortMode: primary.effortMode } : {}),
    ...(primary.deSubType !== undefined ? { deSubType: primary.deSubType } : {}),
    ...(primary.eTier !== undefined ? { eTier: primary.eTier } : {}),
    ...(primary.fStruct !== undefined ? { fStruct: primary.fStruct } : {}),
    ...(primary.mTier !== undefined ? { mTier: primary.mTier } : {}),
    ...(primary.isUnilateral !== undefined ? { isUnilateral: primary.isUnilateral } : {}),
    ...(primary.implementCount !== undefined ? { implementCount: primary.implementCount } : {}),
    ...(primary.plyoRating !== undefined ? { plyoRating: primary.plyoRating } : {}),
    ...(primary.attributes !== undefined ? { attributes: [...primary.attributes] } : {}),
    ...copySideFields(primary),
    ...(subs.length > 0 ? { subExercises: subs } : {}),
  };
  return next;
}
export function extractBlockItem(
  block: Block,
  itemIndex: number,
): { extracted: BlockItem; remainingBlock: Block | null } | null {
  const items = blockItems(block);
  const extracted = items[itemIndex];
  if (!extracted) return null;
  const remaining = items.filter((_, idx) => idx !== itemIndex);
  return {
    extracted: structuredClone(extracted),
    remainingBlock: rebuildBlockFromItems(block, remaining),
  };
}
export function insertBlockItem(block: Block, item: BlockItem, insertIndex?: number): Block {
  if (isRestBlock(block)) return block;
  const existing = blockItems(block);
  const safeIdx =
    insertIndex === undefined
      ? existing.length
      : Math.max(0, Math.min(existing.length, insertIndex));
  const targetIdx = isRestBlockItem(item) && safeIdx === 0 ? Math.min(1, existing.length) : safeIdx;
  const clonedItem: BlockItem = {
    ...structuredClone(item),
    id: item.isPrimary ? `${block.id}-item-${crypto.randomUUID().slice(0, 6)}` : item.id,
    isPrimary: false,
    subIndex: null,
  };
  const nextItems = [...existing];
  nextItems.splice(targetIdx, 0, clonedItem);
  return rebuildBlockFromItems(block, nextItems) ?? block;
}
export function createStandaloneBlockFromItem(
  item: BlockItem,
  sourceRoundInterval: number | null = null,
): Block {
  if (isRestBlockItem(item)) {
    return newRestBlock(item.restSeconds ?? 30, "Rest");
  }
  const clonedSets = structuredClone(item.sets).map((s) => ({
    ...s,
    done: false,
  }));
  return {
    id: crypto.randomUUID(),
    kind: "work",
    title: item.exercise,
    exercise: item.exercise,
    percent: item.percent,
    effort: item.effort,
    ...(sourceRoundInterval !== null ? { roundInterval: sourceRoundInterval } : {}),
    sets: clonedSets,
    ...(item.effortMode !== undefined ? { effortMode: item.effortMode } : {}),
    ...(item.deSubType !== undefined ? { deSubType: item.deSubType } : {}),
    ...(item.eTier !== undefined ? { eTier: item.eTier } : {}),
    ...(item.fStruct !== undefined ? { fStruct: item.fStruct } : {}),
    ...(item.mTier !== undefined ? { mTier: item.mTier } : {}),
    ...(item.isUnilateral !== undefined ? { isUnilateral: item.isUnilateral } : {}),
    ...(item.implementCount !== undefined ? { implementCount: item.implementCount } : {}),
    ...(item.plyoRating !== undefined ? { plyoRating: item.plyoRating } : {}),
    ...(item.attributes !== undefined ? { attributes: [...item.attributes] } : {}),
    ...copySideFields(item),
  };
}
export type MoveExerciseTarget =
  | { kind: "in-block"; blockIndex: number; insertItemIndex?: number | undefined }
  | { kind: "standalone"; insertBlockIndex: number };
export function moveExerciseWithinWorkout(
  blocks: Block[],
  sourceBlockIndex: number,
  sourceItemIndex: number,
  target: MoveExerciseTarget,
): Block[] {
  const sourceBlock = blocks[sourceBlockIndex];
  if (!sourceBlock || isRestBlock(sourceBlock)) return blocks;
  const sourceItems = blockItems(sourceBlock);
  if (sourceItemIndex < 0 || sourceItemIndex >= sourceItems.length) return blocks;

  if (target.kind === "in-block") {
    if (target.blockIndex === sourceBlockIndex) {
      const targetSlot =
        target.insertItemIndex === undefined
          ? sourceItems.length
          : Math.max(0, Math.min(sourceItems.length, target.insertItemIndex));
      if (targetSlot === sourceItemIndex || targetSlot === sourceItemIndex + 1) {
        return blocks;
      }
      const adjustedTo = targetSlot > sourceItemIndex ? targetSlot - 1 : targetSlot;
      return blocks.map((b, idx) =>
        idx === sourceBlockIndex ? reorderBlockExercises(b, sourceItemIndex, adjustedTo) : b,
      );
    }

    const destBlock = blocks[target.blockIndex];
    if (!destBlock || isRestBlock(destBlock)) return blocks;
    const extraction = extractBlockItem(sourceBlock, sourceItemIndex);
    if (!extraction) return blocks;

    const updatedDest = insertBlockItem(destBlock, extraction.extracted, target.insertItemIndex);
    const next: Block[] = [];
    blocks.forEach((b, idx) => {
      if (idx === sourceBlockIndex) {
        if (extraction.remainingBlock) next.push(extraction.remainingBlock);
      } else if (idx === target.blockIndex) {
        next.push(updatedDest);
      } else {
        next.push(b);
      }
    });
    return next;
  }

  // target.kind === 'standalone'
  const clampedBlockSlot = Math.max(0, Math.min(blocks.length, target.insertBlockIndex));
  if (
    sourceItems.length <= 1 &&
    (clampedBlockSlot === sourceBlockIndex || clampedBlockSlot === sourceBlockIndex + 1)
  ) {
    return blocks;
  }
  const extraction = extractBlockItem(sourceBlock, sourceItemIndex);
  if (!extraction) return blocks;
  const standaloneBlock = createStandaloneBlockFromItem(
    extraction.extracted,
    sourceBlock.roundInterval ?? null,
  );

  if (!extraction.remainingBlock) {
    const withoutSource = blocks.filter((_, idx) => idx !== sourceBlockIndex);
    const insertAt = clampedBlockSlot > sourceBlockIndex ? clampedBlockSlot - 1 : clampedBlockSlot;
    withoutSource.splice(insertAt, 0, standaloneBlock);
    return withoutSource;
  }

  const next = blocks.map((b, idx) => (idx === sourceBlockIndex ? extraction.remainingBlock! : b));
  next.splice(clampedBlockSlot, 0, standaloneBlock);
  return next;
}
export function resizeBlockRounds(block: Block, targetRounds: number): Block {
  if (isRestBlock(block)) return block;
  const safeRounds = Math.max(1, Math.min(20, Math.round(targetRounds)));
  const cleanCopiedSet = (source: TrainingSet): TrainingSet => {
    const cloned = structuredClone(source);
    cloned.done = false;
    delete cloned.testMode;
    delete cloned.isTestSet;
    delete cloned.actualRestSeconds;
    delete cloned.pausedSeconds;
    delete cloned.addedSeconds;
    return cloned;
  };
  const resizeSetList = (
    existing: TrainingSet[],
    fallbackPercent: number | null,
  ): TrainingSet[] => {
    if (existing.length === safeRounds) return existing;
    if (existing.length > safeRounds) return structuredClone(existing.slice(0, safeRounds));
    const tail = existing.at(-1) ?? {
      reps: 8,
      weight: null,
      weightSource: null,
      done: false,
      interval: 0,
      workSeconds: 0,
      percent: fallbackPercent,
    };
    return [
      ...structuredClone(existing),
      ...Array.from({ length: safeRounds - existing.length }, () => cleanCopiedSet(tail)),
    ];
  };
  return {
    ...block,
    sets: resizeSetList(block.sets, block.percent),
    ...(block.subExercises?.length
      ? {
          subExercises: block.subExercises.map((sub) =>
            sub.kind === "rest"
              ? sub
              : {
                  ...sub,
                  sets: resizeSetList(sub.sets, sub.percent),
                },
          ),
        }
      : {}),
  };
}
export function appendBlockItemSet(block: Block, itemIndex: number): Block {
  if (isRestBlock(block)) return block;
  const cloneTrailing = (sets: TrainingSet[]): TrainingSet[] => {
    const source = sets.at(-1) ?? {
      reps: 8,
      weight: null,
      weightSource: null,
      done: false,
      interval: 60,
      workSeconds: 0,
    };
    const cloned = structuredClone(source);
    cloned.done = false;
    delete cloned.testMode;
    delete cloned.isTestSet;
    delete cloned.actualRestSeconds;
    delete cloned.pausedSeconds;
    delete cloned.addedSeconds;
    return [...sets, cloned];
  };
  if (itemIndex === 0) {
    return { ...block, sets: cloneTrailing(block.sets) };
  }
  const subIdx = itemIndex - 1;
  const target = block.subExercises?.[subIdx];
  if (!target || isRestBlockItem(target)) return block;
  return {
    ...block,
    subExercises: block.subExercises!.map((sub, idx) =>
      idx === subIdx ? { ...sub, sets: cloneTrailing(sub.sets) } : sub,
    ),
  };
}
export function removeBlockItemSet(block: Block, itemIndex: number, setIndex: number): Block {
  if (isRestBlock(block)) return block;
  if (itemIndex === 0) {
    if (block.sets.length <= 1) return block;
    return { ...block, sets: block.sets.filter((_, idx) => idx !== setIndex) };
  }
  const subIdx = itemIndex - 1;
  const target = block.subExercises?.[subIdx];
  if (!target || isRestBlockItem(target) || target.sets.length <= 1) return block;
  return {
    ...block,
    subExercises: block.subExercises!.map((sub, idx) =>
      idx === subIdx ? { ...sub, sets: sub.sets.filter((_, sIdx) => sIdx !== setIndex) } : sub,
    ),
  };
}
export function parseClockSeconds(raw: string): number | null {
  const clean = raw.trim().toLowerCase();
  if (!clean) return 0;
  if (/^\d+\s*s?$/.test(clean)) {
    return Math.max(0, Math.round(Number(clean.replace(/s$/, "").trim())));
  }
  const parts = clean.split(":");
  if (parts.length === 2) {
    const mins = Number(parts[0]);
    const secs = Number(parts[1]);
    if (!Number.isFinite(mins) || !Number.isFinite(secs) || mins < 0 || secs < 0 || secs >= 60) {
      return null;
    }
    return Math.round(mins * 60 + secs);
  }
  if (parts.length === 3) {
    const hrs = Number(parts[0]);
    const mins = Number(parts[1]);
    const secs = Number(parts[2]);
    if (
      !Number.isFinite(hrs) ||
      !Number.isFinite(mins) ||
      !Number.isFinite(secs) ||
      hrs < 0 ||
      mins < 0 ||
      mins >= 60 ||
      secs < 0 ||
      secs >= 60
    ) {
      return null;
    }
    return Math.round(hrs * 3600 + mins * 60 + secs);
  }
  return null;
}
export function removeBlockItem(block: Block, itemIndex: number): Block | null {
  const extraction = extractBlockItem(block, itemIndex);
  return extraction ? extraction.remainingBlock : block;
}
export function updateBlockItemSet(
  block: Block,
  itemIndex: number,
  setIndex: number,
  patch: {
    weightText?: string;
    percentText?: string;
    externalWeightText?: string;
    reps?: number;
    workSeconds?: number;
    intervalSeconds?: number;
    restIntervalSeconds?: number;
    rir?: number;
    clearRir?: boolean;
    testMode?: SetTestMode;
    isTestSet?: boolean;
    athleteMax?: number | null;
  },
): Block {
  if (isRestBlock(block)) return block;
  const items = blockItems(block);
  const target = items[itemIndex];
  if (!target || isRestBlockItem(target) || setIndex < 0 || setIndex >= target.sets.length) {
    return block;
  }

  let nextPercent = target.percent;
  const shouldRecalcAutoRir =
    patch.percentText !== undefined ||
    patch.weightText !== undefined ||
    patch.externalWeightText !== undefined ||
    patch.reps !== undefined;
  const nextSets = target.sets.map((s, idx) => {
    if (idx !== setIndex) return s;
    const updated: TrainingSet = { ...s };
    if (patch.reps !== undefined && Number.isFinite(patch.reps)) {
      updated.reps = Math.max(0, Math.round(patch.reps));
    }
    if (patch.workSeconds !== undefined && Number.isFinite(patch.workSeconds)) {
      const nextWork = Math.max(0, Math.round(patch.workSeconds));
      updated.workSeconds = nextWork;
      if (nextWork > 0) {
        updated.workIntervalSec = nextWork;
        if (updated.restIntervalSec && updated.restIntervalSec > 0) {
          updated.intervalSec = nextWork + updated.restIntervalSec;
          updated.interval = updated.intervalSec;
        }
      } else {
        delete updated.workIntervalSec;
      }
      if (patch.reps === undefined && !target.attributes?.includes("reps")) {
        updated.reps = 1;
      }
    }
    if (patch.intervalSeconds !== undefined && Number.isFinite(patch.intervalSeconds)) {
      const nextInt = Math.max(0, Math.round(patch.intervalSeconds));
      updated.interval = nextInt;
      if (nextInt > 0) updated.intervalSec = nextInt;
      else delete updated.intervalSec;
    }
    if (patch.restIntervalSeconds !== undefined && Number.isFinite(patch.restIntervalSeconds)) {
      const nextRest = Math.max(0, Math.round(patch.restIntervalSeconds));
      updated.restIntervalSec = nextRest;
      const activeWork = updated.workIntervalSec ?? updated.workSeconds ?? 0;
      if (activeWork > 0 && nextRest > 0) {
        updated.workIntervalSec = activeWork;
        updated.intervalSec = activeWork + nextRest;
        updated.interval = updated.intervalSec;
      }
    }
    if (patch.clearRir) {
      delete updated.rir;
      delete updated.rirManual;
    } else if (patch.rir !== undefined && Number.isFinite(patch.rir)) {
      updated.rir = Math.max(0, Math.min(6, Math.round(patch.rir * 2) / 2));
      updated.rirManual = true;
    }
    if (patch.testMode !== undefined) {
      if (patch.testMode === "none") {
        delete updated.testMode;
        delete updated.isTestSet;
      } else {
        updated.testMode = patch.testMode;
        updated.isTestSet = true;
      }
    } else if (patch.isTestSet !== undefined) {
      if (patch.isTestSet) {
        updated.testMode = "rep_max";
        updated.isTestSet = true;
      } else {
        delete updated.testMode;
        delete updated.isTestSet;
      }
    }
    if (patch.percentText !== undefined) {
      const raw = patch.percentText.trim().toLowerCase();
      if (!raw || raw === "open" || raw === "-" || raw === "none") {
        updated.percent = null;
      } else {
        const match = raw.match(/^(\d+(?:\.\d+)?)\s*%?$/);
        if (match) {
          const val = Number(match[1]);
          if (Number.isFinite(val)) {
            updated.percent = Math.max(1, Math.min(150, val));
            if (updated.weightSource !== "manual") {
              updated.weight = null;
              updated.weightSource = null;
            }
          }
        }
      }
    }
    if (patch.externalWeightText !== undefined) {
      const raw = patch.externalWeightText.trim().toLowerCase();
      if (!raw || raw === "open" || raw === "-" || raw === "none") {
        updated.weight = null;
        updated.weightSource = null;
      } else {
        const extMatch = raw.match(/^(\d+(?:\.\d+)?)\s*(lb|lbs|kg)?$/i);
        if (extMatch) {
          const val = Number(extMatch[1]);
          if (Number.isFinite(val)) {
            const rawUnit = extMatch[2]?.toLowerCase();
            const unit: "lb" | "kg" =
              rawUnit === "kg" ? "kg" : rawUnit?.startsWith("lb") ? "lb" : (s.externalUnit ?? "lb");
            updated.weight = Math.max(0, val);
            updated.weightSource = updated.weight > 0 ? "manual" : null;
            updated.externalUnit = unit;
          }
        }
      }
    }
    if (patch.weightText !== undefined) {
      const raw = patch.weightText.trim();
      const lower = raw.toLowerCase();
      if (!raw || lower === "open" || lower === "-") {
        updated.weight = null;
        updated.weightSource = null;
        updated.percent = null;
      } else {
        const pctMatch = raw.match(/^(\d+(?:\.\d+)?)\s*%$/);
        const extMatch = raw.match(/^(\d+(?:\.\d+)?)\s*(lb|lbs|kg)$/i);
        const plainMatch = raw.match(/^(\d+(?:\.\d+)?)$/);
        const currentEffectivePct = s.percent !== undefined ? s.percent : target.percent;
        const currentlyPercentMode =
          target.attributes?.includes("percent") ||
          (!target.attributes?.includes("weight") && currentEffectivePct !== null);

        if (pctMatch || (plainMatch && currentlyPercentMode)) {
          const val = Number((pctMatch ?? plainMatch)![1]);
          if (Number.isFinite(val)) {
            updated.percent = Math.max(1, Math.min(150, val));
            updated.weight = null;
            updated.weightSource = null;
          }
        } else if (extMatch || plainMatch) {
          const val = Number((extMatch ?? plainMatch)![1]);
          if (Number.isFinite(val)) {
            const rawUnit = extMatch?.[2]?.toLowerCase();
            const unit: "lb" | "kg" =
              rawUnit === "kg" ? "kg" : rawUnit?.startsWith("lb") ? "lb" : (s.externalUnit ?? "lb");
            updated.weight = Math.max(0, val);
            updated.weightSource = updated.weight > 0 ? "manual" : null;
            updated.externalUnit = unit;
            updated.percent = null;
          }
        }
      }
    }
    return updated;
  });

  if (patch.weightText !== undefined || patch.percentText !== undefined) {
    const pctValues = nextSets
      .map((s) => (s.percent !== undefined ? s.percent : target.percent))
      .filter((p): p is number => p !== null && Number.isFinite(p));
    nextPercent = pctValues.length > 0 ? Math.max(...pctValues) : null;
  }

  const effEffortMode: BuilderEffortMode =
    target.effortMode ?? effortLabelToMode(target.effort).effortMode;
  const finalSets = shouldRecalcAutoRir
    ? nextSets.map((s, idx) => {
        if (isSetRirManual(s) || (patch.clearRir && idx === setIndex)) return s;
        if (s.rir === undefined) return s;
        return {
          ...s,
          rir: resolveAutoProjectedRir(s, effEffortMode, nextPercent, idx, patch.athleteMax),
          rirManual: false,
        };
      })
    : nextSets;

  if (target.isPrimary) {
    return {
      ...block,
      percent: nextPercent,
      sets: finalSets,
    };
  }
  if (target.subIndex !== null && block.subExercises?.[target.subIndex]) {
    return {
      ...block,
      subExercises: block.subExercises.map((sub, sIdx) =>
        sIdx === target.subIndex
          ? {
              ...sub,
              percent: nextPercent,
              sets: finalSets,
            }
          : sub,
      ),
    };
  }
  return block;
}
export function instantiateSavedBlock(saved: SavedBlock): Block {
  const cloned = structuredClone(saved.block);
  const blockId = crypto.randomUUID();
  cloned.id = blockId;
  if (!cloned.title?.trim()) cloned.title = saved.name;
  cloned.sets = cloned.sets.map((s) => ({
    ...s,
    done: false,
    ...(s.weightSource === "1rm" ? { weight: null, weightSource: null } : {}),
  }));
  if (cloned.subExercises?.length) {
    cloned.subExercises = cloned.subExercises.map((sub, idx) => ({
      ...sub,
      id: `${blockId}-sub-${idx + 1}`,
      sets: sub.sets.map((s) => ({
        ...s,
        done: false,
        ...(s.weightSource === "1rm" ? { weight: null, weightSource: null } : {}),
      })),
    }));
  }
  return cloned;
}
export function createSavedBlockTemplate(
  block: Block,
  name: string,
  category = "Strength",
  tags?: string[],
): SavedBlock {
  const cleanName = name.trim() || block.title?.trim() || block.exercise;
  const cloned = normalizeBlockForRead(structuredClone(block));
  const templateBlockId = `sb-block-${crypto.randomUUID().slice(0, 8)}`;
  cloned.id = templateBlockId;
  cloned.title = cleanName;
  const cleanSet = (set: TrainingSet): TrainingSet => {
    const { actualRestSeconds: _a, pausedSeconds: _p, addedSeconds: _add, ...rest } = set;
    return {
      ...rest,
      done: false,
      ...(set.weightSource === "1rm" ? { weight: null, weightSource: null } : {}),
    };
  };
  cloned.sets = cloned.sets.map(cleanSet);
  if (cloned.subExercises?.length) {
    cloned.subExercises = cloned.subExercises.map((sub, idx) => ({
      ...sub,
      id: `${templateBlockId}-sub-${idx + 1}`,
      sets: sub.sets.map(cleanSet),
    }));
  }
  return {
    id: `sb-${crypto.randomUUID().slice(0, 8)}`,
    name: cleanName,
    category: category.trim() || "Strength",
    ...(tags && tags.length > 0 ? { tags } : {}),
    block: cloned,
  };
}
export const SAVED_BLOCKS_STORAGE_KEY = "reps_icu_saved_blocks_v1";
export function duplicateSavedBlockTemplate(
  source: SavedBlock,
  existing: SavedBlock[] = [],
): SavedBlock {
  const existingNames = new Set(existing.map((b) => b.name.trim().toLowerCase()));
  let candidateName = `${source.name.trim() || "Block"} (Copy)`;
  let n = 2;
  while (existingNames.has(candidateName.toLowerCase())) {
    candidateName = `${source.name.trim() || "Block"} (Copy ${n})`;
    n += 1;
  }
  return createSavedBlockTemplate(
    source.block,
    candidateName,
    source.category,
    source.tags ? [...source.tags] : undefined,
  );
}
export function loadPersistedSavedBlocks(
  storageKey = SAVED_BLOCKS_STORAGE_KEY,
): SavedBlock[] | null {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((item): item is SavedBlock =>
      Boolean(
        item &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.name === "string" &&
        item.block &&
        typeof item.block === "object",
      ),
    );
  } catch {
    return null;
  }
}
export const PENDING_1RM_REVIEWS_STORAGE_KEY = "reps_icu_pending_1rm_reviews_v1";
export function loadPersistedPendingOneRmReviews(
  storageKey = PENDING_1RM_REVIEWS_STORAGE_KEY,
): PendingOneRmReview[] | null {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter((item): item is PendingOneRmReview =>
      Boolean(
        item &&
        typeof item === "object" &&
        typeof item.id === "string" &&
        typeof item.athleteId === "string" &&
        typeof item.exercise === "string" &&
        typeof item.proposedOneRM === "number",
      ),
    );
  } catch {
    return null;
  }
}
export function savePersistedPendingOneRmReviews(
  reviews: PendingOneRmReview[],
  storageKey = PENDING_1RM_REVIEWS_STORAGE_KEY,
): void {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(reviews));
  } catch {
    // Ignore storage quota or private browsing errors cleanly
  }
}
export function savePersistedSavedBlocks(
  blocks: SavedBlock[],
  storageKey = SAVED_BLOCKS_STORAGE_KEY,
): void {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return;
  }
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(blocks));
  } catch {
    // Ignore storage quota or private browsing errors cleanly
  }
}
export type ExerciseInputMode = "weight-reps" | "time" | "reps";
export type AthleteInputMode = "weight-reps" | "time" | "interval" | "reps";
export type AthleteDisplayColumns = {
  inputMode: AthleteInputMode;
  showWeightColumn: boolean;
  primaryLabel: "Time" | "Interval" | "Reps";
  primaryUnit: "s" | "";
};
export function exerciseInputMode(item: {
  exercise: string;
  effort: string;
  effortMode?: string | undefined;
  percent: number | null;
}): ExerciseInputMode {
  if (
    item.percent === null &&
    (item.effortMode === "MP" ||
      /\b(mobility|time|stretch|hold|duration|movement\s*prep)\b/i.test(item.effort) ||
      /\b(stretch|windmill|plank|hold)\b/i.test(item.exercise))
  ) {
    return "time";
  }
  if (item.percent === null && /\b(contacts|plyo)\b/i.test(item.effort)) {
    return "reps";
  }
  return "weight-reps";
}
export function resolveAthleteDisplayColumns(
  item: BlockItem,
  savedExercise?: Exercise | null,
  coachOverride?: CoachExerciseAttributeToken[] | null,
): AthleteDisplayColumns {
  const hasExplicitItemAttrs = Boolean(item.attributes && item.attributes.length > 0);
  const isMpExercise =
    item.effortMode === "MP" ||
    savedExercise?.defaultEffort === "Movement Prep (MP)";
  const hasOverrideOrBankAttrs = Boolean(
    !hasExplicitItemAttrs &&
      savedExercise &&
      ((coachOverride && coachOverride.length > 0) ||
        (savedExercise.defaultAttributes && savedExercise.defaultAttributes.length > 0) ||
        isMpExercise),
  );
  const hasIntervalOnlySets =
    item.sets.length > 0 &&
    item.sets.every((s) => (s.intervalSec ?? s.interval ?? 0) > 0 && !(s.workSeconds > 0));
  const hasAnyWeightValue =
    item.percent !== null ||
    item.sets.some((s) => (s.weight !== null && s.weight !== undefined) || s.externalUnit !== undefined);

  if (hasExplicitItemAttrs) {
    const attrs = item.attributes!;
    const hasWeightOrPct = attrs.includes("weight") || attrs.includes("percent");
    const hasReps = attrs.includes("reps");
    const hasTime = attrs.includes("time");
    const hasInterval = attrs.includes("interval");
    if (!hasReps && hasInterval && !hasTime) {
      return {
        inputMode: "interval",
        showWeightColumn: hasWeightOrPct,
        primaryLabel: "Interval",
        primaryUnit: "s",
      };
    }
    if (!hasReps && hasTime) {
      return {
        inputMode: "time",
        showWeightColumn: hasWeightOrPct,
        primaryLabel: "Time",
        primaryUnit: "s",
      };
    }
    if (hasWeightOrPct) {
      return {
        inputMode: "weight-reps",
        showWeightColumn: true,
        primaryLabel: "Reps",
        primaryUnit: "",
      };
    }
    return {
      inputMode: "reps",
      showWeightColumn: false,
      primaryLabel: "Reps",
      primaryUnit: "",
    };
  }

  if (hasOverrideOrBankAttrs && savedExercise) {
    const defAttrs = resolveEffectiveDefaultAttributes(savedExercise, coachOverride);
    const hasWeightOrPct = defAttrs.includes("weight") || defAttrs.includes("pct_1rm");
    const hasReps = defAttrs.includes("reps");
    const hasTime = defAttrs.includes("distance_or_time");
    const hasInterval = defAttrs.includes("interval");
    if (!hasReps && !hasWeightOrPct && hasInterval && (!hasTime || hasIntervalOnlySets)) {
      return {
        inputMode: "interval",
        showWeightColumn: false,
        primaryLabel: "Interval",
        primaryUnit: "s",
      };
    }
    if (!hasReps && !hasWeightOrPct && hasTime) {
      return hasIntervalOnlySets
        ? {
            inputMode: "interval",
            showWeightColumn: false,
            primaryLabel: "Interval",
            primaryUnit: "s",
          }
        : {
            inputMode: "time",
            showWeightColumn: false,
            primaryLabel: "Time",
            primaryUnit: "s",
          };
    }
    if (hasWeightOrPct) {
      return {
        inputMode: "weight-reps",
        showWeightColumn: true,
        primaryLabel: "Reps",
        primaryUnit: "",
      };
    }
    return {
      inputMode: "reps",
      showWeightColumn: false,
      primaryLabel: "Reps",
      primaryUnit: "",
    };
  }

  const fallbackMode = exerciseInputMode(item);
  if (
    hasIntervalOnlySets &&
    !hasAnyWeightValue &&
    (fallbackMode === "time" || item.effortMode === "MP" || !exerciseRequiresWeight(item, savedExercise))
  ) {
    return {
      inputMode: "interval",
      showWeightColumn: false,
      primaryLabel: "Interval",
      primaryUnit: "s",
    };
  }

  if (fallbackMode === "time") {
    return {
      inputMode: "time",
      showWeightColumn: hasAnyWeightValue || exerciseRequiresWeight(item, savedExercise),
      primaryLabel: "Time",
      primaryUnit: "s",
    };
  }

  if (fallbackMode === "weight-reps" || exerciseRequiresWeight(item, savedExercise)) {
    return {
      inputMode: "weight-reps",
      showWeightColumn: true,
      primaryLabel: "Reps",
      primaryUnit: "",
    };
  }

  return {
    inputMode: "reps",
    showWeightColumn: false,
    primaryLabel: "Reps",
    primaryUnit: "",
  };
}
export function applyAthleteWeights(
  workout: Workout,
  athlete: Athlete,
  resetDone = false,
): Workout {
  const clone = cloneWorkout(workout);
  clone.blocks.forEach((block) => {
    blockItems(block).forEach((item) => {
      const max = exerciseMax(athlete.maxes, item.exercise);
      item.sets.forEach((set) => {
        if (resetDone) {
          set.done = false;
          delete set.actualRestSeconds;
          delete set.pausedSeconds;
          delete set.addedSeconds;
        }
        const effectivePercent = set.percent !== undefined ? set.percent : item.percent;
        if (effectivePercent !== null) {
          const computed = workingWeight(effectivePercent, max, athlete.roundingIncrement);
          set.weight = computed;
          set.weightSource = computed !== null ? "1rm" : null;
        } else {
          set.weightSource = set.weight !== null ? "manual" : null;
        }
      });
    });
  });
  return clone;
}
export function assignProgram(
  program: Program,
  athlete: Athlete,
  start: string,
  deterministicPrefix?: string,
  dayMapping?: Record<number, number>,
): Scheduled[] {
  const blockLength = normalizeBlockLength(program.blockLength);
  return program.days
    .map(({ day, workout }, idx) => {
      const weekIndex = Math.floor(day / 7);
      const daySlot = day % 7;
      const mappedSlot = dayMapping && daySlot in dayMapping ? dayMapping[daySlot]! : daySlot;
      const clampedSlot = Math.max(0, Math.min(6, Math.round(mappedSlot)));
      const mappedDay = weekIndex * 7 + clampedSlot;
      const clone = applyAthleteWeights(workout, athlete, true);
      return {
        ...clone,
        id: deterministicPrefix
          ? `${deterministicPrefix}-${program.id}-${athlete.id}-${mappedDay}-${idx}`
          : crypto.randomUUID(),
        athleteId: athlete.id,
        date: format(addDays(parseISO(start), mappedDay), "yyyy-MM-dd"),
        completed: false,
        programId: program.id,
        programName: program.name,
        programStartDate: start,
        programWeeks: program.weeks,
        blockLength,
        dayOffset: mappedDay,
      };
    })
    .sort((a, b) => (a.dayOffset ?? 0) - (b.dayOffset ?? 0));
}
export type ProgramRemovalMode = "incomplete_future" | "all";
export type AssignedProgramBatch = {
  key: string;
  programId: string;
  programName: string;
  athleteId: string;
  startDate: string;
  sessions: Scheduled[];
  completedCount: number;
  incompleteCount: number;
};
export function isScheduledSessionCompleted(session: Pick<Scheduled, "completed" | "completedAt">): boolean {
  return Boolean(session.completed || session.completedAt);
}
export function groupAssignedProgramBatches(
  sessions: Scheduled[],
  programs: Program[],
  athleteId?: string,
): AssignedProgramBatch[] {
  const byKey = new Map<string, Scheduled[]>();
  for (const session of sessions) {
    if (!session.programId) continue;
    if (athleteId && session.athleteId !== athleteId) continue;
    const key = session.assignmentId
      ? `assignment::${session.assignmentId}`
      : session.programStartDate
        ? `${session.programId}::${session.athleteId}::${session.programStartDate}`
        : `${session.programId}::${session.athleteId}`;
    const bucket = byKey.get(key) ?? [];
    bucket.push(session);
    byKey.set(key, bucket);
  }
  const programNameById = new Map(programs.map((p) => [p.id, p.name]));
  return Array.from(byKey.entries())
    .map(([key, batchSessions]) => {
      const sorted = [...batchSessions].sort((a, b) => a.date.localeCompare(b.date));
      const first = sorted[0]!;
      const programId = first.programId!;
      const startDate = first.programStartDate ?? first.date;
      const programName =
        sorted.find((s) => s.programName)?.programName ??
        programNameById.get(programId) ??
        "Assigned program";
      const completedCount = sorted.filter(isScheduledSessionCompleted).length;
      return {
        key,
        programId,
        programName,
        athleteId: first.athleteId,
        startDate,
        sessions: sorted,
        completedCount,
        incompleteCount: sorted.length - completedCount,
      };
    })
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
}
export function selectSessionsForProgramRemoval(
  sessions: Scheduled[],
  mode: ProgramRemovalMode,
): { toRemove: Scheduled[]; protectedSessions: Scheduled[] } {
  if (mode === "all") {
    return { toRemove: [...sessions], protectedSessions: [] };
  }
  const toRemove: Scheduled[] = [];
  const protectedSessions: Scheduled[] = [];
  for (const session of sessions) {
    if (isScheduledSessionCompleted(session)) protectedSessions.push(session);
    else toRemove.push(session);
  }
  return { toRemove, protectedSessions };
}
export function assignSavedWorkout(
  workout: Workout,
  athlete: Athlete,
  date: string,
  deterministicId?: string,
): Scheduled {
  const clone = applyAthleteWeights(workout, athlete, true);
  const isolatedBlocks = clone.blocks.map((block, bIdx) => ({
    ...block,
    id: deterministicId ? `${deterministicId}-blk-${bIdx}` : crypto.randomUUID(),
    ...(block.subExercises
      ? {
          subExercises: block.subExercises.map((sub, sIdx) => ({
            ...sub,
            id: deterministicId
              ? `${deterministicId}-blk-${bIdx}-sub-${sIdx}`
              : crypto.randomUUID(),
          })),
        }
      : {}),
  }));
  return {
    ...clone,
    id: deterministicId ?? crypto.randomUUID(),
    athleteId: athlete.id,
    date,
    blocks: isolatedBlocks,
    completed: false,
    programId: "",
    programName: "Saved workout",
    prescribedBlocks: structuredClone(isolatedBlocks),
  };
}
export function syncAthleteScheduledWeights(scheduled: Scheduled[], athlete: Athlete): Scheduled[] {
  return scheduled.map((session) => {
    if (session.athleteId !== athlete.id || session.completed) return session;
    const next = structuredClone(session);
    next.blocks.forEach((block) => {
      blockItems(block).forEach((item) => {
        const max = exerciseMax(athlete.maxes, item.exercise);
        item.sets.forEach((set) => {
          const effectivePercent = set.percent !== undefined ? set.percent : item.percent;
          if (effectivePercent === null) return;
          if (set.done || set.weightSource === "manual") return;
          const computed = workingWeight(effectivePercent, max, athlete.roundingIncrement);
          set.weight = computed;
          set.weightSource = computed !== null ? "1rm" : null;
        });
      });
    });
    return next;
  });
}
export type MesocycleWindow = {
  blockIndex: number;
  blockLength: BlockLength;
  totalWeeks: number;
  startWeek: number;
  weekIndices: number[];
  hasPrevious: boolean;
  hasNext: boolean;
  previousBoundaryMessage: string | null;
  nextBoundaryMessage: string | null;
};
export function getMesocycleWindow(
  totalWeeks: number,
  blockLength: BlockLength,
  blockIndex: number,
): MesocycleWindow {
  const length = normalizeBlockLength(blockLength);
  const safeTotal = Math.max(0, Math.floor(totalWeeks));
  const maxBlockIndex = safeTotal > 0 ? Math.floor((safeTotal - 1) / length) : 0;
  const clampedIndex = Math.max(0, Math.min(blockIndex, maxBlockIndex));
  const startWeek = clampedIndex * length;
  const weekIndices = Array.from({ length }, (_, offset) => startWeek + offset);
  const hasPrevious = clampedIndex > 0;
  const hasNext = startWeek + length < safeTotal;
  return {
    blockIndex: clampedIndex,
    blockLength: length,
    totalWeeks: safeTotal,
    startWeek,
    weekIndices,
    hasPrevious,
    hasNext,
    previousBoundaryMessage: hasPrevious ? null : MESOCYCLE_BOUNDARY_PREV,
    nextBoundaryMessage: hasNext ? null : MESOCYCLE_BOUNDARY_NEXT,
  };
}
export function stepMesocycleBlock(
  totalWeeks: number,
  blockLength: BlockLength,
  blockIndex: number,
  direction: "prev" | "next",
): { blockIndex: number; boundaryMessage: string | null } {
  const current = getMesocycleWindow(totalWeeks, blockLength, blockIndex);
  if (direction === "prev") {
    if (!current.hasPrevious)
      return { blockIndex: current.blockIndex, boundaryMessage: MESOCYCLE_BOUNDARY_PREV };
    return { blockIndex: current.blockIndex - 1, boundaryMessage: null };
  }
  if (!current.hasNext)
    return { blockIndex: current.blockIndex, boundaryMessage: MESOCYCLE_BOUNDARY_NEXT };
  return { blockIndex: current.blockIndex + 1, boundaryMessage: null };
}
export type ProgramMesocycleRow = {
  daySlot: number;
  cells: {
    weekIndex: number;
    created: boolean;
    workouts: { day: number; workout: Workout; index: number }[];
  }[];
};
export function compareProgramMesocycleDays(
  program: Program,
  blockIndex: number,
): { window: MesocycleWindow; rows: ProgramMesocycleRow[] } {
  const window = getMesocycleWindow(program.weeks, program.blockLength, blockIndex);
  const rows: ProgramMesocycleRow[] = Array.from({ length: 7 }, (_, daySlot) => ({
    daySlot,
    cells: window.weekIndices.map((weekIndex) => ({
      weekIndex,
      created: weekIndex < program.weeks,
      workouts: program.days
        .map((entry, index) => ({ ...entry, index }))
        .filter((entry) => Math.floor(entry.day / 7) === weekIndex && entry.day % 7 === daySlot),
    })),
  }));
  return { window, rows };
}
export type ScheduledMesocycleRow = {
  daySlot: number;
  cells: { weekIndex: number; created: boolean; sessions: Scheduled[] }[];
};
export function compareScheduledMesocycleDays(
  sessions: Scheduled[],
  blockLength: BlockLength,
  blockIndex: number,
): { window: MesocycleWindow; rows: ScheduledMesocycleRow[] } {
  const indexed = sessions.map((session, i) => {
    const offset = session.dayOffset ?? i;
    return { session, weekIndex: Math.floor(offset / 7), daySlot: offset % 7 };
  });
  const totalWeeks = indexed.length ? Math.max(...indexed.map((item) => item.weekIndex)) + 1 : 0;
  const window = getMesocycleWindow(totalWeeks, blockLength, blockIndex);
  const rows: ScheduledMesocycleRow[] = Array.from({ length: 7 }, (_, daySlot) => ({
    daySlot,
    cells: window.weekIndices.map((weekIndex) => ({
      weekIndex,
      created: weekIndex < totalWeeks,
      sessions: indexed
        .filter((item) => item.weekIndex === weekIndex && item.daySlot === daySlot)
        .map((item) => item.session),
    })),
  }));
  return { window, rows };
}
export function newBlock(exercise = "Back squat"): Block {
  return {
    id: crypto.randomUUID(),
    kind: "work",
    exercise,
    percent: null,
    effort: "RPE 7",
    roundInterval: null,
    sets: Array.from({ length: 3 }, () => ({
      reps: 5,
      weight: null,
      weightSource: null,
      done: false,
      interval: 120,
      workSeconds: 0,
    })),
  };
}
export function newRestBlock(restSeconds = 60, title = "Rest"): Block {
  const safe = Math.max(5, Math.round(restSeconds));
  return {
    id: crypto.randomUUID(),
    kind: "rest",
    restSeconds: safe,
    title,
    exercise: "Rest",
    percent: null,
    effort: "Rest",
    roundInterval: null,
    sets: [],
  };
}
export function newSubExercise(exercise = "3-Pt Row", roundCount = 3): SubExercise {
  return {
    id: crypto.randomUUID(),
    kind: "exercise",
    exercise,
    percent: null,
    effort: "RPE 7",
    sets: Array.from({ length: Math.max(1, roundCount) }, () => ({
      reps: 10,
      weight: null,
      weightSource: null,
      done: false,
      interval: 0,
      workSeconds: 0,
    })),
  };
}
export function newRestSubExercise(restSeconds = 30): SubExercise {
  const safe = Math.max(5, Math.round(restSeconds));
  return {
    id: crypto.randomUUID(),
    kind: "rest",
    restSeconds: safe,
    exercise: "Rest",
    percent: null,
    effort: "Rest",
    sets: [],
  };
}

export type AthleteProgrammingStatusKind = "active" | "no_program" | "expiring_soon";
export type AthleteProgrammingStatus = {
  athleteId: string;
  athleteName: string;
  status: AthleteProgrammingStatusKind;
  daysLeft: number;
  lastSessionDate: string | null;
  label: string;
};
export type CoachTodoQueue = {
  pendingApprovals: PendingOneRmReview[];
  noActiveProgram: AthleteProgrammingStatus[];
  expiringSoon: AthleteProgrammingStatus[];
  athleteStatuses: Record<string, AthleteProgrammingStatus>;
};

export function formatDaysLeftLabel(name: string, daysLeft: number): string {
  const safe = Math.max(0, Math.floor(daysLeft));
  return `${name} (${safe} ${safe === 1 ? "day" : "days"} left)`;
}

export function computeCoachTodoQueues(params: {
  athletes: Athlete[];
  scheduled: Scheduled[];
  pendingReviews: PendingOneRmReview[];
  referenceDate?: Date;
}): CoachTodoQueue {
  const { athletes, scheduled, pendingReviews, referenceDate = new Date() } = params;
  const today = startOfDay(referenceDate);
  const pendingApprovals = pendingReviews.filter((r) => r.status === "pending");
  const noActiveProgram: AthleteProgrammingStatus[] = [];
  const expiringSoon: AthleteProgrammingStatus[] = [];
  const athleteStatuses: Record<string, AthleteProgrammingStatus> = {};

  for (const athlete of athletes) {
    const sessions = scheduled.filter((s) => s.athleteId === athlete.id);
    const maxDate = sessions.reduce<string | null>((latest, s) => {
      if (!s.date) return latest;
      if (!latest || s.date > latest) return s.date;
      return latest;
    }, null);

    let daysLeft = 0;
    if (maxDate) {
      const diff = differenceInCalendarDays(parseISO(maxDate), today);
      daysLeft = Math.max(0, diff);
    }

    let status: AthleteProgrammingStatusKind = "active";
    let label = formatDaysLeftLabel(athlete.name, daysLeft);
    if (!maxDate || daysLeft <= 0) {
      status = "no_program";
      daysLeft = 0;
      label = `${athlete.name} (No active program)`;
    } else if (daysLeft < 7) {
      status = "expiring_soon";
      label = formatDaysLeftLabel(athlete.name, daysLeft);
    }

    const entry: AthleteProgrammingStatus = {
      athleteId: athlete.id,
      athleteName: athlete.name,
      status,
      daysLeft,
      lastSessionDate: maxDate,
      label,
    };
    athleteStatuses[athlete.id] = entry;
    if (status === "no_program") {
      noActiveProgram.push(entry);
    } else if (status === "expiring_soon") {
      expiringSoon.push(entry);
    }
  }

  return {
    pendingApprovals,
    noActiveProgram,
    expiringSoon,
    athleteStatuses,
  };
}

export const sampleAthletes: Athlete[] = [
  {
    id: "1",
    name: "Alex Morgan",
    initials: "AM",
    sport: "Strength & conditioning",
    dob: "1997-06-12",
    bodyweight: 185,
    unit: "lb",
    roundingIncrement: 5,
    program: "Foundations of Strength",
    maxes: {
      "Back squat": 315,
      "Single-Leg RDL": 180,
      "Bench press": 225,
      Deadlift: 405,
      "Romanian deadlift": 275,
      "Overhead press": 145,
    },
    color: "mint",
  },
  {
    id: "2",
    name: "Jordan Davis",
    initials: "JD",
    sport: "Powerlifting",
    dob: "2000-03-08",
    bodyweight: 198,
    unit: "lb",
    roundingIncrement: 5,
    program: "Powerlifting • Build",
    maxes: { "Back squat": 365, "Bench press": 245, "Barbell RDL": 300 },
    color: "peach",
  },
  {
    id: "3",
    name: "Sarah Chen",
    initials: "SC",
    sport: "Athletic performance",
    dob: "1999-09-20",
    bodyweight: 62,
    unit: "kg",
    roundingIncrement: 5,
    program: "Athletic Development",
    maxes: { "Back squat": 90 },
    color: "lavender",
  },
  {
    id: "4",
    name: "Marcus Williams",
    initials: "MW",
    sport: "Strength & conditioning",
    dob: "1995-01-17",
    bodyweight: 205,
    unit: "lb",
    roundingIncrement: 5,
    program: "Foundations of Strength",
    maxes: { Deadlift: 455 },
    color: "yellow",
  },
  {
    id: "5",
    name: "Emma Wilson",
    initials: "EW",
    sport: "General fitness",
    dob: "2002-11-02",
    bodyweight: 135,
    unit: "lb",
    roundingIncrement: 5,
    program: "Total Body • Foundation",
    maxes: {},
    color: "pink",
  },
  {
    id: "6",
    name: "Coach Taylor",
    initials: "CT",
    sport: "Self-coached",
    dob: "1990-04-15",
    bodyweight: 180,
    unit: "lb",
    roundingIncrement: 5,
    program: "Foundations of Strength",
    maxes: { "Back squat": 275, RDL: 245 },
    color: "mint",
  },
];
export const sampleExercises: Exercise[] = STOCK_EXERCISES;
export const sampleSavedBlocks: SavedBlock[] = [
  {
    id: "sb-core-prep",
    name: "Core Preparation Block",
    category: "Prep",
    tags: ["3x0:40", "Unilateral", "Core"],
    block: {
      id: "sb-core-prep-b",
      title: "Core Preparation Block",
      exercise: "Wide Base Diagonal Chop R",
      percent: null,
      effort: "RE",
      effortMode: "RE",
      eTier: 0.4,
      mTier: 0.2,
      isUnilateral: true,
      roundInterval: 40,
      sets: Array.from({ length: 3 }, () => ({
        reps: 10,
        weight: null,
        weightSource: null,
        done: false,
        interval: 0,
        workSeconds: 0,
        rir: 2,
        rirManual: false,
      })),
      subExercises: [
        {
          id: "sb-core-prep-sub-1",
          exercise: "Wide Base Diagonal Chop L",
          percent: null,
          effort: "RE",
          effortMode: "RE",
          eTier: 0.4,
          mTier: 0.2,
          isUnilateral: true,
          sets: Array.from({ length: 3 }, () => ({
            reps: 10,
            weight: null,
            weightSource: null,
            done: false,
            interval: 0,
            workSeconds: 0,
            rir: 2,
            rirManual: false,
          })),
        },
      ],
    },
  },
  {
    id: "sb-power-prep",
    name: "Power Preparation Block",
    category: "Power",
    tags: ["3x0:40", "DE", "Plyo"],
    block: {
      id: "sb-power-prep-b",
      title: "Power Preparation Block",
      exercise: "Squat Jump",
      percent: null,
      effort: "DE · Plyo",
      effortMode: "DE",
      deSubType: "DE_plyo",
      plyoRating: 0.38,
      eTier: 1.2,
      mTier: 1.0,
      isUnilateral: false,
      roundInterval: 40,
      restAfterSeconds: 30,
      sets: Array.from({ length: 3 }, () => ({
        reps: 3,
        weight: null,
        weightSource: null,
        done: false,
        interval: 0,
        workSeconds: 0,
        rir: 4,
        rirManual: false,
      })),
      subExercises: [
        {
          id: "sb-power-prep-sub-1",
          exercise: "MB Slam",
          percent: null,
          effort: "DE · Ballistic",
          effortMode: "DE",
          deSubType: "DE_ballistic",
          plyoRating: 0.38,
          eTier: 0.85,
          mTier: 1.0,
          isUnilateral: false,
          sets: Array.from({ length: 3 }, () => ({
            reps: 3,
            weight: 10,
            weightSource: "manual",
            externalUnit: "lb",
            done: false,
            interval: 0,
            workSeconds: 0,
            rir: 4,
            rirManual: false,
          })),
        },
      ],
    },
  },
  {
    id: "sb-tier1-strength",
    name: "Tier 1 Strength Block",
    category: "Strength",
    tags: ["4x4:00", "%1RM Ramp", "Lower"],
    block: {
      id: "sb-tier1-strength-b",
      title: "Tier 1 Strength Block",
      exercise: "Back Squat",
      percent: 90,
      effort: "ME",
      effortMode: "ME",
      eTier: 1.4,
      mTier: 1.35,
      isUnilateral: false,
      roundInterval: 240,
      sets: [
        {
          reps: 4,
          weight: null,
          weightSource: null,
          done: false,
          interval: 0,
          workSeconds: 0,
          percent: 50,
          rir: 4,
          rirManual: false,
        },
        {
          reps: 4,
          weight: null,
          weightSource: null,
          done: false,
          interval: 0,
          workSeconds: 0,
          percent: 65,
          rir: 3.5,
          rirManual: false,
        },
        {
          reps: 4,
          weight: null,
          weightSource: null,
          done: false,
          interval: 0,
          workSeconds: 0,
          percent: 90,
          rir: 0,
          rirManual: false,
        },
        {
          reps: 4,
          weight: null,
          weightSource: null,
          done: false,
          interval: 0,
          workSeconds: 0,
          percent: 90,
          rir: 0,
          rirManual: false,
        },
      ],
      subExercises: [
        {
          id: "sb-tier1-strength-sub-1",
          exercise: "Single-Leg Romanian Deadlift",
          percent: null,
          effort: "RE",
          effortMode: "RE",
          eTier: 1.2,
          mTier: 1.2,
          isUnilateral: true,
          sets: Array.from({ length: 4 }, () => ({
            reps: 4,
            weight: null,
            weightSource: null,
            done: false,
            interval: 0,
            workSeconds: 0,
            rir: 2,
            rirManual: false,
          })),
        },
        {
          id: "sb-tier1-strength-sub-2",
          exercise: "Hip Flexor Stretch",
          percent: null,
          effort: "Time · RE",
          effortMode: "RE",
          eTier: 0,
          mTier: 0.25,
          isUnilateral: true,
          sets: Array.from({ length: 4 }, () => ({
            reps: 1,
            weight: null,
            weightSource: null,
            done: false,
            interval: 0,
            workSeconds: 20,
            rir: 2,
            rirManual: false,
          })),
        },
      ],
    },
  },
  {
    id: "sb-upper-circuit",
    name: "Upper Push / Pull Circuit",
    category: "Strength",
    tags: ["3x3:00", "Upper"],
    block: {
      id: "sb-upper-circuit-b",
      title: "Upper Push / Pull Circuit",
      exercise: "Bench press",
      percent: 75,
      effort: "RE",
      effortMode: "RE",
      eTier: 0.85,
      mTier: 1.0,
      isUnilateral: false,
      roundInterval: 180,
      sets: Array.from({ length: 3 }, () => ({
        reps: 6,
        weight: null,
        weightSource: null,
        done: false,
        interval: 0,
        workSeconds: 0,
        percent: 75,
        rir: 4,
        rirManual: false,
      })),
      subExercises: [
        {
          id: "sb-upper-circuit-sub-1",
          exercise: "3-Pt Row",
          percent: null,
          effort: "RE",
          effortMode: "RE",
          eTier: 0.85,
          mTier: 1.0,
          isUnilateral: true,
          sets: Array.from({ length: 3 }, () => ({
            reps: 10,
            weight: null,
            weightSource: null,
            done: false,
            interval: 0,
            workSeconds: 0,
            rir: 2,
            rirManual: false,
          })),
        },
        {
          id: "sb-upper-circuit-sub-2",
          exercise: "Lat Stretch",
          percent: null,
          effort: "Time · RE",
          effortMode: "RE",
          eTier: 0,
          mTier: 0.25,
          isUnilateral: false,
          sets: Array.from({ length: 3 }, () => ({
            reps: 1,
            weight: null,
            weightSource: null,
            done: false,
            interval: 0,
            workSeconds: 30,
            rir: 2,
            rirManual: false,
          })),
        },
      ],
    },
  },
];
type SubMovementSpec = {
  exercise: string;
  percent: number | null;
  effort?: string;
  reps?: number;
  workSeconds?: number;
};
type MovementSpec = {
  title?: string;
  exercise: string;
  percent: number | null;
  effort?: string;
  interval?: number;
  roundInterval?: number | null;
  restAfterSeconds?: number | null;
  reps?: number;
  setsCount?: number;
  subExercises?: SubMovementSpec[];
};
const makeWorkout = (
  id: string,
  name: string,
  category: string,
  movements: MovementSpec[],
): Workout => ({
  id,
  name,
  category,
  blocks: movements.map((spec, i) => {
    const setTotal = spec.setsCount ?? 3;
    const base: Block = {
      id: `${id}-block-${i}`,
      exercise: spec.exercise,
      effort: spec.effort ?? "RPE 7",
      sets: Array.from({ length: setTotal }, () => ({
        reps: spec.reps ?? 5,
        weight: null,
        weightSource: null,
        done: false,
        interval: spec.interval ?? 120,
        workSeconds: 0,
      })),
      percent: spec.percent,
    };
    if (spec.title !== undefined) base.title = spec.title;
    if (spec.roundInterval !== undefined) base.roundInterval = spec.roundInterval;
    if (spec.restAfterSeconds !== undefined) base.restAfterSeconds = spec.restAfterSeconds;
    if (spec.subExercises?.length) {
      base.subExercises = spec.subExercises.map((sub, j) => ({
        id: `${id}-block-${i}-sub-${j}`,
        exercise: sub.exercise,
        percent: sub.percent,
        effort: sub.effort ?? "RPE 7",
        sets: Array.from({ length: setTotal }, () => ({
          reps: sub.reps ?? 10,
          weight: null,
          weightSource: null,
          done: false,
          interval: 0,
          workSeconds: sub.workSeconds ?? 0,
        })),
      }));
    }
    return base;
  }),
});
export const sampleWorkouts = [
  makeWorkout("w1", "Lower Body Strength", "Strength", [
    {
      title: "TIER 1 STRENGTH BLOCK",
      exercise: "Back Squat",
      percent: 75,
      setsCount: 4,
      reps: 8,
      roundInterval: 105,
      interval: 0,
      restAfterSeconds: 30,
      subExercises: [
        { exercise: "Single-Leg RDL", percent: 75, effort: "RPE 7", reps: 8 },
        {
          exercise: "Hip Flexor Stretch",
          percent: null,
          effort: "Mobility",
          reps: 1,
          workSeconds: 30,
        },
      ],
    },
    {
      title: "TIER 2 STRENGTH BLOCK",
      exercise: "Bench Press",
      percent: 75,
      setsCount: 4,
      reps: 8,
      roundInterval: 105,
      interval: 0,
      subExercises: [
        { exercise: "SA DB Row", percent: null, effort: "RPE 7", reps: 10 },
        {
          exercise: "Sidelying Windmill",
          percent: null,
          effort: "Mobility",
          reps: 1,
          workSeconds: 30,
        },
      ],
    },
  ]),
  makeWorkout("w2", "Upper Body Strength", "Strength", [
    {
      exercise: "Bench press",
      percent: 75,
      roundInterval: 180,
      interval: 0,
      subExercises: [
        { exercise: "3-Pt Row", percent: null, effort: "RPE 7", reps: 10 },
        { exercise: "Lat Stretch", percent: null, effort: "Mobility", reps: 1, workSeconds: 30 },
      ],
    },
    { exercise: "Pull-up", percent: null, interval: 90, reps: 8 },
    { exercise: "Overhead press", percent: 70, interval: 0, reps: 5 },
  ]),
  makeWorkout("w3", "Full Body Power", "Power", [
    { exercise: "Deadlift", percent: 80 },
    { exercise: "Box jump", percent: null, effort: "Contacts" },
    { exercise: "Bench press", percent: 70 },
  ]),
];
function withWeekProgression(workout: Workout, weekIndex: number): Workout {
  const phase = weekIndex % 4;
  if (phase === 0) return workout;
  const pctDelta = phase === 1 ? 2.5 : phase === 2 ? 5 : -5;
  const repDelta = phase === 1 ? -1 : phase === 2 ? -2 : -2;
  const timeDelta = phase === 1 ? 5 : phase === 2 ? 10 : 15;
  const next = cloneWorkout(workout);
  next.blocks.forEach((block) => {
    blockItems(block).forEach((item) => {
      const mode = exerciseInputMode(item);
      if (item.percent !== null) {
        const updatedPercent = Math.max(50, Math.min(95, item.percent + pctDelta));
        if (item.isPrimary) block.percent = updatedPercent;
        else if (item.subIndex !== null && block.subExercises?.[item.subIndex]) {
          block.subExercises[item.subIndex]!.percent = updatedPercent;
        }
      }
      item.sets.forEach((set) => {
        if (mode === "time") set.workSeconds = Math.max(15, set.workSeconds + timeDelta);
        else if (set.reps >= 6) set.reps = Math.max(4, set.reps + repDelta);
      });
    });
  });
  return next;
}
export const samplePrograms: Program[] = [
  {
    id: "p1",
    name: "Foundations of Strength",
    weeks: 8,
    blockLength: 4,
    category: "Strength",
    days: Array.from({ length: 8 }, (_, week) =>
      [0, 2, 4].map((day, i) => ({
        day: week * 7 + day,
        workout: withWeekProgression(
          sampleWorkouts[i] ??
            sampleWorkouts[0] ??
            makeWorkout("w", "Strength", "Strength", [{ exercise: "Back squat", percent: 75 }]),
          week,
        ),
      })),
    ).flat(),
  },
  {
    id: "p2",
    name: "Athletic Development",
    weeks: 6,
    blockLength: 6,
    category: "Performance",
    days: Array.from({ length: 6 }, (_, week) =>
      [0, 3].map((day, i) => ({
        day: week * 7 + day,
        workout:
          sampleWorkouts[i === 0 ? 2 : 0] ??
          makeWorkout("w", "Power", "Power", [{ exercise: "Box jump", percent: null }]),
      })),
    ).flat(),
  },
  {
    id: "p3",
    name: "Powerlifting • Build",
    weeks: 12,
    blockLength: 4,
    category: "Powerlifting",
    days: [
      {
        day: 0,
        workout:
          sampleWorkouts[0] ??
          makeWorkout("w", "Lower", "Strength", [{ exercise: "Back squat", percent: 75 }]),
      },
    ],
  },
];
