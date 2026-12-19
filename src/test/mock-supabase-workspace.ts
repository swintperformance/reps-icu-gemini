import { assignProgram, sampleAthletes, samplePrograms, sampleWorkouts, STOCK_EXERCISES } from "@/lib/training";
import { mapExerciseToSupabasePayload, formatDaySlot } from "@/lib/supabase-mappers";
import type { Exercise } from "@/lib/exercise-library";

type Row = Record<string, unknown>;

export interface MockSupabaseStore {
  user: { id: string; email: string; user_metadata: Record<string, unknown> } | null;
  tables: Record<string, Row[]>;
  reset: (role?: "coach" | "athlete" | "both") => void;
}

function seedTables(role: "coach" | "athlete" | "both"): Record<string, Row[]> {
  const coachId = "00000000-0000-4000-8000-000000000001";
  const profiles: Row[] = sampleAthletes.map((a, idx) => ({
    id: idx === 0 && role === "athlete" ? coachId : a.id,
    email: `${a.name.toLowerCase().replace(/\s+/g, ".")}@reps.icu`,
    full_name: a.name,
    role: idx === 0 ? role : "athlete",
    coach_id: coachId,
    date_of_birth: a.dob,
    bodyweight: a.bodyweight,
    weight_unit: a.unit,
    weight_rounding_increment: a.roundingIncrement,
    personal_tolerance_threshold: null,
    created_at: "2026-11-01T00:00:00Z",
  }));

  const athlete_maxes: Row[] = [];
  for (const a of sampleAthletes) {
    const aid = a.id === sampleAthletes[0]?.id && role === "athlete" ? coachId : a.id;
    for (const [exercise_name, one_rm] of Object.entries(a.maxes)) {
      athlete_maxes.push({
        id: `max-${aid}-${exercise_name}`,
        athlete_id: aid,
        exercise_name,
        one_rm,
        unit: a.unit,
        updated_at: "2026-11-20T00:00:00Z",
      });
    }
  }

  const exercises: Row[] = STOCK_EXERCISES.map((ex: Exercise) => ({
    ...mapExerciseToSupabasePayload(ex, coachId),
    id: ex.id,
    coach_id: null,
  }));

  const program_templates: Row[] = samplePrograms.map((p) => ({
    id: p.id,
    coach_id: coachId,
    title: p.name,
    num_weeks: p.weeks,
    created_at: "2026-11-01T00:00:00Z",
  }));

  const program_template_days: Row[] = samplePrograms.flatMap((p) =>
    p.days.map((d) => {
      const { daySlot, weekNumber } = formatDaySlot(d.day);
      return {
        id: `${p.id}-d-${d.day}`,
        program_id: p.id,
        day_slot: daySlot,
        week_number: weekNumber,
        mesocycle_index: 1,
        title: d.workout.name,
        raw_text: null,
        blocks: structuredClone(d.workout.blocks),
      };
    }),
  );

  const workout_library: Row[] = sampleWorkouts.map((w) => ({
    id: w.id,
    coach_id: coachId,
    title: w.name,
    raw_text: null,
    blocks: structuredClone(w.blocks),
    created_at: "2026-11-01T00:00:00Z",
  }));

  const p0 = samplePrograms[0];
  const scheduled = p0
    ? sampleAthletes.flatMap((a, i) => {
        const mappedAthlete = i === 0 && role === "athlete" ? { ...a, id: coachId } : a;
        return assignProgram(p0, mappedAthlete, "2026-11-23", "sample").slice(0, i === 0 ? 24 : 12);
      })
    : [];

  const scheduled_workouts: Row[] = scheduled.map((s) => {
    const { daySlot, weekNumber } = formatDaySlot(s.dayOffset ?? 1);
    return {
      id: s.id,
      athlete_id: s.athleteId,
      source_program_id: s.programId ?? null,
      scheduled_date: s.date,
      day_slot: daySlot,
      week_number: weekNumber,
      mesocycle_index: 1,
      title: s.name,
      prescribed_blocks: structuredClone(s.blocks),
      logged_blocks: s.completed ? structuredClone(s.blocks) : [],
      planned_mech_stress: 100,
      planned_met_stress: 90,
      planned_neuro_stress: 12,
      completed_mech_stress: null,
      completed_met_stress: null,
      completed_neuro_stress: null,
      elapsed_seconds: 0,
      paused_seconds: 0,
      completed_at: s.completedAt ?? null,
    };
  });

  const user_roles: Row[] =
    role === "both"
      ? [
          { id: "r1", user_id: coachId, role: "coach", created_at: "2026-11-01T00:00:00Z" },
          { id: "r2", user_id: coachId, role: "athlete", created_at: "2026-11-01T00:00:00Z" },
        ]
      : [{ id: "r1", user_id: coachId, role, created_at: "2026-11-01T00:00:00Z" }];

  return {
    profiles,
    user_roles,
    athlete_maxes,
    bodyweight_logs: [],
    exercises,
    program_templates,
    program_template_days,
    workout_library,
    scheduled_workouts,
    max_review_queue: [],
  };
}

