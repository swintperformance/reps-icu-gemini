import { supabase } from "@/integrations/supabase/client";
import type { Json } from "@/integrations/supabase/types";
import { calculateWorkload } from "./strength-workload-adapter";
import { detailedSupabaseError, friendlySupabaseError } from "./supabase-errors";
import { normalizeInviteCode } from "./onboarding";
import {
  formatDaySlot,
  isUuid,
  mapExerciseToSupabasePayload,
  mapMaxReviewQueueRow,
  mapProfileRowToAthlete,
  mapProgramRowsToPrograms,
  mapScheduledWorkoutRow,
  mapSupabaseExerciseRow,
  mapWorkoutLibraryRow,
  normalizeLocalDateString,
  serializeFlagReason,
  type SupabaseCoachExerciseDefaultRow,
  type SupabaseExerciseRow,
  type SupabaseMaxReviewQueueRow,
  type SupabaseProfileRow,
  type SupabaseProgramTemplateDayRow,
  type SupabaseProgramTemplateRow,
  type SupabaseScheduledWorkoutRow,
  type SupabaseWorkoutLibraryRow,
} from "./supabase-mappers";
import {
  EXERCISE_CATALOG_VERSION,
  normalizeCoachAttributeTokens,
  type CoachExerciseAttributeToken,
} from "./exercise-library";
import {
  normalizeBlocksForSave,
  type Athlete,
  type Exercise,
  type PendingOneRmReview,
  type Program,
  type Scheduled,
  type Workout,
} from "./training";

// Untyped PostgREST table handle for live columns/tables that are newer than types.ts.
// Keeps auto-generated Supabase client/types untouched while preserving strict TypeScript interfaces above.
function restTable(name: string) {
  return (supabase as unknown as { from: (table: string) => ReturnType<typeof supabase.from> }).from(
    name,
  );
}

export interface LoadedWorkspaceData {
  athletes: Athlete[];
  exercises: Exercise[];
  coachExerciseDefaults: Record<string, CoachExerciseAttributeToken[]>;
  programs: Program[];
  workouts: Workout[];
  scheduled: Scheduled[];
  bodyweights: { athleteId: string; date: string; weight: number; unit: string }[];
  pendingOneRmReviews: PendingOneRmReview[];
  errors: string[];
}

