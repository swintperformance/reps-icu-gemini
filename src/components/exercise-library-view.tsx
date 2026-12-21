import { useMemo, useState, type ReactNode } from "react";
import { BookOpen, Check, Copy, Pencil, Play, Plus, Search, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ExerciseVideoModal } from "@/components/exercise-video-modal";
import {
  DEFAULT_EFFORT_OPTIONS,
  EXERCISE_CATEGORIES,
  EXERCISE_LOAD_BASIS_OPTIONS,
  EXERCISE_TIER_PRESETS,
  compactEffortBadge,
  effortLabelToMode,
  inferExerciseDefaultsFromName,
  isSafeMediaUrl,
  loadBasisLabel,
  type CreateCustomExerciseInput,
  type DefaultEffortLabel,
  type Exercise,
  type ExerciseCategory,
  type ExerciseLoadBasis,
} from "@/lib/exercise-library";
import type { BuilderDeSubType } from "@/lib/training";

export type SourceFilter = "all" | "stock" | "custom";
export type EffortFilter = "all" | "ME" | "RE" | "DE" | "MP";

export function ExerciseLibraryView({
  exercises,
  editorTarget,
  onOpenEditor,
  onCloseEditor,
  onSaveExercise,
  onCreateCustomExercise,
  onDuplicateExercise,
  onDeleteExercise,
  onNotice,
}: {
  exercises: Exercise[];
  editorTarget: Exercise | "new" | null;
  onOpenEditor: (target: Exercise | "new") => void;
  onCloseEditor: () => void;
  onSaveExercise: (exercise: Exercise) => void;
  onCreateCustomExercise: (input: CreateCustomExerciseInput) => Exercise;
  onDuplicateExercise: (source: Exercise) => Exercise;
  onDeleteExercise: (id: string) => void;
  onNotice?: (message: string) => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [effortFilter, setEffortFilter] = useState<EffortFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<ExerciseCategory | "all">("all");
  const [videoModal, setVideoModal] = useState<{ name: string; url: string } | null>(null);
  const [brokenGifs, setBrokenGifs] = useState<Record<string, boolean>>({});

  const stockCount = useMemo(() => exercises.filter((e) => e.isStock).length, [exercises]);
  const customCount = useMemo(() => exercises.filter((e) => !e.isStock).length, [exercises]);

  const filteredExercises = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return exercises.filter((ex) => {
      if (sourceFilter === "stock" && !ex.isStock) return false;
      if (sourceFilter === "custom" && ex.isStock) return false;
      if (effortFilter !== "all" && effortLabelToMode(ex.defaultEffort).effortMode !== effortFilter) {
        return false;
      }
      if (categoryFilter !== "all" && ex.category !== categoryFilter) return false;
      if (!q) return true;
      return (
        ex.name.toLowerCase().includes(q) ||
        ex.category.toLowerCase().includes(q) ||
        ex.defaultEffort.toLowerCase().includes(q) ||
        compactEffortBadge(ex.defaultEffort).toLowerCase().includes(q) ||
        loadBasisLabel(ex.loadBasis).toLowerCase().includes(q)
      );
    });
  }, [exercises, searchQuery, sourceFilter, effortFilter, categoryFilter]);

  return (
    <div className="coach-builder-canvas exlib-canvas" data-testid="exercise-library-view">
      <div className="exlib-header-bar">
        <div className="exlib-summary-row">
          <div className="exlib-stat-line tabular-nums">
            <strong>{exercises.length}</strong> movements
            <span aria-hidden="true">·</span>
            <span>{stockCount} stock</span>
            <span aria-hidden="true">·</span>
            <span>{customCount} custom</span>
          </div>
        </div>
      </div>

      <div className="exlib-controls-bar">
        <label className="exlib-search-box">
          <Search size={14} className="shrink-0 text-muted-foreground" />
          <input
            suppressHydrationWarning
            type="text"
            className="exlib-search-input"
            aria-label="Search exercise library"
            placeholder="Search movements by name, category, or effort…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="coach-icon-btn"
              aria-label="Clear exercise search"
              onClick={() => setSearchQuery("")}
            >
              <X size={13} />
            </button>
          )}
        </label>

        <div className="exlib-filter-groups">
          <div className="exlib-filter-row" role="group" aria-label="Exercise source filter">
            {(
              [
                { id: "all", label: "All" },
                { id: "stock", label: "Stock" },
                { id: "custom", label: "My Custom Exercises" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={sourceFilter === tab.id}
                className={`coach-selector-btn ${sourceFilter === tab.id ? "active" : ""}`}
                onClick={() => setSourceFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="exlib-filter-row" role="group" aria-label="Exercise effort filter">
            {(
              [
                { id: "all", label: "All efforts" },
                { id: "ME", label: "ME" },
                { id: "RE", label: "RE" },
                { id: "DE", label: "DE" },
                { id: "MP", label: "MP" },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                aria-pressed={effortFilter === tab.id}
                className={`coach-selector-btn ${effortFilter === tab.id ? "active" : ""}`}
                onClick={() => setEffortFilter(tab.id)}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="exlib-filter-row" role="group" aria-label="Exercise category filter">
            <button
              type="button"
              aria-pressed={categoryFilter === "all"}
              className={`coach-selector-btn ${categoryFilter === "all" ? "active" : ""}`}
              onClick={() => setCategoryFilter("all")}
            >
              All categories
            </button>
            {EXERCISE_CATEGORIES.map((cat) => (
              <button
                key={cat}
                type="button"
                aria-pressed={categoryFilter === cat}
                className={`coach-selector-btn ${categoryFilter === cat ? "active" : ""}`}
                onClick={() => setCategoryFilter(cat)}
              >
                {cat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filteredExercises.length === 0 ? (
        <div className="exlib-empty-state">
          <BookOpen size={24} className="mx-auto mb-2 opacity-60" />
          <h3>No exercises match this filter</h3>
          <p>Try a different search term or create a custom exercise for your library.</p>
          <button
            type="button"
            className="coach-action-btn mt-3 mx-auto"
            onClick={() => onOpenEditor("new")}
          >
            <Plus size={13} />
            Create custom exercise
          </button>
        </div>
      ) : (
        <div className="exlib-table-wrap">
          <table className="exlib-table" aria-label="Exercise library table">
            <thead>
              <tr>
                <th>Movement</th>
                <th>Category</th>
                <th>Default effort</th>
                <th>Load basis</th>
                <th>E / M tiers</th>
                <th>Mechanics</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredExercises.map((ex) => (
                <tr key={ex.id} data-testid={`exercise-row-${ex.id}`}>
                  <td data-label="Movement">
                    <div className="exlib-name-cell flex items-center gap-2.5">
                      {(() => {
                        const gifUrl = isSafeMediaUrl(ex.previewGifUrl);
                        if (!gifUrl || brokenGifs[gifUrl]) return null;
                        return (
                          <img
                            src={gifUrl}
                            alt={`${ex.name} preview`}
                            className="h-9 w-9 shrink-0 rounded border border-border object-cover"
                            loading="lazy"
                            onError={() =>
                              setBrokenGifs((prev) => ({ ...prev, [gifUrl]: true }))
                            }
                          />
                        );
                      })()}
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 min-w-0">
                          <strong className="truncate">{ex.name}</strong>
                          {isSafeMediaUrl(ex.videoUrl) && (
                            <button
                              type="button"
                              className="exlib-video-link"
                              title={`Watch reference video for ${ex.name}`}
                              aria-label={`Watch reference video for ${ex.name}`}
                              onClick={() =>
                                setVideoModal({
                                  name: ex.name,
                                  url: isSafeMediaUrl(ex.videoUrl)!,
                                })
                              }
                            >
                              <Play size={12} />
                            </button>
                          )}
                        </div>
                        <span className={`exlib-origin-tag ${ex.isStock ? "stock" : "custom"}`}>
                          {ex.isStock ? "Stock" : "Custom"}
                        </span>
                      </div>
                    </div>
                  </td>
                  <td data-label="Category" className="exlib-muted-cell">
                    {ex.category}
                  </td>
                  <td data-label="Default effort">
                    <div className="exlib-effort-cell">
                      <span className="inline-flex items-center gap-1.5 font-semibold">
                        <span
                          className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide uppercase ${
                            effortLabelToMode(ex.defaultEffort).effortMode === "MP"
                              ? "bg-emerald-500/20 text-emerald-300 border border-emerald-500/40"
                              : effortLabelToMode(ex.defaultEffort).effortMode === "ME"
                                ? "bg-rose-500/15 text-rose-300 border border-rose-500/30"
                                : effortLabelToMode(ex.defaultEffort).effortMode === "DE"
                                  ? "bg-amber-500/15 text-amber-300 border border-amber-500/30"
                                  : "bg-sky-500/15 text-sky-300 border border-sky-500/30"
                          }`}
                        >
                          {compactEffortBadge(ex.defaultEffort)}
                        </span>
                        <span>{ex.defaultEffort}</span>
                      </span>
                      {ex.deSubType && (
                        <small className="exlib-sub-label">
                          {ex.deSubType.replace("DE_", "DE · ")}
                        </small>
                      )}
                    </div>
                  </td>
                  <td data-label="Load basis" className="exlib-muted-cell">
                    {loadBasisLabel(ex.loadBasis)}
                  </td>
                  <td data-label="E / M tiers" className="tabular-nums font-semibold">
                    E {ex.eTier.toFixed(2)} / M {ex.mTier.toFixed(2)}
                  </td>
                  <td data-label="Mechanics" className="exlib-muted-cell tabular-nums">
                    {ex.isUnilateral ? "Unilateral" : "Bilateral"}
                    {ex.implementCount === 2 ? " · 2× implement" : ""}
                    {(ex.repMultiplier ?? 1) > 1 ? ` · ${ex.repMultiplier}× reps` : ""}
                    {ex.plyoRating !== null ? ` · p=${ex.plyoRating.toFixed(2)}` : ""}
                    {ex.bodyweightFactor > 0 ? ` · BW ${ex.bodyweightFactor.toFixed(2)}` : ""}
                  </td>
                  <td data-label="Actions">
                    <div className="exlib-row-actions">
                      <button
                        type="button"
                        className="coach-action-btn"
                        aria-label={`Edit ${ex.name}`}
                        title={`Edit ${ex.name}`}
                        onClick={() => onOpenEditor(ex)}
                      >
                        <Pencil size={12} />
                        <span>Edit</span>
                      </button>
                      <button
                        type="button"
                        className="coach-action-btn"
                        aria-label={`Duplicate ${ex.name}`}
                        title={`Duplicate ${ex.name} to Custom`}
                        onClick={() => {
                          const created = onDuplicateExercise(ex);
                          onNotice?.(`Duplicated "${ex.name}" as "${created.name}".`);
                        }}
                      >
                        <Copy size={12} />
                        <span>Duplicate</span>
                      </button>
                      {!ex.isStock && (
                        <button
                          type="button"
                          className="coach-action-btn exlib-delete-btn"
                          aria-label={`Delete ${ex.name}`}
                          title={`Delete ${ex.name}`}
                          onClick={() => {
                            onDeleteExercise(ex.id);
                            onNotice?.(`Deleted "${ex.name}".`);
                          }}
                        >
                          <Trash2 size={12} />
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {editorTarget && (
        <ExerciseEditorModal
          value={editorTarget}
          existingExercises={exercises}
          onClose={onCloseEditor}
          onSave={(draft) => {
            if (editorTarget === "new") {
              const created = onCreateCustomExercise(draft);
              onCloseEditor();
              onNotice?.(`Added "${created.name}" to your Exercise Library.`);
            } else {
              const nextDeSub =
                effortLabelToMode(draft.defaultEffort).effortMode === "DE"
                  ? (draft.deSubType ?? (draft.category === "Power/Plyo" ? "DE_plyo" : "DE_loaded"))
                  : null;
              const updated: Exercise = {
                ...editorTarget,
                name: draft.name.trim(),
                category: draft.category,
                defaultEffort: draft.defaultEffort,
                loadBasis: draft.loadBasis,
                requiresWeight: draft.requiresWeight,
                eTier: draft.eTier,
                fStruct: draft.fStruct,
                mTier: draft.mTier,
                isUnilateral: draft.isUnilateral,
                implementCount: draft.implementCount,
                repMultiplier: draft.repMultiplier,
                baseIntensity: draft.baseIntensity,
                defaultReps: draft.defaultReps.trim() || null,
                defaultRestSeconds: draft.defaultRestSeconds,
                plyoRating: draft.plyoRating,
                bodyweightFactor: draft.bodyweightFactor,
                ...(draft.description.trim() ? { description: draft.description.trim() } : {}),
                ...(draft.previewGifUrl.trim() ? { previewGifUrl: draft.previewGifUrl.trim() } : {}),
                ...(draft.videoUrl?.trim() ? { videoUrl: draft.videoUrl.trim() } : {}),
                ...(nextDeSub ? { deSubType: nextDeSub } : {}),
              };
              if (!draft.description.trim()) delete updated.description;
              if (!draft.previewGifUrl.trim()) delete updated.previewGifUrl;
              if (!draft.videoUrl?.trim()) delete updated.videoUrl;
              if (!nextDeSub) delete updated.deSubType;
              onSaveExercise(updated);
              onCloseEditor();
              onNotice?.(`Saved "${updated.name}".`);
            }
          }}
        />
      )}
      <ExerciseVideoModal
        open={Boolean(videoModal)}
        onOpenChange={(open) => {
          if (!open) setVideoModal(null);
        }}
        exerciseName={videoModal?.name ?? ""}
        videoUrl={videoModal?.url}
      />
    </div>
  );
}

type EditorDraft = {
  name: string;
  category: ExerciseCategory;
  defaultEffort: DefaultEffortLabel;
  loadBasis: ExerciseLoadBasis;
  requiresWeight: boolean;
  eTier: number;
  fStruct: number;
  mTier: number;
  isUnilateral: boolean;
  implementCount: 1 | 2;
  repMultiplier: number;
  baseIntensity: number | null;
  defaultReps: string;
  defaultRestSeconds: number | null;
  plyoRating: number | null;
  bodyweightFactor: number;
  deSubType: BuilderDeSubType | null;
  description: string;
  previewGifUrl: string;
  videoUrl: string;
};

function ModalField({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className="input-label">{label}</span>
      {children}
    </label>
  );
}

export function ExerciseEditorModal({
  value,
  existingExercises,
  onClose,
  onSave,
}: {
  value: Exercise | "new";
  existingExercises: Exercise[];
  onClose: () => void;
  onSave: (draft: EditorDraft) => void;
}) {
  const [form, setForm] = useState<EditorDraft>(() => {
    if (value === "new") {
      return {
        name: "",
        category: "Strength",
        defaultEffort: "Repetition Effort (RE)",
        loadBasis: "external_only",
        requiresWeight: true,
        eTier: 0.85,
        fStruct: 0.85,
        mTier: 1.0,
        isUnilateral: false,
        implementCount: 1,
        repMultiplier: 1,
        baseIntensity: null,
        defaultReps: "",
        defaultRestSeconds: null,
        plyoRating: null,
        bodyweightFactor: 0,
        deSubType: null,
        description: "",
        previewGifUrl: "",
        videoUrl: "",
      };
    }
    return {
      name: value.name,
      category: value.category,
      defaultEffort: value.defaultEffort,
      loadBasis: value.loadBasis,
      requiresWeight: Boolean(
        value.requiresWeight ||
          (value.defaultLoadType && value.defaultLoadType.trim().toLowerCase() !== "none") ||
          value.loadBasis === "1rm" ||
          value.loadBasis === "external_only",
      ),
      eTier: value.eTier,
      fStruct: value.fStruct ?? value.eTier,
      mTier: value.mTier,
      isUnilateral: value.isUnilateral,
      implementCount: value.implementCount ?? 1,
      repMultiplier: value.repMultiplier ?? 1,
      baseIntensity: value.baseIntensity ?? null,
      defaultReps: value.defaultReps ?? "",
      defaultRestSeconds: value.defaultRestSeconds ?? null,
      plyoRating: value.plyoRating,
      bodyweightFactor: value.bodyweightFactor,
      deSubType: value.deSubType ?? null,
      description: value.description ?? "",
      previewGifUrl: value.previewGifUrl ?? "",
      videoUrl: value.videoUrl ?? "",
    };
  });
  const [presetId, setPresetId] = useState("");
  const [error, setError] = useState("");

  const effortModeInfo = effortLabelToMode(form.defaultEffort);

  const applyPreset = (id: string) => {
    setPresetId(id);
    const preset = EXERCISE_TIER_PRESETS.find((p) => p.id === id);
    if (!preset) return;
    setForm((prev) => ({
      ...prev,
      eTier: preset.eTier,
      fStruct: preset.eTier,
      mTier: preset.mTier,
      plyoRating: preset.plyoRating,
      bodyweightFactor: preset.bodyweightFactor,
      deSubType: preset.deSubType ?? prev.deSubType,
    }));
  };

  const handleAutoDetectFromName = () => {
    if (!form.name.trim()) return;
    const inferred = inferExerciseDefaultsFromName(form.name);
    setForm((prev) => ({
      ...prev,
      category: inferred.category,
      defaultEffort: inferred.defaultEffort,
      loadBasis: inferred.loadBasis,
      eTier: inferred.eTier,
      fStruct: inferred.fStruct ?? inferred.eTier,
      mTier: inferred.mTier,
      isUnilateral: inferred.isUnilateral,
      implementCount: inferred.implementCount,
      repMultiplier: inferred.repMultiplier ?? 1,
      plyoRating: inferred.plyoRating,
      bodyweightFactor: inferred.bodyweightFactor,
      deSubType: inferred.deSubType ?? null,
    }));
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="modal-wide exlib-dark-modal">
        <DialogTitle>
          {value === "new" ? "Create custom exercise" : `Edit exercise · ${value.name}`}
        </DialogTitle>
        <DialogDescription className="dialog-subtitle">
          {value !== "new" && value.isStock
            ? "Stock exercise overrides are saved cleanly without altering existing workouts."
            : "Configure category, default effort, load basis, and calibrated workload tiers."}
        </DialogDescription>

        <form
          className="mt-2"
          onSubmit={(e) => {
            e.preventDefault();
            const cleanName = form.name.trim();
            if (!cleanName) {
              setError("Exercise name is required.");
              return;
            }
            const conflict = existingExercises.some(
              (ex) =>
                ex.name.trim().toLowerCase() === cleanName.toLowerCase() &&
                (value === "new" || ex.id !== value.id),
            );
            if (conflict) {
              setError("An exercise with this name already exists in your library.");
              return;
            }
            onSave({ ...form, name: cleanName });
          }}
        >
          <div className="flex items-end gap-2">
            <div className="flex-1 min-w-0">
              <ModalField label="Exercise name">
                <input
                  className="input"
                  aria-label="Exercise name"
                  required
                  placeholder="e.g. Cossack Squat"
                  value={form.name}
                  onChange={(e) => {
                    setError("");
                    setForm((prev) => ({ ...prev, name: e.target.value }));
                  }}
                />
              </ModalField>
            </div>
            {value === "new" && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-10 shrink-0"
                onClick={handleAutoDetectFromName}
              >
                Auto-fill tiers
              </Button>
            )}
          </div>

          <div className="form-grid">
            <ModalField label="Category">
              <select
                className="input"
                aria-label="Exercise category"
                value={form.category}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, category: e.target.value as ExerciseCategory }))
                }
              >
                {EXERCISE_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </ModalField>

            <ModalField label="Default effort level">
              <select
                className="input"
                aria-label="Default effort level"
                value={form.defaultEffort}
                onChange={(e) => {
                  const nextDefault = e.target.value as DefaultEffortLabel;
                  const nextMode = effortLabelToMode(nextDefault).effortMode;
                  setForm((prev) => ({
                    ...prev,
                    defaultEffort: nextDefault,
                    deSubType:
                      nextMode === "DE"
                        ? (prev.deSubType ??
                          (prev.category === "Power/Plyo" ? "DE_plyo" : "DE_loaded"))
                        : null,
                    loadBasis:
                      nextDefault === "Isometric / Mobility" || nextDefault === "Movement Prep (MP)"
                        ? "time_only"
                        : prev.loadBasis,
                  }));
                }}
              >
                {DEFAULT_EFFORT_OPTIONS.map((opt) => (
                  <option key={opt} value={opt}>
                    {opt}
                  </option>
                ))}
              </select>
            </ModalField>

            <ModalField label="Load basis">
              <select
                className="input"
                aria-label="Load basis"
                value={form.loadBasis}
                onChange={(e) => {
                  const nextBasis = e.target.value as ExerciseLoadBasis;
                  setForm((prev) => ({
                    ...prev,
                    loadBasis: nextBasis,
                    requiresWeight: nextBasis === "1rm" || nextBasis === "external_only" ? true : prev.requiresWeight,
                  }));
                }}
              >
                {EXERCISE_LOAD_BASIS_OPTIONS.map((basis) => (
                  <option key={basis} value={basis}>
                    {loadBasisLabel(basis)}
                  </option>
                ))}
              </select>
            </ModalField>

            <label className="flex items-center gap-2 text-xs font-medium pt-5 cursor-pointer">
              <input
                type="checkbox"
                checked={form.requiresWeight}
                aria-label="Requires weight column"
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, requiresWeight: e.target.checked }))
                }
              />
              <span>Requires weight input</span>
            </label>

            <ModalField label="Laterality">
              <select
                className="input"
                aria-label="Laterality"
                value={form.isUnilateral ? "unilateral" : "bilateral"}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, isUnilateral: e.target.value === "unilateral" }))
                }
              >
                <option value="bilateral">Bilateral</option>
                <option value="unilateral">Unilateral</option>
              </select>
            </ModalField>

            <ModalField label="Implements (per-implement weight/1RM)">
              <select
                className="input"
                aria-label="Implements"
                value={String(form.implementCount)}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, implementCount: e.target.value === "2" ? 2 : 1 }))
                }
              >
                <option value="1">1 · Barbell / Single implement</option>
                <option value="2">2 · Dual DB / KB (weight &amp; 1RM per arm)</option>
              </select>
            </ModalField>
          </div>

          {effortModeInfo.effortMode === "DE" && (
            <ModalField label="Dynamic effort subtype">
              <select
                className="input"
                aria-label="Dynamic effort subtype"
                value={form.deSubType ?? "DE_loaded"}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    deSubType: e.target.value as BuilderDeSubType,
                  }))
                }
              >
                <option value="DE_loaded">DE · Loaded (Barbell speed)</option>
                <option value="DE_plyo">DE · Plyometric (Jumps / Bounds)</option>
                <option value="DE_ballistic">DE · Ballistic (Med Ball / Throws)</option>
              </select>
            </ModalField>
          )}

          <ModalField label="Stress / tier preset">
            <select
              className="input"
              aria-label="Stress tier preset"
              value={presetId}
              onChange={(e) => applyPreset(e.target.value)}
            >
              <option value="">Choose preset to populate E / M tiers…</option>
              {EXERCISE_TIER_PRESETS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label}
                </option>
              ))}
            </select>
          </ModalField>

          <div className="form-grid">
            <ModalField label="E-Tier (Neural / Eccentric)">
              <input
                className="input tabular-nums"
                type="number"
                min="0"
                max="3"
                step="0.05"
                aria-label="E-Tier"
                value={form.eTier}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, eTier: Math.max(0, Number(e.target.value) || 0) }))
                }
              />
            </ModalField>

            <ModalField label="M-Tier (Metabolic)">
              <input
                className="input tabular-nums"
                type="number"
                min="0"
                max="3"
                step="0.05"
                aria-label="M-Tier"
                value={form.mTier}
                onChange={(e) =>
                  setForm((prev) => ({ ...prev, mTier: Math.max(0, Number(e.target.value) || 0) }))
                }
              />
            </ModalField>

            <ModalField label="Plyo rating (optional)">
              <input
                className="input tabular-nums"
                type="number"
                min="0"
                max="2"
                step="0.02"
                placeholder="None"
                aria-label="Plyo rating"
                value={form.plyoRating ?? ""}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    plyoRating: e.target.value === "" ? null : Math.max(0, Number(e.target.value)),
                  }))
                }
              />
            </ModalField>

            <ModalField label="Bodyweight factor">
              <input
                className="input tabular-nums"
                type="number"
                min="0"
                max="1.5"
                step="0.05"
                aria-label="Bodyweight factor"
                value={form.bodyweightFactor}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    bodyweightFactor: Math.max(0, Number(e.target.value) || 0),
                  }))
                }
              />
            </ModalField>
          </div>

          <div className="form-grid">
            <ModalField label="Rep multiplier (e.g. 2 or 3-way)">
              <input
                className="input tabular-nums"
                type="number"
                min="1"
                max="10"
                step="1"
                aria-label="Rep multiplier"
                value={form.repMultiplier}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    repMultiplier: Math.max(1, Number(e.target.value) || 1),
                  }))
                }
              />
            </ModalField>

            <ModalField label="Base intensity (optional, 0–1)">
              <input
                className="input tabular-nums"
                type="number"
                min="0"
                max="1"
                step="0.05"
                placeholder="Auto"
                aria-label="Base intensity"
                value={form.baseIntensity ?? ""}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    baseIntensity:
                      e.target.value === "" ? null : Math.max(0, Math.min(1, Number(e.target.value))),
                  }))
                }
              />
            </ModalField>

            <ModalField label="Default reps (optional)">
              <input
                className="input"
                type="text"
                placeholder="e.g. 8-10"
                aria-label="Default reps"
                value={form.defaultReps}
                onChange={(e) => setForm((prev) => ({ ...prev, defaultReps: e.target.value }))}
              />
            </ModalField>

            <ModalField label="Default rest sec (optional)">
              <input
                className="input tabular-nums"
                type="number"
                min="0"
                max="600"
                step="5"
                placeholder="Auto"
                aria-label="Default rest seconds"
                value={form.defaultRestSeconds ?? ""}
                onChange={(e) =>
                  setForm((prev) => ({
                    ...prev,
                    defaultRestSeconds:
                      e.target.value === "" ? null : Math.max(0, Number(e.target.value)),
                  }))
                }
              />
            </ModalField>
          </div>

          <ModalField label="Description (optional)">
            <textarea
              className="input min-h-[64px] py-2"
              placeholder="Coaching cues or execution notes…"
              aria-label="Description"
              value={form.description}
              onChange={(e) => setForm((prev) => ({ ...prev, description: e.target.value }))}
            />
          </ModalField>

          <ModalField label="Preview GIF URL (optional)">
            <input
              className="input"
              type="url"
              placeholder="https://…"
              aria-label="Preview GIF URL"
              value={form.previewGifUrl}
              onChange={(e) => setForm((prev) => ({ ...prev, previewGifUrl: e.target.value }))}
            />
          </ModalField>

          <ModalField label="Video URL (optional)">
            <input
              className="input"
              type="url"
              placeholder="https://youtube.com/watch?v=…"
              aria-label="Video URL"
              value={form.videoUrl}
              onChange={(e) => setForm((prev) => ({ ...prev, videoUrl: e.target.value }))}
            />
          </ModalField>

          {error && (
            <p className="text-destructive text-xs mt-3 font-medium" role="alert">
              {error}
            </p>
          )}

          <div className="form-actions">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">
              <Check size={14} />
              {value === "new" ? "Create exercise" : "Save changes"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
