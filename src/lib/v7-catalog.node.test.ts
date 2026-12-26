import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  EXERCISE_CATALOG_VERSION,
  LEGACY_EXERCISE_LIBRARY_STORAGE_KEYS,
  V7_EXERCISE_CATEGORIES,
  clearLegacyExerciseCatalogCache,
  deriveBankFallbackAttributes,
  exerciseRequiresWeight,
  resolveDefaultMpIntervalSeconds,
  resolveDefaultMpWorkSeconds,
} from "./exercise-library";
import {
  calcSetMechanicalStress,
  calcSetMetabolicStress,
  calcSetNeuromuscularStress,
  type SetLoadInput,
} from "./strengthWorkload";
import { mergeCatalogExerciseRows } from "./supabase-data";
import {
  mapExerciseToSupabasePayload,
  mapSupabaseExerciseRow,
  type SupabaseExerciseRow,
} from "./supabase-mappers";
import { applyEffortPresetToBlockItem } from "./workoutBuilderParser";
import type { Block } from "./training";

describe("v7 Supabase exercise catalog sync", () => {
  it("defines the 9 exact v7 category labels and v7 catalog version", () => {
    assert.equal(EXERCISE_CATALOG_VERSION, "v7");
    assert.deepEqual(V7_EXERCISE_CATEGORIES, [
      "Warm-Up - Soft Tissue",
      "Warm-Up - Dynamic",
      "Warm-Up - Shoulder",
      "Mobility - Stretching",
      "Mobility - Thoracic",
      "Mobility - Core/Hip",
      "Core - Lateral",
      "Core - Anterior",
      "Core - Stability",
    ]);
  });

  it("maps every v7 public.exercises column and round-trips safely", () => {
    const row: SupabaseExerciseRow = {
      id: "v7-mp-thoracic",
      coach_id: null,
      is_stock: true,
      catalog_version: "v7",
      name: "Open Book Thoracic Rotation",
      category: "Mobility - Thoracic",
      e_tier: 0,
      m_tier: 0.25,
      default_effort_mode: "MP",
      de_sub_type: null,
      is_unilateral: true,
      implement_count: 1,
      rep_multiplier: 1,
      f_struct: 0,
      f_bw: 0,
      base_intensity: 0.3,
      default_plyo_rating: null,
      requires_weight: false,
      default_load_type: "none",
      default_tracking_mode: "interval",
      default_reps: "8/side",
      default_rest_seconds: 15,
      default_work_seconds: 40,
      default_interval_seconds: 55,
      default_attributes: ["interval"],
      description: "Controlled thoracic rotation.",
      gif_url: "https://cdn.example.com/open-book.gif",
      youtube_url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
    };

    const mapped = mapSupabaseExerciseRow(row);
    assert.equal(mapped.isStock, true);
    assert.equal(mapped.catalogVersion, "v7");
    assert.equal(mapped.subCategory, "Mobility - Thoracic");
    assert.equal(mapped.category, "Mobility/Isometric");
    assert.equal(mapped.defaultEffort, "Movement Prep (MP)");
    assert.equal(mapped.defaultTrackingMode, "interval");
    assert.deepEqual(mapped.defaultAttributes, ["interval"]);
    assert.equal(mapped.defaultLoadType, "none");
    assert.equal(mapped.requiresWeight, false);
    assert.equal(mapped.defaultReps, "8/side");
    assert.equal(mapped.defaultRestSeconds, 15);
    assert.equal(mapped.defaultWorkSeconds, 40);
    assert.equal(mapped.defaultIntervalSeconds, 55);
    assert.equal(mapped.eTier, 0);
    assert.equal(mapped.mTier, 0.25);
    assert.equal(mapped.fStruct, 0);
    assert.equal(mapped.bodyweightFactor, 0);
    assert.equal(mapped.baseIntensity, 0.3);
    assert.equal(mapped.isUnilateral, true);
    assert.equal(mapped.implementCount, 1);
    assert.equal(mapped.repMultiplier, 1);
    assert.equal(mapped.description, "Controlled thoracic rotation.");
    assert.equal(mapped.gifUrl, "https://cdn.example.com/open-book.gif");
    assert.equal(mapped.previewGifUrl, "https://cdn.example.com/open-book.gif");
    assert.equal(mapped.youtubeUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
    assert.equal(mapped.videoUrl, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");

    const payload = mapExerciseToSupabasePayload(mapped, "coach-1");
    assert.equal(payload.category, "Mobility - Thoracic");
    assert.equal(payload.default_tracking_mode, "interval");
    assert.equal(payload.default_work_seconds, 40);
    assert.equal(payload.default_interval_seconds, 55);
    assert.equal(payload.gif_url, "https://cdn.example.com/open-book.gif");
    assert.equal(payload.youtube_url, "https://www.youtube.com/watch?v=dQw4w9WgXcQ");
  });

  it("preserves all 9 v7 sub-category strings verbatim on map", () => {
    for (const subCat of V7_EXERCISE_CATEGORIES) {
      const mapped = mapSupabaseExerciseRow({
        id: `ex-${subCat}`,
        coach_id: null,
        is_stock: true,
        catalog_version: "v7",
        name: `Sample ${subCat}`,
        category: subCat,
        e_tier: 0,
        m_tier: 0.25,
        default_effort_mode: "MP",
        de_sub_type: null,
        is_unilateral: false,
        default_plyo_rating: null,
      });
      assert.equal(mapped.subCategory, subCat);
    }
  });

  it("merges v7 stock rows with custom coach rows while filtering out stale non-v7 stock rows", () => {
    const baseRow = (overrides: Partial<SupabaseExerciseRow>): SupabaseExerciseRow => ({
      id: "id",
      coach_id: null,
      is_stock: true,
      catalog_version: "v7",
      name: "Exercise",
      e_tier: 0,
      m_tier: 0.25,
      default_effort_mode: "MP",
      de_sub_type: null,
      is_unilateral: false,
      default_plyo_rating: null,
      ...overrides,
    });

    const merged = mergeCatalogExerciseRows(
      [
        baseRow({ id: "stock-v7-b", name: "Cat-Cow", catalog_version: "v7" }),
        baseRow({ id: "stock-v6-old", name: "Old V6 Stretch", catalog_version: "v6" }),
        baseRow({ id: "stock-dup", name: "Duplicate", catalog_version: "v7" }),
      ],
      [
        baseRow({
          id: "custom-a",
          name: "Coach Mobility Flow",
          coach_id: "coach-1",
          is_stock: false,
          catalog_version: null,
        }),
        baseRow({
          id: "stock-dup",
          name: "Duplicate Custom Override",
          coach_id: "coach-1",
          is_stock: false,
          catalog_version: null,
        }),
      ],
    );

    assert.deepEqual(
      merged.map((r) => r.id),
      ["stock-v7-b", "custom-a", "stock-dup"],
    );
    assert.equal(merged.find((r) => r.id === "stock-dup")?.name, "Duplicate Custom Override");
    assert.equal(merged.find((r) => r.id === "stock-v6-old"), undefined);
  });

  it("respects requires_weight=false when defaultLoadType is none while honoring explicit overrides", () => {
    assert.equal(
      exerciseRequiresWeight(
        { percent: null, sets: [{ weight: null }] },
        { requiresWeight: false, defaultLoadType: "none", loadBasis: "external_only" },
      ),
      false,
    );
    assert.equal(
      exerciseRequiresWeight(
        { percent: null, sets: [{ weight: 25 }] },
        { requiresWeight: false, defaultLoadType: "none", loadBasis: "external_only" },
      ),
      true,
    );
    assert.equal(
      exerciseRequiresWeight(
        { percent: 60, sets: [{ weight: null }] },
        { requiresWeight: false, defaultLoadType: "none", loadBasis: "1rm" },
      ),
      true,
    );
  });

  it("prefers v7 defaultIntervalSeconds and defaultWorkSeconds in MP builder presets", () => {
    const ex = mapSupabaseExerciseRow({
      id: "ex-v7-mp",
      coach_id: null,
      is_stock: true,
      catalog_version: "v7",
      name: "90/90 Hip Switch",
      category: "Mobility - Core/Hip",
      e_tier: 0,
      m_tier: 0.25,
      default_effort_mode: "MP",
      de_sub_type: null,
      is_unilateral: true,
      default_plyo_rating: null,
      requires_weight: false,
      default_load_type: "none",
      default_tracking_mode: "interval",
      default_work_seconds: 40,
      default_rest_seconds: 20,
      default_interval_seconds: 60,
    });

    assert.equal(resolveDefaultMpWorkSeconds(ex), 40);
    assert.equal(resolveDefaultMpIntervalSeconds(ex), 60);
    assert.deepEqual(deriveBankFallbackAttributes(ex), ["interval"]);

    const starter: Block = {
      id: "b-1",
      exercise: ex.name,
      percent: null,
      effort: "RE",
      effortMode: "RE",
      roundInterval: null,
      sets: [{ reps: 8, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 }],
    };

    const mpBlock = applyEffortPresetToBlockItem(starter, 0, "movement", [ex]);
    assert.equal(mpBlock.effortMode, "MP");
    assert.equal(mpBlock.sets[0]?.intervalSec, 60);
    assert.equal(mpBlock.sets[0]?.weight, null);
  });

  it("enforces MP zero neuro/unloaded-mech and 0.25*durationMinutes met stress without false unilateral 1.7x", () => {
    const mpSet: SetLoadInput = {
      exerciseName: "Thoracic Open Book",
      effortMode: "MP",
      eTier: 0,
      mTier: 0.25,
      reps: 1,
      workSeconds: 120,
      externalLoad: 0,
    };
    assert.equal(calcSetNeuromuscularStress(mpSet), 0);
    assert.equal(calcSetMechanicalStress(mpSet), 0);
    assert.equal(calcSetMetabolicStress(mpSet), 0.5);

    const baseRaise: SetLoadInput = {
      exerciseName: "DB Multi-Way Raise",
      effortMode: "RE",
      eTier: 0.4,
      fStruct: 0.4,
      mTier: 0.45,
      isUnilateral: false,
      implementCount: 2,
      repMultiplier: 1,
      reps: 10,
      externalLoad: 15,
    };
    const multiRaise: SetLoadInput = { ...baseRaise, repMultiplier: 3 };
    assert.equal(calcSetNeuromuscularStress(multiRaise), calcSetNeuromuscularStress(baseRaise));
    assert.ok(
      Math.abs(calcSetMetabolicStress(multiRaise) / calcSetMetabolicStress(baseRaise) - 3) < 1e-6,
    );
  });

  it("clears legacy exercise catalog localStorage keys safely", () => {
    const store = new Map<string, string>();
    for (const key of LEGACY_EXERCISE_LIBRARY_STORAGE_KEYS) {
      store.set(key, JSON.stringify({ customExercises: [] }));
    }
    const prevWindow = (globalThis as { window?: unknown }).window;
    (globalThis as { window?: unknown }).window = {
      localStorage: {
        removeItem: (k: string) => store.delete(k),
      },
    };
    try {
      clearLegacyExerciseCatalogCache();
      for (const key of LEGACY_EXERCISE_LIBRARY_STORAGE_KEYS) {
        assert.equal(store.has(key), false);
      }
    } finally {
      if (prevWindow === undefined) {
        delete (globalThis as { window?: unknown }).window;
      } else {
        (globalThis as { window?: unknown }).window = prevWindow;
      }
    }
  });
});