export async function loadSupabaseWorkspace(params: {
  userId: string;
  isCoachCapable: boolean;
  fallbackSelfAthlete: Athlete;
}): Promise<LoadedWorkspaceData> {
  const { userId, isCoachCapable, fallbackSelfAthlete } = params;
  const errors: string[] = [];

  const [
    profilesRes,
    maxesRes,
    bwRes,
    exercisesRes,
    programsRes,
    programDaysRes,
    workoutsRes,
    scheduledRes,
    reviewsRes,
    coachDefaultsRes,
  ] = await Promise.all([
    supabase.from("profiles").select("*").order("created_at", { ascending: true }),
    supabase.from("athlete_maxes").select("athlete_id, exercise_name, one_rm, unit"),
    supabase
      .from("bodyweight_logs")
      .select("athlete_id, bodyweight, unit, recorded_at")
      .order("recorded_at", { ascending: false })
      .limit(200),
    fetchCatalogExercisesFromSupabase(),
    isCoachCapable
      ? supabase
          .from("program_templates")
          .select("*")
          .eq("coach_id", userId)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as SupabaseProgramTemplateRow[], error: null }),
    isCoachCapable
      ? supabase.from("program_template_days").select("*")
      : Promise.resolve({ data: [] as SupabaseProgramTemplateDayRow[], error: null }),
    isCoachCapable
      ? supabase
          .from("workout_library")
          .select("*")
          .eq("coach_id", userId)
          .order("created_at", { ascending: false })
      : Promise.resolve({ data: [] as SupabaseWorkoutLibraryRow[], error: null }),
    (isCoachCapable
      ? restTable("scheduled_workouts").select("*")
      : restTable("scheduled_workouts").select("*").eq("athlete_id", userId)
    )
      .order("scheduled_date", { ascending: true })
      .order("week_number", { ascending: true })
      .order("id", { ascending: true }),
    restTable("max_review_queue").select("*").order("created_at", { ascending: false }),
    isCoachCapable
      ? restTable("coach_exercise_defaults")
          .select("coach_id, exercise_id, default_attributes")
          .eq("coach_id", userId)
      : Promise.resolve({ data: [] as SupabaseCoachExerciseDefaultRow[], error: null }),
  ]);

  if (profilesRes.error) errors.push(friendlySupabaseError("load athlete profiles", profilesRes.error));
  if (maxesRes.error) errors.push(friendlySupabaseError("load saved 1RM maxes", maxesRes.error));
  if (bwRes.error) errors.push(friendlySupabaseError("load bodyweight history", bwRes.error));
  if (exercisesRes.error) errors.push(friendlySupabaseError("load the exercise library", exercisesRes.error));
  if (programsRes.error) errors.push(friendlySupabaseError("load your programs", programsRes.error));
  if (programDaysRes.error) errors.push(friendlySupabaseError("load program days", programDaysRes.error));
  if (workoutsRes.error) errors.push(friendlySupabaseError("load your workout library", workoutsRes.error));
  if (scheduledRes.error) errors.push(friendlySupabaseError("load scheduled workouts", scheduledRes.error));
  if (reviewsRes.error) errors.push(friendlySupabaseError("load pending 1RM reviews", reviewsRes.error));
  if (coachDefaultsRes.error && !isTableMissingError(coachDefaultsRes.error)) {
    errors.push(
      friendlySupabaseError("load exercise default attribute overrides", coachDefaultsRes.error),
    );
  }

  const maxByAthlete: Record<string, Record<string, number>> = {};
  for (const row of maxesRes.data ?? []) {
    if (row.one_rm === null || row.one_rm === undefined) continue;
    const bucket = (maxByAthlete[row.athlete_id] ??= {});
    bucket[row.exercise_name] = Number(row.one_rm);
  }

  const programs = mapProgramRowsToPrograms(
    (programsRes.data ?? []) as SupabaseProgramTemplateRow[],
    (programDaysRes.data ?? []) as SupabaseProgramTemplateDayRow[],
  );
  const programNameById = new Map(programs.map((p) => [p.id, p.name]));

  const scheduledRows = (scheduledRes.data ?? []) as unknown as SupabaseScheduledWorkoutRow[];
  const latestProgramByAthlete = new Map<string, string>();
  for (const row of scheduledRows) {
    if (row.source_program_id && programNameById.has(row.source_program_id)) {
      latestProgramByAthlete.set(row.athlete_id, programNameById.get(row.source_program_id)!);
    }
  }

  const profileRows = (profilesRes.data ?? []) as unknown as SupabaseProfileRow[];
  const athletes = profileRows.length
    ? profileRows.map((row) =>
        mapProfileRowToAthlete(
          row,
          maxByAthlete[row.id] ?? {},
          latestProgramByAthlete.get(row.id) ?? "Not assigned",
        ),
      )
    : [{ ...fallbackSelfAthlete, maxes: maxByAthlete[userId] ?? fallbackSelfAthlete.maxes }];

  const athleteNameById = new Map(athletes.map((a) => [a.id, a.name]));
  const exercises = ((exercisesRes.data ?? []) as unknown as SupabaseExerciseRow[]).map(
    mapSupabaseExerciseRow,
  );
  const workouts = ((workoutsRes.data ?? []) as unknown as SupabaseWorkoutLibraryRow[]).map(
    mapWorkoutLibraryRow,
  );
  const scheduled = scheduledRows.map((row) => mapScheduledWorkoutRow(row, programNameById));
  const bodyweights = (bwRes.data ?? []).map((row) => ({
    athleteId: row.athlete_id,
    date: row.recorded_at ? row.recorded_at.slice(0, 10) : new Date().toISOString().slice(0, 10),
    weight: Number(row.bodyweight),
    unit: row.unit ?? "lb",
  }));
  const pendingOneRmReviews = (
    (reviewsRes.data ?? []) as unknown as SupabaseMaxReviewQueueRow[]
  ).map((row) => mapMaxReviewQueueRow(row, athleteNameById));

  const coachExerciseDefaults: Record<string, CoachExerciseAttributeToken[]> = {};
  for (const row of (coachDefaultsRes.data ?? []) as unknown as SupabaseCoachExerciseDefaultRow[]) {
    if (!row?.exercise_id) continue;
    const normalized = normalizeCoachAttributeTokens(row.default_attributes);
    if (normalized) {
      coachExerciseDefaults[row.exercise_id] = normalized;
    }
  }

  return {
    athletes,
    exercises,
    coachExerciseDefaults,
    programs,
    workouts,
    scheduled,
    bodyweights,
    pendingOneRmReviews,
    errors,
  };
}

function isTableMissingError(rawError: unknown): boolean {
  if (!rawError || typeof rawError !== "object") return false;
  const obj = rawError as { code?: unknown; message?: unknown };
  const code = typeof obj.code === "string" ? obj.code.toUpperCase() : "";
  const msg = typeof obj.message === "string" ? obj.message.toLowerCase() : "";
  return (
    code === "PGRST205" ||
    code === "42P01" ||
    msg.includes("could not find the table") ||
    (msg.includes("relation") && msg.includes("does not exist"))
  );
}

