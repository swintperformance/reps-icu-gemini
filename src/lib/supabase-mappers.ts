import { format } from "date-fns";
import { normalizeRoundingIncrement, normalizeWeightUnit } from "./auth";
import {
  effortLabelToMode,
  inferExerciseDefaultsFromName,
  isSafeMediaUrl,
  modeToDefaultEffort,
  normalizeCoachAttributeTokens,
  type Exercise,
  type ExerciseCategory,
  type ExerciseLoadBasis,
} from "./exercise-library";
import {
  DEFAULT_BLOCK_LENGTH,
  normalizeBlocksForRead,
  type Athlete,
  type Block,
  type OneRmAnomalyWarning,
  type PendingOneRmReview,
  type Program,
  type Scheduled,
  type SetTestMode,
  type Workout,
} from "./training";

export interface SupabaseExerciseRow {
  id: string;
  coach_id: string | null;
  is_stock?: boolean | null;
  catalog_version?: string | null;
  name: string;
  category?: string | null;
  e_tier: number | string;
  m_tier: number | string;
  default_effort_mode: string | null;
  de_sub_type: string | null;
  is_unilateral: boolean;
  implement_count?: number | null;
  rep_multiplier?: number | string | null;
  f_struct?: number | string | null;
  f_bw?: number | string | null;
  base_intensity?: number | string | null;
  default_plyo_rating: number | string | null;
  requires_weight?: boolean | null;
  default_load_type?: string | null;
  default_tracking_mode?: string | null;
  default_reps?: string | null;
  default_rest_seconds?: number | string | null;
  default_work_seconds?: number | string | null;
  default_interval_seconds?: number | string | null;
  description?: string | null;
  preview_gif_url?: string | null;
  gif_url?: string | null;
  video_url?: string | null;
  youtube_url?: string | null;
  default_attributes?: string[] | null;
}

export interface SupabaseCoachExerciseDefaultRow {
  coach_id: string;
  exercise_id: string;
  default_attributes: string[] | null;
}

export interface SupabaseProfileRow {
  id: string;
  email: string;
  full_name: string | null;
  role: string | null;
  coach_id: string | null;
  invite_code?: string | null;
  coach_invite_code?: string | null;
  date_of_birth: string | null;
  bodyweight: number | string | null;
  weight_unit: string | null;
  weight_rounding_increment: number | string | null;
  personal_tolerance_threshold: number | string | null;
  phone?: string | null;
  crm_notes?: string | null;
  is_active?: boolean | null;
  membership_tier_id?: string | null;
  created_at?: string | null;
  reactivated_at?: string | null;
}

export interface SupabaseProgramTemplateRow {
  id: string;
  coach_id: string;
  title: string;
  num_weeks: number;
  created_at?: string | null;
}

export interface SupabaseProgramTemplateDayRow {
  id: string;
  program_id: string;
  day_slot: string;
  week_number: number;
  mesocycle_index: number;
  title: string;
  raw_text: string | null;
  blocks: unknown;
}

export interface SupabaseWorkoutLibraryRow {
  id: string;
  coach_id: string;
  title: string;
  raw_text: string | null;
  blocks: unknown;
  created_at?: string | null;
}

export interface SupabaseScheduledWorkoutRow {
  id: string;
  athlete_id: string;
  source_program_id: string | null;
  scheduled_date: string;
  day_slot: string;
  week_number: number;
  mesocycle_index: number;
  title: string;
  prescribed_blocks: unknown;
  logged_blocks: unknown;
  planned_mech_stress: number | string | null;
  planned_met_stress: number | string | null;
  planned_neuro_stress?: number | string | null;
  completed_mech_stress: number | string | null;
  completed_met_stress: number | string | null;
  completed_neuro_stress?: number | string | null;
  elapsed_seconds: number | string | null;
  paused_seconds: number | string | null;
  completed_at: string | null;
  source_type?: string | null;
  assigned_by_coach_id?: string | null;
}

