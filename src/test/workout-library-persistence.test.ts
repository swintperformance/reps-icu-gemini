import { beforeEach, describe, expect, it, vi } from "vitest";
import { assignSavedWorkout, type Athlete, type Workout } from "@/lib/training";
import { createMockSupabase } from "@/test/mock-supabase-workspace";

const mockHolder = vi.hoisted(() => ({
  current: null as ReturnType<typeof createMockSupabase> | null,
  forcedError: null as { table: string; error: { code: string; message: string } } | null,
  missingColumnOnce: null as { table: string; column: string } | null,
  forceEmptyInsert: false,
  recordedEq: [] as Array<{ table: string; column: string; value: unknown }>,
  recordedOrder: [] as Array<{ table: string; column: string }>,
}));

vi.mock("@/integrations/supabase/client", () => {
  return {
    supabase: {
      auth: {
        getUser: () => mockHolder.current!.supabase.auth.getUser(),
        getSession: () => mockHolder.current!.supabase.auth.getSession(),
        onAuthStateChange: () => mockHolder.current!.supabase.auth.onAuthStateChange(),
        signOut: () => mockHolder.current!.supabase.auth.signOut(),
      },
      from: (table: string) => {
        const inner = mockHolder.current!.supabase.from(table);
        const origEq = inner.eq.bind(inner);
        const origUpsert = inner.upsert.bind(inner);
        const origInsert = inner.insert.bind(inner);
        let pendingInsertPayload: unknown = null;

        const wrapResult = <T extends { data: unknown; error: unknown }>(res: Promise<T>) =>
          res.then((val) => {
            if (mockHolder.forcedError && mockHolder.forcedError.table === table) {
              return { data: null, error: mockHolder.forcedError.error } as T;
            }
            if (
              mockHolder.missingColumnOnce &&
              mockHolder.missingColumnOnce.table === table &&
              Array.isArray(pendingInsertPayload) &&
              pendingInsertPayload.some(
                (r) =>
                  r &&
                  typeof r === "object" &&
                  mockHolder.missingColumnOnce!.column in (r as Record<string, unknown>),
              )
            ) {
              const col = mockHolder.missingColumnOnce.column;
              mockHolder.missingColumnOnce = null;
              return {
                data: null,
                error: {
                  code: "PGRST204",
                  message: `Could not find the '${col}' column of '${table}' in the schema cache`,
                },
              } as T;
            }
            return val;
          });

        const wrapped = {
          ...inner,
          eq: (col: string, val: unknown) => {
            mockHolder.recordedEq.push({ table, column: col, value: val });
            origEq(col, val);
            return wrapped;
          },
          upsert: (
            payload: Record<string, unknown> | Record<string, unknown>[],
            options?: { onConflict?: string },
          ) => {
            pendingInsertPayload = Array.isArray(payload) ? payload : [payload];
            origUpsert(payload, options);
            return wrapped;
          },
          insert: (payload: Record<string, unknown> | Record<string, unknown>[]) => {
            pendingInsertPayload = Array.isArray(payload) ? payload : [payload];
            origInsert(payload);
            return wrapped;
          },
          select: () => {
            inner.select();
            return wrapped;
          },
          order: (col?: string) => {
            if (col) mockHolder.recordedOrder.push({ table, column: col });
            inner.order();
            return wrapped;
          },
          limit: (n: number) => {
            inner.limit(n);
            return wrapped;
          },
          delete: () => {
            inner.delete();
            return wrapped;
          },
          update: (payload: Record<string, unknown>) => {
            inner.update(payload);
            return wrapped;
          },
          single: () => wrapResult(inner.single()),
          maybeSingle: () => wrapResult(inner.maybeSingle()),
          then: (resolve: (val: { data: unknown; error: unknown }) => unknown) =>
            wrapResult(
              mockHolder.forceEmptyInsert && table === "scheduled_workouts"
                ? Promise.resolve({ data: [], error: null })
                : Promise.resolve(inner),
            ).then(resolve),
        };
        return wrapped;
      },
      rpc: (fn: string, args?: Record<string, unknown>) =>
        mockHolder.current!.supabase.rpc(fn, args),
    },
  };
});

import {
  fetchScheduledWorkoutsFromSupabase,
  insertScheduledWorkoutsInSupabase,
  loadSupabaseWorkspace,
  saveProgramToSupabase,
  saveWorkoutToSupabase,
} from "@/lib/supabase-data";
import { normalizeLocalDateString } from "@/lib/supabase-mappers";