function isMissingColumnError(rawError: unknown): boolean {
  if (!rawError || typeof rawError !== "object") return false;
  const obj = rawError as { code?: unknown; message?: unknown };
  const code = typeof obj.code === "string" ? obj.code.toUpperCase() : "";
  const msg = typeof obj.message === "string" ? obj.message.toLowerCase() : "";
  return (
    code === "PGRST204" ||
    code === "42703" ||
    (msg.includes("could not find") && msg.includes("column")) ||
    (msg.includes("column") && msg.includes("does not exist"))
  );
}

export function mergeCatalogExerciseRows(
  stockRows: readonly SupabaseExerciseRow[],
  customRows: readonly SupabaseExerciseRow[],
  catalogVersion: string = EXERCISE_CATALOG_VERSION,
): SupabaseExerciseRow[] {
  const byId = new Map<string, SupabaseExerciseRow>();
  for (const row of stockRows) {
    if (!row?.id) continue;
    if (row.is_stock === false) continue;
    if (row.catalog_version && row.catalog_version.trim() !== catalogVersion) continue;
    byId.set(row.id, row);
  }
  for (const row of customRows) {
    if (!row?.id) continue;
    byId.set(row.id, row);
  }
  return Array.from(byId.values()).sort((a, b) =>
    a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  );
}

export async function fetchCatalogExercisesFromSupabase(): Promise<{
  data: SupabaseExerciseRow[];
  error: unknown;
}> {
  const [stockRes, customRes] = await Promise.all([
    restTable("exercises")
      .select("*")
      .eq("is_stock", true)
      .eq("catalog_version", EXERCISE_CATALOG_VERSION)
      .order("name", { ascending: true }),
    restTable("exercises")
      .select("*")
      .eq("is_stock", false)
      .order("name", { ascending: true }),
  ]);

  if (
    (stockRes.error && isMissingColumnError(stockRes.error)) ||
    (customRes.error && isMissingColumnError(customRes.error))
  ) {
    const fallbackRes = await restTable("exercises")
      .select("*")
      .order("name", { ascending: true });
    return {
      data: (fallbackRes.data ?? []) as unknown as SupabaseExerciseRow[],
      error: fallbackRes.error,
    };
  }

  if (stockRes.error) {
    return { data: [], error: stockRes.error };
  }
  if (customRes.error) {
    return {
      data: mergeCatalogExerciseRows(
        (stockRes.data ?? []) as unknown as SupabaseExerciseRow[],
        [],
      ),
      error: customRes.error,
    };
  }

  return {
    data: mergeCatalogExerciseRows(
      (stockRes.data ?? []) as unknown as SupabaseExerciseRow[],
      (customRes.data ?? []) as unknown as SupabaseExerciseRow[],
    ),
    error: null,
  };
}

export async function upsertCoachExerciseDefaultInSupabase(
  coachId: string,
  exerciseId: string,
  defaultAttributes: CoachExerciseAttributeToken[],
): Promise<{ data: CoachExerciseAttributeToken[] | null; error: string | null }> {
  const normalized = normalizeCoachAttributeTokens(defaultAttributes);
  if (!coachId || !exerciseId || !normalized) {
    return {
      data: null,
      error: "Select at least one valid default attribute before saving.",
    };
  }

  const { error } = await restTable("coach_exercise_defaults").upsert(
    {
      coach_id: coachId,
      exercise_id: exerciseId,
      default_attributes: normalized,
    } as never,
    { onConflict: "coach_id,exercise_id" } as never,
  );
  if (error) {
    return {
      data: null,
      error: friendlySupabaseError("save default attribute override", error),
    };
  }
  return { data: normalized, error: null };
}

export async function deleteCoachExerciseDefaultInSupabase(
  coachId: string,
  exerciseId: string,
): Promise<{ error: string | null }> {
  if (!coachId || !exerciseId) return { error: null };
  const { error } = await restTable("coach_exercise_defaults")
    .delete()
    .eq("coach_id", coachId)
    .eq("exercise_id", exerciseId);
  return {
    error: error
      ? friendlySupabaseError("reset default attribute override", error)
      : null,
  };
}

export async function upsertExerciseInSupabase(
  ex: Exercise,
  coachId: string,
): Promise<{ data: Exercise | null; error: string | null }> {
  const payload = mapExerciseToSupabasePayload(ex, coachId);
  if (isUuid(ex.id)) {
    const { data, error } = await restTable("exercises")
      .update(payload as never)
      .eq("id", ex.id)
      .select("*")
      .maybeSingle();
    if (error) return { data: null, error: friendlySupabaseError("save this exercise", error) };
    return {
      data: data ? mapSupabaseExerciseRow(data as unknown as SupabaseExerciseRow) : ex,
      error: null,
    };
  }
  const { data, error } = await restTable("exercises")
    .insert(payload as never)
    .select("*")
    .single();
  if (error) return { data: null, error: friendlySupabaseError("save this exercise", error) };
  return {
    data: data ? mapSupabaseExerciseRow(data as unknown as SupabaseExerciseRow) : ex,
    error: null,
  };
}