export interface SupabaseMaxReviewQueueRow {
  id: string;
  athlete_id: string;
  exercise_name: string;
  test_mode: string | null;
  unit: string | null;
  current_one_rm: number | string | null;
  proposed_one_rm: number | string | null;
  flag_reason: string | null;
  status: string | null;
  reviewed_at: string | null;
  reviewed_by: string | null;
  created_at: string | null;
}

const VALID_CATEGORIES = new Set<ExerciseCategory>([
  "Strength",
  "Power/Plyo",
  "Core",
  "Mobility/Isometric",
]);

function normalizeCategory(raw: string | null | undefined, fallback: ExerciseCategory): ExerciseCategory {
  if (!raw) return fallback;
  const trimmed = raw.trim();
  if (VALID_CATEGORIES.has(trimmed as ExerciseCategory)) return trimmed as ExerciseCategory;
  const lower = trimmed.toLowerCase();
  if (lower.includes("plyo") || lower.includes("power") || lower.includes("speed") || lower.includes("jump")) {
    return "Power/Plyo";
  }
  if (lower.includes("core") || lower.includes("trunk") || lower.includes("ab")) return "Core";
  if (
    lower.includes("mob") ||
    lower.includes("iso") ||
    lower.includes("prep") ||
    lower.includes("stretch") ||
    lower.includes("warm-up") ||
    lower.includes("warmup") ||
    lower.includes("thoracic") ||
    lower.includes("shoulder")
  ) {
    return "Mobility/Isometric";
  }
  return fallback;
}

function normalizeLoadBasis(raw: string | null | undefined, fallback: ExerciseLoadBasis): ExerciseLoadBasis {
  if (!raw) return fallback;
  const lower = raw.trim().toLowerCase();
  if (lower === "1rm" || lower === "percent" || lower === "percent_1rm" || lower === "%1rm") return "1rm";
  if (lower === "time_only" || lower === "time" || lower === "duration" || lower === "isometric") {
    return "time_only";
  }
  if (lower === "external_only" || lower === "external" || lower === "weight" || lower === "bodyweight") {
    return "external_only";
  }
  return fallback;
}

function toFiniteNumber(value: number | string | null | undefined): number | null {
  if (value === null || value === undefined || value === "") return null;
  const n = Number(value);
  return Number.isFinite(n) ? n : null;
}

export function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

/**
 * Normalizes a date value to a local calendar date string (YYYY-MM-DD)
 * without UTC/timezone drift.
 * - Pure YYYY-MM-DD strings are returned unchanged.
 * - Midnight-UTC ISO timestamps (e.g. Postgres date columns) preserve their date component.
 * - Non-midnight ISO timestamps and Date objects are formatted in local time.
 */
export function normalizeLocalDateString(raw: string | Date | null | undefined): string {
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? format(new Date(), "yyyy-MM-dd") : format(raw, "yyyy-MM-dd");
  }
  const trimmed = typeof raw === "string" ? raw.trim() : "";
  if (!trimmed) return format(new Date(), "yyyy-MM-dd");
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;
  if (/^\d{4}-\d{2}-\d{2}[T\s]00:00:00(?:\.0+)?(?:Z|[+-]00:?00)$/i.test(trimmed)) {
    return trimmed.slice(0, 10);
  }
  const parsed = new Date(trimmed);
  if (!Number.isNaN(parsed.getTime())) return format(parsed, "yyyy-MM-dd");
  const prefix = trimmed.slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(prefix) ? prefix : format(new Date(), "yyyy-MM-dd");
}

