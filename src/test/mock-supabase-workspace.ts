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
    coach_exercise_defaults: [],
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
    let pendingOp: "select" | "insert" | "update" | "upsert" | "delete" = "select";
    let pendingPayload: Row | Row[] | null = null;
    let pendingOnConflict: string | null = null;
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
      if (pendingOp === "upsert" && pendingPayload) {
        const items = Array.isArray(pendingPayload) ? pendingPayload : [pendingPayload];
        const conflictCols = pendingOnConflict
          ? pendingOnConflict.split(",").map((c) => c.trim()).filter(Boolean)
          : ["id"];
        return items.map((item) => {
          const existingIdx = list.findIndex((row) =>
            conflictCols.every((col) => row[col] !== undefined && row[col] === item[col]),
          );
          if (existingIdx >= 0) {
            const updated = { ...list[existingIdx], ...item };
            list[existingIdx] = updated;
            return updated;
          }
          const created = { id: (item["id"] as string | undefined) ?? `mock-${nextId++}`, ...item };
          list.push(created);
          return created;
        });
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
      upsert: (payload: Row | Row[], options?: { onConflict?: string }) => {
        pendingOp = "upsert";
        pendingPayload = payload;
        pendingOnConflict = options?.onConflict ?? null;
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
      rpc: async (fn: string, args?: Record<string, unknown>) => {
        if (fn === "lookup_coach_invite") {
          const code = String(args?.["p_invite_code"] ?? "").trim();
          const profiles = store.tables["profiles"] ?? [];
          const coach = profiles.find(
            (p) =>
              (p["role"] === "coach" || p["role"] === "both") &&
              (p["invite_code"] === code || p["coach_invite_code"] === code || p["id"] === code),
          );
          if (!coach) {
            return { data: { valid: false }, error: null };
          }
          return {
            data: {
              valid: true,
              coach_id: coach["id"],
              coach_name: coach["full_name"] ?? "Coach",
            },
            error: null,
          };
        }
        if (fn === "attach_athlete_to_coach") {
          if (!store.user) {
            return { data: null, error: { code: "42501", message: "Not authenticated" } };
          }
          const code = String(args?.["p_invite_code"] ?? "").trim();
          const profiles = store.tables["profiles"] ?? [];
          const coach = profiles.find(
            (p) =>
              (p["role"] === "coach" || p["role"] === "both") &&
              (p["invite_code"] === code || p["coach_invite_code"] === code || p["id"] === code),
          );
          if (!coach) {
            return { data: null, error: { code: "22023", message: "Invalid invite code" } };
          }
          const self = profiles.find((p) => p["id"] === store.user?.id);
          if (self) {
            self["coach_id"] = coach["id"];
          }
          return {
            data: {
              coach_id: coach["id"],
              coach_name: coach["full_name"] ?? "Coach",
            },
            error: null,
          };
        }
        if (fn === "ensure_coach_invite_code") {
          if (!store.user) {
            return { data: null, error: { code: "42501", message: "Not authenticated" } };
          }
          const profiles = store.tables["profiles"] ?? [];
          const self = profiles.find((p) => p["id"] === store.user?.id);
          if (self && !self["invite_code"]) {
            self["invite_code"] = `coach-${String(store.user.id).slice(0, 8)}`;
          }
          return {
            data: { invite_code: self?.["invite_code"] ?? `coach-${String(store.user.id).slice(0, 8)}` },
            error: null,
          };
        }
        if (fn === "coach_add_or_invite_athlete") {
          if (!store.user) {
            return { data: null, error: { code: "42501", message: "Not authenticated" } };
          }
          const email = String(args?.["p_email"] ?? "").trim().toLowerCase();
          const fullName = String(args?.["p_full_name"] ?? "").trim();
          const profiles = store.tables["profiles"] ?? [];
          const existing = profiles.find((p) => String(p["email"] ?? "").toLowerCase() === email);
          if (existing) {
            if (existing["coach_id"] === store.user.id) {
              return {
                data: { status: "already_attached", athlete_id: existing["id"] },
                error: null,
              };
            }
            existing["coach_id"] = store.user.id;
            return {
              data: { status: "attached", athlete_id: existing["id"] },
              error: null,
            };
          }
          const inviteRow = {
            id: `inv-${nextId++}`,
            coach_id: store.user.id,
            email,
            full_name: fullName,
            created_at: new Date().toISOString(),
          };
          (store.tables["coach_invites"] ??= []).push(inviteRow);
          return {
            data: { status: "invited", athlete_id: null },
            error: null,
          };
        }
        if (fn === "enable_coach_dashboard") {
          if (!store.user) {
            return { data: null, error: { code: "42501", message: "Not authenticated" } };
          }
          const profiles = store.tables["profiles"] ?? [];
          const self = profiles.find((p) => p["id"] === store.user?.id);
          if (self) {
            self["role"] = "both";
          }
          const roles = (store.tables["user_roles"] ??= []);
          if (!roles.some((r) => r["user_id"] === store.user?.id && r["role"] === "coach")) {
            roles.push({
              id: `r-coach-${nextId++}`,
              user_id: store.user.id,
              role: "coach",
              created_at: new Date().toISOString(),
            });
          }
          return { data: { role: "both" }, error: null };
        }
        return { data: null, error: { code: "PGRST202", message: `Function ${fn} not found` } };
      },
    },
  };
}