export async function deleteExerciseInSupabase(id: string): Promise<{ error: string | null }> {
  if (!isUuid(id)) return { error: null };
  const { error } = await supabase.from("exercises").delete().eq("id", id);
  return { error: error ? friendlySupabaseError("delete this exercise", error) : null };
}

export async function upsertAthleteMaxInSupabase(
  athleteId: string,
  exerciseName: string,
  oneRm: number,
  unit: "lb" | "kg",
): Promise<{ error: string | null }> {
  const { data: existing, error: readError } = await supabase
    .from("athlete_maxes")
    .select("id")
    .eq("athlete_id", athleteId)
    .eq("exercise_name", exerciseName)
    .maybeSingle();
  if (readError) return { error: friendlySupabaseError("check existing 1RM records", readError) };

  const timestamp = new Date().toISOString();
  if (existing?.id) {
    const { error } = await supabase
      .from("athlete_maxes")
      .update({ one_rm: oneRm, unit, updated_at: timestamp })
      .eq("id", existing.id);
    return { error: error ? friendlySupabaseError("save this 1RM", error) : null };
  }
  const { error } = await supabase.from("athlete_maxes").insert({
    athlete_id: athleteId,
    exercise_name: exerciseName,
    one_rm: oneRm,
    unit,
    updated_at: timestamp,
  });
  return { error: error ? friendlySupabaseError("save this 1RM", error) : null };
}

export async function insertBodyweightLogInSupabase(
  athleteId: string,
  bodyweight: number,
  unit: "lb" | "kg",
): Promise<{ error: string | null }> {
  const { error } = await supabase.from("bodyweight_logs").insert({
    athlete_id: athleteId,
    bodyweight,
    unit,
  });
  return { error: error ? friendlySupabaseError("save your bodyweight", error) : null };
}

export async function insertMaxReviewInSupabase(
  proposal: PendingOneRmReview,
): Promise<{ id: string | null; error: string | null }> {
  const { data, error } = await restTable("max_review_queue")
    .insert({
      athlete_id: proposal.athleteId,
      exercise_name: proposal.exercise,
      test_mode: proposal.testMode,
      unit: proposal.unit,
      current_one_rm: proposal.currentOneRm,
      proposed_one_rm: proposal.proposedOneRM,
      flag_reason: serializeFlagReason(proposal.warnings),
      status: "pending",
    } as never)
    .select("id")
    .single();
  if (error) return { id: null, error: friendlySupabaseError("submit your 1RM review", error) };
  return { id: (data as { id?: string } | null)?.id ?? null, error: null };
}

export async function updateMaxReviewStatusInSupabase(
  reviewId: string,
  status: "approved" | "rejected",
  reviewerId: string,
  finalOneRm?: number,
): Promise<{ error: string | null }> {
  if (!isUuid(reviewId)) return { error: null };
  const payload: Record<string, unknown> = {
    status,
    reviewed_by: reviewerId,
    reviewed_at: new Date().toISOString(),
  };
  if (finalOneRm !== undefined) payload["proposed_one_rm"] = finalOneRm;
  const { error } = await restTable("max_review_queue").update(payload as never).eq("id", reviewId);
  return {
    error: error
      ? friendlySupabaseError(
          status === "approved" ? "approve this 1RM review" : "dismiss this 1RM review",
          error,
        )
      : null,
  };
}

export async function saveProgramToSupabase(
  program: Program,
  coachId: string,
): Promise<{ id: string | null; error: string | null }> {
  const cleanCoachId = coachId.trim();
  if (!cleanCoachId) {
    return { id: null, error: "Please sign in as a coach before saving a program." };
  }
  const title = program.name.trim();
  if (!title) {
    return { id: null, error: "Please enter a program title before saving." };
  }

  let programId = "";
  if (isUuid(program.id)) {
    const { data, error } = await supabase
      .from("program_templates")
      .upsert(
        {
          id: program.id,
          coach_id: cleanCoachId,
          title,
          num_weeks: program.weeks,
        },
        { onConflict: "id" },
      )
      .select("id")
      .single();
    if (error || !data?.id) {
      return {
        id: null,
        error: detailedSupabaseError("save this program", error ?? new Error("No program row returned")),
      };
    }
    programId = data.id;
  } else {
    const { data, error } = await supabase
      .from("program_templates")
      .insert({ coach_id: cleanCoachId, title, num_weeks: program.weeks })
      .select("id")
      .single();
    if (error || !data?.id) {
      return {
        id: null,
        error: detailedSupabaseError("create this program", error ?? new Error("No program row returned")),
      };
    }
    programId = data.id;
  }

  const { error: delError } = await supabase
    .from("program_template_days")
    .delete()
    .eq("program_id", programId);
  if (delError) {
    return { id: programId, error: detailedSupabaseError("update program days", delError) };
  }

  if (program.days.length > 0) {
    const dayRows = program.days.map((d) => {
      const { daySlot, weekNumber } = formatDaySlot(d.day);
      return {
        program_id: programId,
        day_slot: daySlot,
        week_number: weekNumber,
        mesocycle_index: Math.floor((weekNumber - 1) / Math.max(1, program.blockLength)) + 1,
        title: d.workout.name.trim() || d.workout.name,
        raw_text: null,
        blocks: normalizeBlocksForSave(
          structuredClone(d.workout.blocks),
        ) as unknown as NonNullable<Json>,
      };
    });
    const { error: insError } = await supabase.from("program_template_days").insert(dayRows);
    if (insError) {
      return { id: programId, error: detailedSupabaseError("save program days", insError) };
    }
  }

  return { id: programId, error: null };
}