export function mapSupabaseExerciseRow(row: SupabaseExerciseRow): Exercise {
  const defaults = inferExerciseDefaultsFromName(row.name);
  const rawMode = row.default_effort_mode?.trim().toUpperCase();
  const eTier = toFiniteNumber(row.e_tier) ?? defaults.eTier;
  const mTier = toFiniteNumber(row.m_tier) ?? defaults.mTier;
  const isPrep = eTier === 0 || rawMode === "MP";
  const effortMode =
    rawMode === "ME" || rawMode === "DE" || rawMode === "RE" || rawMode === "MP"
      ? rawMode
      : effortLabelToMode(defaults.defaultEffort).effortMode;

  const deSub =
    row.de_sub_type === "DE_loaded" ||
    row.de_sub_type === "DE_plyo" ||
    row.de_sub_type === "DE_ballistic"
      ? row.de_sub_type
      : effortMode === "DE"
        ? defaults.deSubType
        : undefined;

  const repMultRaw = toFiniteNumber(row.rep_multiplier);
  const repMultiplier = repMultRaw !== null && repMultRaw > 0 ? repMultRaw : (defaults.repMultiplier ?? 1);
  const fStruct = toFiniteNumber(row.f_struct) ?? eTier;
  const fBw = toFiniteNumber(row.f_bw) ?? defaults.bodyweightFactor;
  const baseIntensity = toFiniteNumber(row.base_intensity);
  const plyoRating = toFiniteNumber(row.default_plyo_rating) ?? defaults.plyoRating;
  const defaultRestSeconds = toFiniteNumber(row.default_rest_seconds);
  const defaultWorkSeconds = toFiniteNumber(row.default_work_seconds);
  const defaultIntervalSeconds = toFiniteNumber(row.default_interval_seconds);
  const implementCount: 1 | 2 =
    row.implement_count === 2 ? 2 : row.implement_count === 1 ? 1 : defaults.implementCount;
  const safeVideo = isSafeMediaUrl(row.youtube_url) ?? isSafeMediaUrl(row.video_url) ?? undefined;
  const safeGif = isSafeMediaUrl(row.gif_url) ?? isSafeMediaUrl(row.preview_gif_url) ?? undefined;
  const cleanDescription = row.description?.trim() || undefined;
  const rawCategory = row.category?.trim() || null;
  const catalogVersion = row.catalog_version?.trim() || null;
  const isStock =
    row.is_stock !== undefined && row.is_stock !== null
      ? Boolean(row.is_stock)
      : row.coach_id === null;

  const defaultAttributes = normalizeCoachAttributeTokens(row.default_attributes);

  return {
    id: row.id,
    coachId: row.coach_id,
    name: row.name,
    category: normalizeCategory(row.category, defaults.category),
    ...(rawCategory ? { subCategory: rawCategory } : {}),
    ...(catalogVersion ? { catalogVersion } : {}),
    isStock,
    defaultEffort: modeToDefaultEffort(effortMode, isPrep),
    loadBasis: normalizeLoadBasis(row.default_load_type, defaults.loadBasis),
    ...(row.requires_weight !== undefined && row.requires_weight !== null
      ? { requiresWeight: Boolean(row.requires_weight) }
      : {}),
    defaultLoadType: row.default_load_type ?? null,
    defaultTrackingMode: row.default_tracking_mode ?? null,
    defaultReps: row.default_reps ?? null,
    defaultRestSeconds,
    defaultWorkSeconds,
    defaultIntervalSeconds,
    implementCount,
    repMultiplier,
    baseIntensity,
    eTier,
    fStruct,
    mTier,
    isUnilateral: Boolean(row.is_unilateral),
    plyoRating,
    bodyweightFactor: fBw,
    ...(deSub ? { deSubType: deSub } : {}),
    ...(cleanDescription ? { description: cleanDescription } : {}),
    ...(safeGif ? { previewGifUrl: safeGif, gifUrl: safeGif } : {}),
    ...(safeVideo ? { videoUrl: safeVideo, youtubeUrl: safeVideo } : {}),
    ...(defaultAttributes ? { defaultAttributes } : {}),
  };
}