const COACH_ID = "00000000-0000-4000-8000-000000000001";
const ATHLETE_ID = "00000000-0000-4000-8000-000000000002";

const selfAthlete: Athlete = {
  id: COACH_ID,
  name: "Coach Taylor",
  initials: "CT",
  sport: "Coach / Athlete",
  dob: "1990-01-01",
  bodyweight: 185,
  unit: "lb",
  roundingIncrement: 5,
  program: "Not assigned",
  maxes: { "Back Squat": 315 },
  color: "mint",
};

const rosterAthlete: Athlete = {
  ...selfAthlete,
  id: ATHLETE_ID,
  name: "Jordan Lee",
  initials: "JL",
  sport: "Track",
  maxes: { "Back Squat": 225 },
};

describe("workout_library persistence and copy-on-assign", () => {
  beforeEach(() => {
    mockHolder.current = createMockSupabase("both");
    mockHolder.forcedError = null;
    mockHolder.missingColumnOnce = null;
    mockHolder.forceEmptyInsert = false;
    mockHolder.recordedEq = [];
    mockHolder.recordedOrder = [];
  });

  it("inserts a brand-new workout with a client-generated UUID via upsert and normalizes circuit/list blocks", async () => {
    const newId = crypto.randomUUID();
    const draft: Workout = {
      id: newId,
      name: "  Lower Body Prep  ",
      category: "Strength",
      blocks: [
        {
          id: crypto.randomUUID(),
          blockType: "list",
          roundInterval: 180,
          exercise: "Back Squat",
          percent: 75,
          effort: "RE",
          effortMode: "RE",
          sets: [
            { reps: 5, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 75 },
          ],
        },
        {
          id: crypto.randomUUID(),
          blockType: "circuit",
          exercise: "Bird Dog",
          percent: null,
          effort: "MP",
          effortMode: "MP",
          side_mode: "alternating_split",
          side_labels: ["R Arm / L Leg", "L Arm / R Leg"],
          per_side_work_sec: [20, 30],
          sets: [
            { reps: 1, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 30, restIntervalSec: 15 },
          ],
        },
      ],
    };

    const res = await saveWorkoutToSupabase(draft, COACH_ID);
    expect(res.error).toBeNull();
    expect(res.id).toBe(newId);

    const rows = mockHolder.current!.store.tables["workout_library"] ?? [];
    const saved = rows.find((r) => r["id"] === newId);
    expect(saved).toBeDefined();
    expect(saved?.["coach_id"]).toBe(COACH_ID);
    expect(saved?.["title"]).toBe("Lower Body Prep");

    const savedBlocks = saved?.["blocks"] as Array<Record<string, unknown>>;
    expect(savedBlocks[0]?.["blockType"]).toBe("list");
    expect("roundInterval" in savedBlocks[0]!).toBe(false);
    expect(savedBlocks[1]?.["blockType"]).toBe("circuit");
    expect(savedBlocks[1]?.["side_mode"]).toBe("alternating_split");
    expect(savedBlocks[1]?.["per_side_work_sec"]).toEqual([20, 30]);

    // Updating the same workout updates in place instead of creating a duplicate
    const updatedRes = await saveWorkoutToSupabase({ ...draft, name: "Lower Body Prep v2" }, COACH_ID);
    expect(updatedRes.error).toBeNull();
    expect(updatedRes.id).toBe(newId);
    const matches = (mockHolder.current!.store.tables["workout_library"] ?? []).filter(
      (r) => r["id"] === newId,
    );
    expect(matches).toHaveLength(1);
    expect(matches[0]?.["title"]).toBe("Lower Body Prep v2");
  });

  it("rejects empty title or missing coach_id and surfaces Supabase RLS errors", async () => {
    const emptyTitle = await saveWorkoutToSupabase(
      { id: crypto.randomUUID(), name: "   ", category: "Strength", blocks: [] },
      COACH_ID,
    );
    expect(emptyTitle.id).toBeNull();
    expect(emptyTitle.error).toMatch(/title/i);

    const emptyCoach = await saveWorkoutToSupabase(
      { id: crypto.randomUUID(), name: "Upper A", category: "Strength", blocks: [] },
      "",
    );
    expect(emptyCoach.id).toBeNull();
    expect(emptyCoach.error).toMatch(/sign in/i);

    mockHolder.forcedError = {
      table: "workout_library",
      error: { code: "42501", message: "new row violates row-level security policy" },
    };
    const rlsFail = await saveWorkoutToSupabase(
      { id: crypto.randomUUID(), name: "Upper A", category: "Strength", blocks: [] },
      COACH_ID,
    );
    expect(rlsFail.id).toBeNull();
    expect(rlsFail.error).toMatch(/permission/i);
  });

  it("scopes workout_library reads to coach_id and keeps assigned workouts reusable", async () => {
    const libraryRowId = crypto.randomUUID();
    const otherCoachId = "00000000-0000-4000-8000-000000000099";
    mockHolder.current!.store.tables["workout_library"] = [
      {
        id: libraryRowId,
        coach_id: COACH_ID,
        title: "Reusable Speed Day",
        raw_text: null,
        blocks: [
          {
            id: "blk-src",
            blockType: "list",
            exercise: "Back Squat",
            percent: 70,
            effort: "RE",
            sets: [{ reps: 5, weight: null, done: false, interval: 0, workSeconds: 0, percent: 70 }],
          },
        ],
        created_at: "2026-12-23T00:00:00Z",
      },
      {
        id: crypto.randomUUID(),
        coach_id: otherCoachId,
        title: "Other Coach Private Workout",
        raw_text: null,
        blocks: [],
        created_at: "2026-12-23T00:00:00Z",
      },
    ];

    const workspace = await loadSupabaseWorkspace({
      userId: COACH_ID,
      isCoachCapable: true,
      fallbackSelfAthlete: selfAthlete,
    });

    expect(
      mockHolder.recordedEq.some(
        (e) => e.table === "workout_library" && e.column === "coach_id" && e.value === COACH_ID,
      ),
    ).toBe(true);
    expect(workspace.workouts.map((w) => w.id)).toEqual([libraryRowId]);

    const sourceWorkout = workspace.workouts[0]!;
    const beforeSnapshot = structuredClone(mockHolder.current!.store.tables["workout_library"]);

    // Assign to Myself (with fallback when assigned_by_coach_id column is missing)
    mockHolder.missingColumnOnce = {
      table: "scheduled_workouts",
      column: "assigned_by_coach_id",
    };
    const selfCopy = assignSavedWorkout(sourceWorkout, selfAthlete, "2026-12-24");
    const selfRes = await insertScheduledWorkoutsInSupabase([selfCopy], selfAthlete, [], {
      coachId: COACH_ID,
      actionLabel: "assign this workout",
    });
    expect(selfRes.error).toBeNull();
    expect(selfRes.data).toHaveLength(1);
    expect(selfRes.data[0]?.athleteId).toBe(COACH_ID);

    // Assign again to roster athlete
    const athleteCopy = assignSavedWorkout(sourceWorkout, rosterAthlete, "2026-12-25");
    const athRes = await insertScheduledWorkoutsInSupabase([athleteCopy], rosterAthlete, [], {
      coachId: COACH_ID,
      actionLabel: "assign this workout",
    });
    expect(athRes.error).toBeNull();
    expect(athRes.data).toHaveLength(1);
    expect(athRes.data[0]?.athleteId).toBe(ATHLETE_ID);

    // Source workout_library row is completely untouched
    expect(mockHolder.current!.store.tables["workout_library"]).toEqual(beforeSnapshot);

    // Reloading library still returns the already-assigned workout
    const reloaded = await loadSupabaseWorkspace({
      userId: COACH_ID,
      isCoachCapable: true,
      fallbackSelfAthlete: selfAthlete,
    });
    expect(reloaded.workouts.map((w) => w.id)).toEqual([libraryRowId]);
  });

  it("upserts brand-new client-UUID program_templates before saving program_template_days and surfaces raw errors", async () => {
    const newProgramId = crypto.randomUUID();
    const res = await saveProgramToSupabase(
      {
        id: newProgramId,
        name: "  Strength Base  ",
        weeks: 4,
        blockLength: 4,
        category: "Strength",
        days: [
          {
            day: 1,
            workout: {
              id: crypto.randomUUID(),
              name: "Day 1 Lower",
              category: "Strength",
              blocks: [
                {
                  id: crypto.randomUUID(),
                  blockType: "list",
                  exercise: "Back Squat",
                  percent: 75,
                  effort: "RE",
                  sets: [
                    { reps: 5, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 75 },
                  ],
                },
              ],
            },
          },
        ],
      },
      COACH_ID,
    );

    expect(res.error).toBeNull();
    expect(res.id).toBe(newProgramId);

    const progRow = (mockHolder.current!.store.tables["program_templates"] ?? []).find(
      (r) => r["id"] === newProgramId,
    );
    expect(progRow).toBeDefined();
    expect(progRow?.["coach_id"]).toBe(COACH_ID);
    expect(progRow?.["title"]).toBe("Strength Base");

    const dayRows = (mockHolder.current!.store.tables["program_template_days"] ?? []).filter(
      (r) => r["program_id"] === newProgramId,
    );
    expect(dayRows).toHaveLength(1);

    mockHolder.forcedError = {
      table: "program_template_days",
      error: {
        code: "42501",
        message: "new row violates row-level security policy for table program_template_days",
      },
    };
    const rlsRes = await saveProgramToSupabase(
      {
        id: newProgramId,
        name: "Strength Base",
        weeks: 4,
        blockLength: 4,
        category: "Strength",
        days: [
          {
            day: 1,
            workout: {
              id: crypto.randomUUID(),
              name: "Day 1 Lower",
              category: "Strength",
              blocks: [],
            },
          },
        ],
      },
      COACH_ID,
    );
    expect(rlsRes.error).toMatch(/42501/);
    expect(rlsRes.error).toMatch(/row-level security policy/i);
  });

  it("queries scheduled_workouts without created_at, normalizes local dates, and rejects 0-row inserts", async () => {
    // Date normalization: pure YYYY-MM-DD and midnight-UTC Postgres dates stay exact
    expect(normalizeLocalDateString("2026-12-23")).toBe("2026-12-23");
    expect(normalizeLocalDateString("2026-12-23T00:00:00Z")).toBe("2026-12-23");
    expect(normalizeLocalDateString("2026-12-23T00:00:00+00:00")).toBe("2026-12-23");
    expect(normalizeLocalDateString(new Date(2026, 11, 23, 23, 30))).toBe("2026-12-23");

    const sourceWorkout: Workout = {
      id: crypto.randomUUID(),
      name: "Today Self-Assigned",
      category: "Strength",
      blocks: [
        {
          id: "blk-1",
          blockType: "list",
          exercise: "Back Squat",
          percent: 70,
          effort: "RE",
          sets: [
            { reps: 5, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 70 },
          ],
        },
      ],
    };

    // 0-row insert must return an error (never silent success)
    mockHolder.forceEmptyInsert = true;
    const emptyCopy = assignSavedWorkout(sourceWorkout, selfAthlete, "2026-12-23");
    const emptyRes = await insertScheduledWorkoutsInSupabase([emptyCopy], selfAthlete, [], {
      coachId: COACH_ID,
      actionLabel: "assign this workout",
    });
    expect(emptyRes.data).toHaveLength(0);
    expect(emptyRes.error).toMatch(/0 rows/i);

    // Normal insert + refetch for self-assigned workout
    mockHolder.forceEmptyInsert = false;
    mockHolder.current!.store.tables["scheduled_workouts"] = [];
    const okRes = await insertScheduledWorkoutsInSupabase([emptyCopy], selfAthlete, [], {
      coachId: COACH_ID,
      actionLabel: "assign this workout",
    });
    expect(okRes.error).toBeNull();
    expect(okRes.data).toHaveLength(1);
    expect(okRes.data[0]?.date).toBe("2026-12-23");
    const insertedRow = mockHolder.current!.store.tables["scheduled_workouts"]?.[0];
    expect(insertedRow?.["completed_mech_stress"]).toBe(0);
    expect(insertedRow?.["completed_met_stress"]).toBe(0);
    expect(insertedRow?.["completed_neuro_stress"]).toBe(0);
    expect(insertedRow?.["completed_at"]).toBeNull();

    mockHolder.recordedOrder = [];
    mockHolder.recordedEq = [];
    const fetchedCoach = await fetchScheduledWorkoutsFromSupabase({
      userId: COACH_ID,
      isCoachCapable: true,
    });
    expect(fetchedCoach.error).toBeNull();
    expect(fetchedCoach.data.map((s) => s.athleteId)).toEqual([COACH_ID]);
    const scheduledOrderCols = mockHolder.recordedOrder
      .filter((o) => o.table === "scheduled_workouts")
      .map((o) => o.column);
    expect(scheduledOrderCols).not.toContain("created_at");
    expect(scheduledOrderCols).toEqual(["scheduled_date", "week_number", "id"]);

    mockHolder.recordedEq = [];
    await fetchScheduledWorkoutsFromSupabase({
      userId: ATHLETE_ID,
      isCoachCapable: false,
    });
    expect(
      mockHolder.recordedEq.some(
        (e) => e.table === "scheduled_workouts" && e.column === "athlete_id" && e.value === ATHLETE_ID,
      ),
    ).toBe(true);
  });
});