export async function saveWorkoutToSupabase(
  workout: Workout,
  coachId: string,
): Promise<{ id: string | null; error: string | null }> {
  const cleanCoachId = coachId.trim();
  if (!cleanCoachId) {
    return { id: null, error: "Please sign in as a coach before saving a workout." };
  }
  const title = workout.name.trim();
  if (!title) {
    return { id: null, error: "Please enter a workout title before saving to your library." };
  }
  const blocks = normalizeBlocksForSave(
    structuredClone(workout.blocks),
  ) as unknown as NonNullable<Json>;

  if (isUuid(workout.id)) {
    const { data, error } = await supabase
      .from("workout_library")
      .upsert(
        {
          id: workout.id,
          coach_id: cleanCoachId,
          title,
          raw_text: null,
          blocks,
        },
        { onConflict: "id" },
      )
      .select("id")
      .single();
    if (error || !data?.id) {
      return {
        id: null,
        error: detailedSupabaseError("save this workout", error ?? new Error("No workout row returned")),
      };
    }
    return { id: data.id, error: null };
  }

  const { data, error } = await supabase
    .from("workout_library")
    .insert({
      coach_id: cleanCoachId,
      title,
      raw_text: null,
      blocks,
    })
    .select("id")
    .single();
  if (error || !data?.id) {
    return {
      id: null,
      error: detailedSupabaseError("save this workout", error ?? new Error("No workout row returned")),
    };
  }
  return { id: data.id, error: null };
}

export async function fetchScheduledWorkoutsFromSupabase(params: {
  userId: string;
  isCoachCapable: boolean;
  programNameById?: Map<string, string>;
}): Promise<{ data: Scheduled[]; error: string | null }> {
  const { userId, isCoachCapable, programNameById = new Map<string, string>() } = params;
  const baseQuery = isCoachCapable
    ? restTable("scheduled_workouts").select("*")
    : restTable("scheduled_workouts").select("*").eq("athlete_id", userId);
  const { data, error } = await baseQuery
    .order("scheduled_date", { ascending: true })
    .order("week_number", { ascending: true })
    .order("id", { ascending: true });
  if (error) {
    return { data: [], error: detailedSupabaseError("load scheduled workouts", error) };
  }
  const rows = (data ?? []) as unknown as SupabaseScheduledWorkoutRow[];
  return {
    data: rows.map((row) => mapScheduledWorkoutRow(row, programNameById)),
    error: null,
  };
}

export async function insertScheduledWorkoutsInSupabase(
  sessions: Scheduled[],
  athlete: Athlete,
  exercises: Exercise[],
  options?: { coachId?: string; actionLabel?: string },
): Promise<{ data: Scheduled[]; error: string | null }> {
  if (sessions.length === 0) {
    return {
      data: [],
      error: "No workouts were prepared to schedule. Please try again.",
    };
  }
  const actionLabel = options?.actionLabel ?? "assign this program";
  const baseRows = sessions.map((s) => {
    const planned = calculateWorkload(s, athlete, "planned", exercises);
    const { daySlot, weekNumber } = formatDaySlot(s.dayOffset ?? 1);
    return {
      athlete_id: s.athleteId,
      source_program_id: s.programId && isUuid(s.programId) ? s.programId : null,
      scheduled_date: normalizeLocalDateString(s.date),
      day_slot: daySlot,
      week_number: weekNumber,
      mesocycle_index: 1,
      title: s.name.trim() || s.name,
      prescribed_blocks: normalizeBlocksForSave(
        structuredClone(s.blocks),
      ) as unknown as NonNullable<Json>,
      logged_blocks: [] as unknown as NonNullable<Json>,
      planned_mech_stress: Number(planned.S_mech.toFixed(2)),
      planned_met_stress: Number(planned.S_met.toFixed(2)),
      planned_neuro_stress: Number(planned.S_neuro.toFixed(2)),
      completed_mech_stress: 0,
      completed_met_stress: 0,
      completed_neuro_stress: 0,
      elapsed_seconds: 0,
      paused_seconds: 0,
      completed_at: null,
    };
  });

  const cleanCoachId = options?.coachId?.trim();
  const rowsWithCoach = cleanCoachId
    ? baseRows.map((row) => ({ ...row, assigned_by_coach_id: cleanCoachId }))
    : baseRows;

  let result = await restTable("scheduled_workouts")
    .insert(rowsWithCoach as never)
    .select("*");
  if (result.error && cleanCoachId && isMissingColumnError(result.error)) {
    result = await restTable("scheduled_workouts")
      .insert(baseRows as never)
      .select("*");
  }

  const { data, error } = result;
  if (error || !data || data.length === 0) {
    return {
      data: [],
      error: detailedSupabaseError(
        actionLabel,
        error ?? new Error("Insert returned 0 rows — no workout was scheduled."),
      ),
    };
  }
  const programNameById = new Map<string, string>();
  for (const s of sessions) {
    if (s.programId && s.programName) programNameById.set(s.programId, s.programName);
  }
  return {
    data: ((data ?? []) as unknown as SupabaseScheduledWorkoutRow[]).map((row) =>
      mapScheduledWorkoutRow(row, programNameById),
    ),
    error: null,
  };
}