export function mapExerciseToSupabasePayload(ex: Exercise, coachId: string) {
  const { effortMode } = effortLabelToMode(ex.defaultEffort);
  const safeGif = isSafeMediaUrl(ex.gifUrl) ?? isSafeMediaUrl(ex.previewGifUrl) ?? null;
  const safeVideo = isSafeMediaUrl(ex.youtubeUrl) ?? isSafeMediaUrl(ex.videoUrl) ?? null;
  return {
    coach_id: coachId,
    name: ex.name.trim(),
    category: ex.subCategory?.trim() || ex.category,
    e_tier: ex.eTier,
    m_tier: ex.mTier,
    f_struct: ex.fStruct ?? ex.eTier,
    f_bw: ex.bodyweightFactor,
    default_effort_mode: effortMode,
    de_sub_type: ex.deSubType ?? null,
    is_unilateral: Boolean(ex.isUnilateral),
    implement_count: ex.implementCount === 2 ? 2 : 1,
    rep_multiplier: ex.repMultiplier && ex.repMultiplier > 0 ? ex.repMultiplier : 1,
    base_intensity: ex.baseIntensity ?? null,
    default_plyo_rating: ex.plyoRating ?? null,
    ...(ex.requiresWeight !== undefined ? { requires_weight: Boolean(ex.requiresWeight) } : {}),
    default_load_type: ex.defaultLoadType ?? ex.loadBasis,
    default_tracking_mode: ex.defaultTrackingMode ?? null,
    default_reps: ex.defaultReps ?? null,
    default_rest_seconds: ex.defaultRestSeconds ?? null,
    default_work_seconds: ex.defaultWorkSeconds ?? null,
    default_interval_seconds: ex.defaultIntervalSeconds ?? null,
    description: ex.description?.trim() || null,
    preview_gif_url: safeGif,
    gif_url: safeGif,
    video_url: safeVideo,
    youtube_url: safeVideo,
    updated_at: new Date().toISOString(),
  };
}

export function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return "AT";
  return parts
    .map((p) => p[0] ?? "")
    .join("")
    .slice(0, 2)
    .toUpperCase();
}

export function mapProfileRowToAthlete(
  row: SupabaseProfileRow,
  maxes: Record<string, number> = {},
  activeProgramName = "Not assigned",
): Athlete {
  const fullName = row.full_name?.trim() || row.email.split("@")[0] || "Member";
  return {
    id: row.id,
    name: fullName,
    initials: initialsFromName(fullName),
    sport: row.role === "coach" ? "Coach" : row.role === "both" ? "Coach / Athlete" : "Athlete",
    dob: row.date_of_birth ?? "1995-01-01",
    bodyweight: toFiniteNumber(row.bodyweight) ?? 0,
    unit: normalizeWeightUnit(row.weight_unit),
    roundingIncrement: normalizeRoundingIncrement(toFiniteNumber(row.weight_rounding_increment)),
    program: activeProgramName,
    maxes,
    color: "mint",
    email: row.email ?? "",
    phone: row.phone ?? "",
    crmNotes: row.crm_notes ?? "",
    isActive: row.is_active !== false,
    membershipTierId: row.membership_tier_id ?? null,
    createdAt: row.created_at ?? null,
    reactivatedAt: row.reactivated_at ?? null,
  };
}

export function safeParseBlocks(raw: unknown): Block[] {
  if (Array.isArray(raw)) return normalizeBlocksForRead(structuredClone(raw) as Block[]);
  if (typeof raw === "string") {
    try {
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? normalizeBlocksForRead(parsed as Block[]) : [];
    } catch {
      return [];
    }
  }
  return [];
}

export function parseDaySlotIndex(daySlot: string | null | undefined, weekNumber = 1): number {
  const raw = (daySlot ?? "").trim().toUpperCase();
  const match = raw.match(/(\d+)$/);
  const dayInWeek = match ? Math.max(1, parseInt(match[1] ?? "1", 10)) : 1;
  if (raw.startsWith("DAY") && dayInWeek > 7) return dayInWeek;
  const safeWeek = Math.max(1, weekNumber);
  return (safeWeek - 1) * 7 + Math.min(7, dayInWeek);
}

export function formatDaySlot(dayOffset: number): { daySlot: string; weekNumber: number } {
  const safeDay = Math.max(1, dayOffset);
  const weekNumber = Math.floor((safeDay - 1) / 7) + 1;
  const dayInWeek = ((safeDay - 1) % 7) + 1;
  return { daySlot: `D${dayInWeek}`, weekNumber };
}