export function createMockSupabase(initialRole: "coach" | "athlete" | "both" = "coach") {
  const coachId = "00000000-0000-4000-8000-000000000001";
  let nextId = 100;
  const store: MockSupabaseStore = {
    user: { id: coachId, email: "coach@reps.icu", user_metadata: { full_name: "Coach Taylor" } },
    tables: seedTables(initialRole),
    reset(role = initialRole) {
      store.user = { id: coachId, email: "coach@reps.icu", user_metadata: { full_name: "Coach Taylor" } };
      store.tables = seedTables(role);
    },
  };

  const makeQuery = (table: string) => {
    const filters: Array<(row: Row) => boolean> = [];
    let pendingOp: "select" | "insert" | "update" | "delete" = "select";
    let pendingPayload: Row | Row[] | null = null;
    let maxRows: number | null = null;

    const execute = (): Row[] => {
      const list = (store.tables[table] ??= []);
      if (pendingOp === "insert" && pendingPayload) {
        const items = Array.isArray(pendingPayload) ? pendingPayload : [pendingPayload];
        const inserted = items.map((item) => {
          const row = { id: (item["id"] as string | undefined) ?? `mock-${nextId++}`, ...item };
          list.push(row);
          return row;
        });
        return inserted;
      }
      const matched = list.filter((row) => filters.every((fn) => fn(row)));
      if (pendingOp === "update" && pendingPayload && !Array.isArray(pendingPayload)) {
        for (const row of matched) Object.assign(row, pendingPayload);
        return matched;
      }
      if (pendingOp === "delete") {
        store.tables[table] = list.filter((row) => !filters.every((fn) => fn(row)));
        return matched;
      }
      return maxRows !== null ? matched.slice(0, maxRows) : matched;
    };

    const builder = {
      select: () => builder,
      eq: (col: string, val: unknown) => {
        filters.push((row) => row[col] === val);
        return builder;
      },
      order: () => builder,
      limit: (n: number) => {
        maxRows = n;
        return builder;
      },
      insert: (payload: Row | Row[]) => {
        pendingOp = "insert";
        pendingPayload = payload;
        return builder;
      },
      update: (payload: Row) => {
        pendingOp = "update";
        pendingPayload = payload;
        return builder;
      },
      upsert: (payload: Row) => {
        pendingOp = "insert";
        pendingPayload = payload;
        return builder;
      },
      delete: () => {
        pendingOp = "delete";
        return builder;
      },
      maybeSingle: async () => ({ data: execute()[0] ?? null, error: null }),
      single: async () => ({ data: execute()[0] ?? null, error: null }),
      then: (resolve: (val: { data: Row[]; error: null }) => unknown) =>
        Promise.resolve({ data: execute(), error: null }).then(resolve),
    };
    return builder;
  };

  return {
    store,
    supabase: {
      auth: {
        getUser: async () => ({ data: { user: store.user }, error: null }),
        getSession: async () => ({
          data: { session: store.user ? { user: store.user } : null },
          error: null,
        }),
        onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
        signOut: async () => {
          store.user = null;
          return { error: null };
        },
      },
      from: (table: string) => makeQuery(table),
    },
  };
}