function finiteStress(value: number): number {
  return Number.isFinite(value) && value >= 0 ? Number(value.toFixed(2)) : 0;
}

export async function updateScheduledWorkoutInSupabase(
  workout: Scheduled,
  athlete: Athlete,
  exercises: Exercise[],
): Promise<{ error: string | null }> {
  if (!isUuid(workout.id)) return { error: null };
  const plannedSource =
    workout.prescribedBlocks && workout.prescribedBlocks.length > 0
      ? { ...workout, blocks: workout.prescribedBlocks }
      : workout;
  const planned = calculateWorkload(plannedSource, athlete, "planned", exercises);
  const completed = calculateWorkload(workout, athlete, "completed", exercises);
  const elapsedSeconds = Math.round(
    workout.sessionSeconds ?? (workout.savedTimer ? workout.savedTimer.totalElapsedMs / 1000 : 0),
  );
  const pausedSeconds = Math.round(
    workout.savedTimer ? workout.savedTimer.phasePausedMs / 1000 : 0,
  );
  const hasDone =
    workout.completed || completed.S_mech > 0 || completed.S_met > 0 || completed.S_neuro > 0;

  const { error } = await restTable("scheduled_workouts")
    .update({
      title: workout.name,
      logged_blocks: normalizeBlocksForSave(workout.blocks) as unknown as NonNullable<Json>,
      planned_mech_stress: finiteStress(planned.S_mech),
      planned_met_stress: finiteStress(planned.S_met),
      planned_neuro_stress: finiteStress(planned.S_neuro),
      completed_mech_stress: hasDone ? finiteStress(completed.S_mech) : null,
      completed_met_stress: hasDone ? finiteStress(completed.S_met) : null,
      completed_neuro_stress: hasDone ? finiteStress(completed.S_neuro) : null,
      elapsed_seconds: Math.max(0, Number.isFinite(elapsedSeconds) ? elapsedSeconds : 0),
      paused_seconds: Math.max(0, Number.isFinite(pausedSeconds) ? pausedSeconds : 0),
      completed_at: workout.completed
        ? workout.completedAt ?? new Date().toISOString()
        : null,
    } as never)
    .eq("id", workout.id);

  return { error: error ? detailedSupabaseError("save your workout progress", error) : null };
}

export async function deleteScheduledWorkoutsInSupabase(
  ids: string[],
): Promise<{ deletedIds: string[]; error: string | null }> {
  const uniqueIds = Array.from(new Set(ids.filter((id) => Boolean(id))));
  const uuidIds = uniqueIds.filter((id) => isUuid(id));
  if (uuidIds.length === 0) {
    return { deletedIds: uniqueIds, error: null };
  }

  const { data, error } = await restTable("scheduled_workouts")
    .delete()
    .in("id", uuidIds)
    .select("id");

  if (error) {
    return {
      deletedIds: [],
      error: detailedSupabaseError("remove assigned program workouts", error),
    };
  }

  const deletedUuids = ((data ?? []) as Array<{ id: string }>).map((row) => row.id);
  if (deletedUuids.length === 0) {
    return {
      deletedIds: [],
      error: "No scheduled workouts were deleted. Check your permissions and try again.",
    };
  }

  const nonUuidIds = uniqueIds.filter((id) => !isUuid(id));
  return { deletedIds: [...deletedUuids, ...nonUuidIds], error: null };
}

function callRpc(name: string, args?: Record<string, unknown>) {
  return (
    supabase as unknown as {
      rpc: (
        fn: string,
        params?: Record<string, unknown>,
      ) => Promise<{ data: unknown; error: unknown }>;
    }
  ).rpc(name, args);
}