export function mapWorkoutLibraryRow(row: SupabaseWorkoutLibraryRow): Workout {
  return {
    id: row.id,
    name: row.title,
    category: "Strength",
    blocks: safeParseBlocks(row.blocks),
  };
}

export function mapProgramRowsToPrograms(
  templates: SupabaseProgramTemplateRow[],
  days: SupabaseProgramTemplateDayRow[],
): Program[] {
  const daysByProgram = new Map<string, SupabaseProgramTemplateDayRow[]>();
  for (const d of days) {
    const bucket = daysByProgram.get(d.program_id) ?? [];
    bucket.push(d);
    daysByProgram.set(d.program_id, bucket);
  }

  return templates.map((tpl) => {
    const tplDays = (daysByProgram.get(tpl.id) ?? []).map((d) => {
      const dayNumber = parseDaySlotIndex(d.day_slot, d.week_number);
      const workout: Workout = {
        id: d.id,
        name: d.title,
        category: "Strength",
        blocks: safeParseBlocks(d.blocks),
      };
      return { day: dayNumber, workout };
    });
    tplDays.sort((a, b) => a.day - b.day);
    return {
      id: tpl.id,
      name: tpl.title,
      weeks: Math.max(1, tpl.num_weeks || 4),
      blockLength: DEFAULT_BLOCK_LENGTH,
      category: "Strength",
      days: tplDays,
    };
  });
}

export function mapScheduledWorkoutRow(
  row: SupabaseScheduledWorkoutRow,
  programNameById: Map<string, string>,
): Scheduled {
  const logged = safeParseBlocks(row.logged_blocks);
  const prescribed = safeParseBlocks(row.prescribed_blocks);
  const blocks = logged.length > 0 ? logged : prescribed;
  const completed = Boolean(row.completed_at);
  const elapsedSeconds = toFiniteNumber(row.elapsed_seconds) ?? 0;
  const pausedSeconds = toFiniteNumber(row.paused_seconds) ?? 0;
  const hasDoneSets = blocks.some((b) =>
    [...(b.sets ?? []), ...(b.subExercises ?? []).flatMap((sub) => sub.sets ?? [])].some((s) => s.done),
  );
  const status = completed ? "completed" : hasDoneSets || elapsedSeconds > 0 ? "in_progress" : "not_started";
  const programName = row.source_program_id ? programNameById.get(row.source_program_id) : undefined;

  const pMech = toFiniteNumber(row.planned_mech_stress);
  const pNeuro = toFiniteNumber(row.planned_neuro_stress);
  const pMet = toFiniteNumber(row.planned_met_stress);
  const hasPlannedStress = pMech !== null || pNeuro !== null || pMet !== null;

  const cMech = toFiniteNumber(row.completed_mech_stress);
  const cNeuro = toFiniteNumber(row.completed_neuro_stress);
  const cMet = toFiniteNumber(row.completed_met_stress);
  const hasCompletedStress = cMech !== null || cNeuro !== null || cMet !== null;

  return {
    id: row.id,
    name: row.title,
    category: "Strength",
    blocks,
    prescribedBlocks: prescribed,
    loggedBlocks: logged,
    ...(hasPlannedStress
      ? {
          plannedStress: {
            mech: Math.max(0, pMech ?? 0),
            neuro: Math.max(0, pNeuro ?? 0),
            met: Math.max(0, pMet ?? 0),
          },
        }
      : {}),
    completedStress: hasCompletedStress
      ? {
          mech: Math.max(0, cMech ?? 0),
          neuro: Math.max(0, cNeuro ?? 0),
          met: Math.max(0, cMet ?? 0),
        }
      : null,
    athleteId: row.athlete_id,
    date: normalizeLocalDateString(row.scheduled_date),
    completed,
    completedAt: row.completed_at,
    status,
    ...(elapsedSeconds > 0 ? { sessionSeconds: elapsedSeconds } : {}),
    ...(pausedSeconds > 0 || elapsedSeconds > 0
      ? {
          savedTimer: {
            totalElapsedMs: elapsedSeconds * 1000,
            phaseElapsedMs: 0,
            phasePausedMs: pausedSeconds * 1000,
            addedSeconds: 0,
            cursor: 0,
          },
        }
      : {}),
    ...(row.source_program_id ? { programId: row.source_program_id } : {}),
    ...(programName ? { programName } : {}),
    dayOffset: parseDaySlotIndex(row.day_slot, row.week_number),
    ...(row.week_number > 0 ? { weekNumber: row.week_number } : {}),
    ...(row.mesocycle_index > 0 ? { mesocycleIndex: row.mesocycle_index } : {}),
    ...(row.day_slot ? { daySlot: row.day_slot } : {}),
    ...(row.source_type === "coach_assigned" || row.source_type === "personal_draft"
      ? { sourceType: row.source_type }
      : {}),
    ...(row.assigned_by_coach_id ? { assignedByCoachId: row.assigned_by_coach_id } : {}),
  };
}

export function serializeFlagReason(warnings: readonly OneRmAnomalyWarning[]): string | null {
  if (!warnings.length) return null;
  return warnings.map((w) => `[${w.severity}:${w.code}] ${w.message}`).join(" | ");
}

export function parseFlagReason(flagReason: string | null | undefined): OneRmAnomalyWarning[] {
  if (!flagReason || !flagReason.trim()) return [];
  return flagReason
    .split(" | ")
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part): OneRmAnomalyWarning => {
      const match = part.match(/^\[(high|warning):(high_reps|large_jump|drop_vs_saved|extreme_load)\]\s*(.+)$/);
      if (match) {
        return {
          severity: match[1] === "high" ? "high" : "warning",
          code: match[2] as OneRmAnomalyWarning["code"],
          message: match[3] ?? part,
        };
      }
      return {
        severity: "warning",
        code: "large_jump",
        message: part,
      };
    });
}

export function mapMaxReviewQueueRow(
  row: SupabaseMaxReviewQueueRow,
  athleteNameById: Map<string, string>,
): PendingOneRmReview {
  const rawMode = (row.test_mode ?? "").trim().toLowerCase();
  const testMode: Exclude<SetTestMode, "none"> =
    rawMode === "rep_out" || rawMode === "reps" || rawMode === "amrap" ? "rep_out" : "rep_max";
  const currentOneRm = toFiniteNumber(row.current_one_rm);
  const proposedOneRm = toFiniteNumber(row.proposed_one_rm) ?? 0;
  const deltaPct =
    currentOneRm !== null && currentOneRm > 0
      ? Number((((proposedOneRm - currentOneRm) / currentOneRm) * 100).toFixed(1))
      : null;
  const rawStatus = (row.status ?? "pending").trim().toLowerCase();
  const status: PendingOneRmReview["status"] =
    rawStatus === "approved"
      ? "approved"
      : rawStatus === "rejected" || rawStatus === "dismissed"
        ? "dismissed"
        : "pending";
  const createdAt = row.created_at ?? new Date().toISOString();

  return {
    id: row.id,
    athleteId: row.athlete_id,
    athleteName: athleteNameById.get(row.athlete_id) ?? "Athlete",
    workoutId: "",
    workoutName: "Test submission",
    workoutDate: createdAt.slice(0, 10) || format(new Date(), "yyyy-MM-dd"),
    blockId: "",
    itemId: "",
    setIndex: 0,
    sourceSetId: row.id,
    exercise: row.exercise_name,
    exerciseId: row.exercise_name,
    testMode,
    loggedWeight: 0,
    loggedReps: 0,
    rir: 0,
    unit: normalizeWeightUnit(row.unit),
    previousOneRM: currentOneRm,
    currentOneRm,
    proposedOneRM: proposedOneRm,
    suggestedOneRm: proposedOneRm,
    deltaPercent: deltaPct,
    deltaPct,
    warnings: parseFlagReason(row.flag_reason),
    status,
    submittedAt: createdAt,
    ...(row.reviewed_at ? { reviewedAt: row.reviewed_at } : {}),
  };
}