function isRpcMissingError(rawError: unknown): boolean {
  if (!rawError || typeof rawError !== "object") return false;
  const obj = rawError as { code?: unknown; message?: unknown };
  const code = typeof obj.code === "string" ? obj.code.toUpperCase() : "";
  const msg = typeof obj.message === "string" ? obj.message.toLowerCase() : "";
  return (
    code === "PGRST202" ||
    code === "42883" ||
    msg.includes("could not find the function") ||
    msg.includes("function") && msg.includes("does not exist")
  );
}

export interface CoachInviteLookupResult {
  status: "valid" | "invalid" | "rpc_missing" | "error";
  code: string | null;
  coachId: string | null;
  coachName: string | null;
  error: string | null;
}

export async function validateCoachInviteCodeInSupabase(
  rawCode: string,
): Promise<CoachInviteLookupResult> {
  const code = normalizeInviteCode(rawCode);
  if (!code) {
    return {
      status: "invalid",
      code: null,
      coachId: null,
      coachName: null,
      error: "This invite link doesn’t have a valid coach code.",
    };
  }

  try {
    const { data, error } = await callRpc("lookup_coach_invite", { p_invite_code: code });
    if (error) {
      if (isRpcMissingError(error)) {
        return {
          status: "rpc_missing",
          code,
          coachId: null,
          coachName: null,
          error:
            "Invite verification isn’t active in the database yet. Ask your coach to finish setup or sign up and connect once enabled.",
        };
      }
      return {
        status: "error",
        code,
        coachId: null,
        coachName: null,
        error: friendlySupabaseError("verify this coach invite link", error),
      };
    }

    const row = (Array.isArray(data) ? data[0] : data) as
      | { coach_id?: unknown; coach_name?: unknown; valid?: unknown }
      | null
      | undefined;
    if (!row || row.valid === false || typeof row.coach_id !== "string" || !row.coach_id.trim()) {
      return {
        status: "invalid",
        code,
        coachId: null,
        coachName: null,
        error: "This invite link is invalid or has expired. Ask your coach for a fresh link.",
      };
    }

    return {
      status: "valid",
      code,
      coachId: row.coach_id.trim(),
      coachName:
        typeof row.coach_name === "string" && row.coach_name.trim()
          ? row.coach_name.trim()
          : "Your Coach",
      error: null,
    };
  } catch (err) {
    return {
      status: "error",
      code,
      coachId: null,
      coachName: null,
      error: friendlySupabaseError("verify this coach invite link", err),
    };
  }
}

export async function attachAthleteToCoachInSupabase(
  rawCode: string,
): Promise<{ coachId: string | null; coachName: string | null; error: string | null }> {
  const code = normalizeInviteCode(rawCode);
  if (!code) {
    return {
      coachId: null,
      coachName: null,
      error: "Enter a valid coach invite code before connecting.",
    };
  }

  try {
    const { data, error } = await callRpc("attach_athlete_to_coach", { p_invite_code: code });
    if (error) {
      if (isRpcMissingError(error)) {
        return {
          coachId: null,
          coachName: null,
          error:
            "Coach invite linking requires the attach_athlete_to_coach RPC in Supabase. Ask your coach to enable it, then retry.",
        };
      }
      return {
        coachId: null,
        coachName: null,
        error: friendlySupabaseError("connect your account to this coach", error),
      };
    }

    const row = (Array.isArray(data) ? data[0] : data) as
      | { coach_id?: unknown; coach_name?: unknown }
      | null
      | undefined;
    if (!row || typeof row.coach_id !== "string" || !row.coach_id.trim()) {
      return {
        coachId: null,
        coachName: null,
        error: "That invite code could not be verified. Double-check the link and try again.",
      };
    }

    return {
      coachId: row.coach_id.trim(),
      coachName:
        typeof row.coach_name === "string" && row.coach_name.trim()
          ? row.coach_name.trim()
          : null,
      error: null,
    };
  } catch (err) {
    return {
      coachId: null,
      coachName: null,
      error: friendlySupabaseError("connect your account to this coach", err),
    };
  }
}

export async function enableCoachDashboardInSupabase(): Promise<{
  role: "both" | "coach" | null;
  error: string | null;
}> {
  try {
    const { data, error } = await callRpc("enable_coach_dashboard");
    if (error) {
      if (isRpcMissingError(error)) {
        return {
          role: null,
          error:
            "Enabling the Coach Dashboard requires the enable_coach_dashboard RPC in Supabase. Ask your administrator to apply it, then try again.",
        };
      }
      return {
        role: null,
        error: friendlySupabaseError("enable the Coach Dashboard", error),
      };
    }

    const row = (Array.isArray(data) ? data[0] : data) as { role?: unknown } | string | null;
    const returnedRole =
      typeof row === "string"
        ? row.toLowerCase()
        : row && typeof row.role === "string"
          ? row.role.toLowerCase()
          : "both";
    return {
      role: returnedRole === "coach" ? "coach" : "both",
      error: null,
    };
  } catch (err) {
    return {
      role: null,
      error: friendlySupabaseError("enable the Coach Dashboard", err),
    };
  }
}

export async function ensureCoachInviteCodeInSupabase(): Promise<{
  inviteCode: string | null;
  rpcMissing: boolean;
  error: string | null;
}> {
  try {
    const { data, error } = await callRpc("ensure_coach_invite_code");
    if (error) {
      if (isRpcMissingError(error)) {
        return { inviteCode: null, rpcMissing: true, error: null };
      }
      return {
        inviteCode: null,
        rpcMissing: false,
        error: friendlySupabaseError("load your permanent coach invite code", error),
      };
    }

    const row = (Array.isArray(data) ? data[0] : data) as
      | { invite_code?: unknown }
      | string
      | null
      | undefined;
    const rawCode =
      typeof row === "string"
        ? row
        : row && typeof row.invite_code === "string"
          ? row.invite_code
          : "";
    const normalized = normalizeInviteCode(rawCode);
    if (!normalized) {
      return {
        inviteCode: null,
        rpcMissing: false,
        error: "We could not read a valid permanent invite code for your account.",
      };
    }
    return { inviteCode: normalized, rpcMissing: false, error: null };
  } catch (err) {
    return {
      inviteCode: null,
      rpcMissing: false,
      error: friendlySupabaseError("load your permanent coach invite code", err),
    };
  }
}

export interface AddOrInviteAthletePayload {
  fullName: string;
  email: string;
  dob?: string | null;
  sport?: string | null;
  bodyweight?: number | null;
  unit: "lb" | "kg";
  roundingIncrement: 2.5 | 5;
  maxes?: Record<string, number>;
}

export interface AddOrInviteAthleteResult {
  status: "attached" | "invited" | "already_attached" | "rpc_missing" | "error";
  athleteId: string | null;
  message: string | null;
  error: string | null;
}

export async function addOrInviteAthleteInSupabase(
  payload: AddOrInviteAthletePayload,
): Promise<AddOrInviteAthleteResult> {
  try {
    const cleanMaxes: Record<string, number> = {};
    for (const [key, val] of Object.entries(payload.maxes ?? {})) {
      if (key.trim() && Number.isFinite(val) && val > 0) {
        cleanMaxes[key.trim()] = Math.round(val * 10) / 10;
      }
    }

    const { data, error } = await callRpc("coach_add_or_invite_athlete", {
      p_full_name: payload.fullName.trim(),
      p_email: payload.email.trim().toLowerCase(),
      p_date_of_birth: payload.dob?.trim() || null,
      p_sport: payload.sport?.trim() || null,
      p_bodyweight:
        payload.bodyweight !== undefined &&
        payload.bodyweight !== null &&
        Number.isFinite(payload.bodyweight) &&
        payload.bodyweight > 0
          ? payload.bodyweight
          : null,
      p_weight_unit: payload.unit,
      p_weight_rounding_increment: payload.roundingIncrement,
      p_starting_maxes: cleanMaxes,
    });

    if (error) {
      if (isRpcMissingError(error)) {
        return {
          status: "rpc_missing",
          athleteId: null,
          message: null,
          error:
            "Adding or inviting athletes directly requires the coach_add_or_invite_athlete RPC in Supabase. Share your permanent invite link or QR code to onboard athletes now.",
        };
      }
      return {
        status: "error",
        athleteId: null,
        message: null,
        error: friendlySupabaseError("add or invite this athlete", error),
      };
    }

    const row = (Array.isArray(data) ? data[0] : data) as
      | { status?: unknown; athlete_id?: unknown; message?: unknown }
      | null
      | undefined;
    const rawStatus = typeof row?.status === "string" ? row.status.toLowerCase() : "invited";
    const athleteId = typeof row?.athlete_id === "string" && row.athlete_id.trim() ? row.athlete_id.trim() : null;
    const status: AddOrInviteAthleteResult["status"] =
      rawStatus === "attached"
        ? "attached"
        : rawStatus === "already_attached"
          ? "already_attached"
          : "invited";

    const defaultMsg =
      status === "attached"
        ? `${payload.fullName.trim()} was attached to your coaching roster.`
        : status === "already_attached"
          ? `${payload.fullName.trim()} is already connected to your roster.`
          : `Saved pending invite for ${payload.email.trim()}. Share your invite link or QR code so they can claim their profile.`;

    return {
      status,
      athleteId,
      message: typeof row?.message === "string" && row.message.trim() ? row.message.trim() : defaultMsg,
      error: null,
    };
  } catch (err) {
    return {
      status: "error",
      athleteId: null,
      message: null,
      error: friendlySupabaseError("add or invite this athlete", err),
    };
  }
}


