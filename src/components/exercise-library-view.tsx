import { useEffect, useMemo, useState } from "react";
import { BookOpen, Check, Lock, Play, RotateCcw, Search, SlidersHorizontal, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { ExerciseVideoModal } from "@/components/exercise-video-modal";
import {
  COACH_EXERCISE_ATTRIBUTE_LABELS,
  COACH_EXERCISE_ATTRIBUTE_TOKENS,
  EXERCISE_CATEGORIES,
  V7_EXERCISE_CATEGORIES,
  compactEffortBadge,
  effortLabelToMode,
  isSafeMediaUrl,
  loadBasisLabel,
  normalizeCoachAttributeTokens,
  resolveEffectiveDefaultAttributes,
  resolveExerciseFStruct,
  type CoachExerciseAttributeToken,
  type Exercise,
  type ExerciseCategory,
  type V7ExerciseCategory,
} from "@/lib/exercise-library";

export type SourceFilter = "all" | "stock" | "custom";
export type EffortFilter = "all" | "ME" | "RE" | "DE" | "MP";

export function ExerciseLibraryView({
  exercises,
  coachExerciseDefaults = {},
  editorTarget,
  onOpenEditor,
  onCloseEditor,
  onSaveCoachDefaults,
  onResetCoachDefaults,
  onNotice,
}: {
  exercises: Exercise[];
  coachExerciseDefaults?: Record<string, CoachExerciseAttributeToken[]>;
  editorTarget: Exercise | "new" | null;
  onOpenEditor: (target: Exercise) => void;
  onCloseEditor: () => void;
  onSaveCoachDefaults?: (
    exerciseId: string,
    tokens: CoachExerciseAttributeToken[],
  ) => Promise<{ ok: boolean; error: string | null }> | void;
  onResetCoachDefaults?: (
    exerciseId: string,
  ) => Promise<{ ok: boolean; error: string | null }> | void;
  onNotice?: (message: string) => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [sourceFilter, setSourceFilter] = useState<SourceFilter>("all");
  const [effortFilter, setEffortFilter] = useState<EffortFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState<ExerciseCategory | "all">("all");
  const [subCategoryFilter, setSubCategoryFilter] = useState<V7ExerciseCategory | "all">("all");
  const [videoModal, setVideoModal] = useState<{ name: string; url: string } | null>(null);
  const [brokenGifs, setBrokenGifs] = useState<Record<string, boolean>>({});

  const stockCount = useMemo(() => exercises.filter((e) => e.isStock).length, [exercises]);
  const overrideCount = useMemo(
    () =>
      exercises.filter(
        (e) => !e.isStock || Boolean(coachExerciseDefaults[e.id]?.length),
      ).length,
    [exercises, coachExerciseDefaults],
  );

  const filteredExercises = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return exercises.filter((ex) => {
      if (sourceFilter === "stock" && !ex.isStock) return false;
      if (sourceFilter === "custom" && ex.isStock && !coachExerciseDefaults[ex.id]?.length) {
        return false;
      }
      if (
        effortFilter !== "all" &&
        effortLabelToMode(ex.defaultEffort).effortMode !== effortFilter
      ) {
        return false;
      }
      if (categoryFilter !== "all" && ex.category !== categoryFilter) return false;
      if (
        subCategoryFilter !== "all" &&
        (ex.subCategory?.trim().toLowerCase() ?? "") !== subCategoryFilter.toLowerCase()
      ) {
        return false;
      }
      if (!q) return true;
      const effectiveAttrs = resolveEffectiveDefaultAttributes(ex, coachExerciseDefaults[ex.id]);
      const attrMatch = effectiveAttrs.some((token) =>
        COACH_EXERCISE_ATTRIBUTE_LABELS[token].toLowerCase().includes(q),
      );
      return (
        ex.name.toLowerCase().includes(q) ||
        ex.category.toLowerCase().includes(q) ||
        (ex.subCategory?.toLowerCase().includes(q) ?? false) ||
        ex.defaultEffort.toLowerCase().includes(q) ||
        compactEffortBadge(ex.defaultEffort).toLowerCase().includes(q) ||
        loadBasisLabel(ex.loadBasis).toLowerCase().includes(q) ||
        attrMatch
      );
    });
  }, [
    exercises,
    coachExerciseDefaults,
    searchQuery,
    sourceFilter,
    effortFilter,
    categoryFilter,
    subCategoryFilter,
  ]);

  const activeEditorExercise = editorTarget && editorTarget !== "new" ? editorTarget : null;

  return (
    <div className="coach-builder-canvas exlib-canvas" data-testid="exercise-library-view">
      <div className="exlib-header-bar">
        <div className="exlib-summary-row">
          <div className="exlib-stat-line tabular-nums">
            <strong>{exercises.length}</strong> movements
            <span aria-hidden="true">·</span>
            <span>{stockCount} global bank</span>
            <span aria-hidden="true">·</span>
            <span>
              {overrideCount} coach {overrideCount === 1 ? "override" : "overrides"}
            </span>
          </div>
          <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
            <Lock size={12} aria-hidden="true" />
            Formula metrics locked globally
          </span>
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
            placeholder="Search movements by name, category, effort, or attributes…"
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
                { id: "stock", label: "Global Bank" },
                { id: "custom", label: "With My Overrides" },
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

          <div
            className="exlib-filter-row flex-wrap"
            role="group"
            aria-label="v7 exercise sub-category filter"
          >
            <button
              type="button"
              aria-pressed={subCategoryFilter === "all"}
              className={`coach-selector-btn ${subCategoryFilter === "all" ? "active" : ""}`}
              onClick={() => setSubCategoryFilter("all")}
            >
              All sub-categories
            </button>
            {V7_EXERCISE_CATEGORIES.map((subCat) => (
              <button
                key={subCat}
                type="button"
                aria-pressed={subCategoryFilter === subCat}
                className={`coach-selector-btn ${subCategoryFilter === subCat ? "active" : ""}`}
                onClick={() => setSubCategoryFilter(subCat)}
              >
                {subCat}
              </button>
            ))}
          </div>
        </div>
      </div>

      {filteredExercises.length === 0 ? (
        <div className="exlib-empty-state">
          <BookOpen size={24} className="mx-auto mb-2 opacity-60" />
          <h3>No exercises match this filter</h3>
          <p>Try a different search term or reset your active filters.</p>
        </div>
      ) : (
        <div className="exlib-table-wrap">
          <table className="exlib-table" aria-label="Exercise library table">
            <thead>
              <tr>
                <th>Movement</th>
                <th>Category</th>
                <th>Default effort</th>
                <th>Default attributes</th>
                <th>E / M tiers</th>
                <th>Mechanics</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredExercises.map((ex) => {
                const coachOverride = coachExerciseDefaults[ex.id];
                const hasOverride = Boolean(coachOverride && coachOverride.length > 0);
                const effectiveAttrs = resolveEffectiveDefaultAttributes(ex, coachOverride);

                return (
                  <tr key={ex.id} data-testid={`exercise-row-${ex.id}`}>
                    <td data-label="Movement">
                      <div className="exlib-name-cell flex items-center gap-2.5">
                        {(() => {
                          const gifUrl = isSafeMediaUrl(ex.gifUrl ?? ex.previewGifUrl);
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
                            {(() => {
                              const safeVideo = isSafeMediaUrl(ex.youtubeUrl ?? ex.videoUrl);
                              if (!safeVideo) return null;
                              return (
                                <button
                                  type="button"
                                  className="exlib-video-link"
                                  title={`Watch reference video for ${ex.name}`}
                                  aria-label={`Watch reference video for ${ex.name}`}
                                  onClick={() =>
                                    setVideoModal({
                                      name: ex.name,
                                      url: safeVideo,
                                    })
                                  }
                                >
                                  <Play size={12} />
                                </button>
                              );
                            })()}
                          </div>
                          <span className={`exlib-origin-tag ${ex.isStock ? "stock" : "custom"}`}>
                            {ex.isStock ? "Global bank" : "Custom"}
                          </span>
                        </div>
                      </div>
                    </td>
                    <td data-label="Category" className="exlib-muted-cell">
                      {ex.subCategory || ex.category}
                    </td>
                    <td data-label="Default effort">
                      <div className="exlib-effort-cell">
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[10px] font-bold tracking-wide uppercase ${
                              effortLabelToMode(ex.defaultEffort).effortMode === "MP"
                                ? "bg-orange-500/20 text-orange-300 border border-orange-500/40"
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
                    <td data-label="Default attributes">
                      <div className="flex flex-col gap-1">
                        <span className="text-xs font-medium text-foreground">
                          {effectiveAttrs
                            .map((token) => COACH_EXERCISE_ATTRIBUTE_LABELS[token])
                            .join(" · ")}
                        </span>
                        <span className="text-[11px] text-muted-foreground">
                          {hasOverride ? "Coach override" : "Bank default"}
                        </span>
                      </div>
                    </td>
                    <td data-label="E / M tiers" className="tabular-nums font-semibold">
                      E {ex.eTier.toFixed(2)} / M {ex.mTier.toFixed(2)}
                    </td>
                    <td data-label="Mechanics" className="exlib-muted-cell tabular-nums">
                      {ex.isUnilateral ? "Single-limb" : "Bilateral"}
                      {ex.implementCount === 2 ? " · 2-Implement" : ""}
                      {(ex.repMultiplier ?? 1) > 1 ? ` · ${ex.repMultiplier}× reps` : ""}
                      {ex.plyoRating !== null ? ` · p=${ex.plyoRating.toFixed(2)}` : ""}
                      {ex.bodyweightFactor > 0 ? ` · F_bw ${ex.bodyweightFactor.toFixed(2)}` : ""}
                    </td>
                    <td data-label="Actions">
                      <div className="exlib-row-actions">
                        <button
                          type="button"
                          className="coach-action-btn"
                          aria-label={`Configure defaults for ${ex.name}`}
                          title={`Configure default attributes for ${ex.name}`}
                          onClick={() => onOpenEditor(ex)}
                        >
                          <SlidersHorizontal size={12} />
                          <span>Defaults</span>
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {activeEditorExercise && (
        <ExerciseEditorModal
          value={activeEditorExercise}
          coachOverride={coachExerciseDefaults[activeEditorExercise.id] ?? null}
          onClose={onCloseEditor}
          onSaveCoachDefaults={async (exerciseId, tokens) => {
            const res = await onSaveCoachDefaults?.(exerciseId, tokens);
            if (res && !res.ok) return res;
            onCloseEditor();
            onNotice?.(`Saved default attributes for "${activeEditorExercise.name}".`);
            return { ok: true, error: null };
          }}
          onResetCoachDefaults={async (exerciseId) => {
            const res = await onResetCoachDefaults?.(exerciseId);
            if (res && !res.ok) return res;
            onNotice?.(`Reset "${activeEditorExercise.name}" to bank default attributes.`);
            return { ok: true, error: null };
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

function ReadOnlyMetric({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-md border border-border/70 bg-muted/20 px-2.5 py-2">
      <div className="text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
        {label}
      </div>
      <div className="mt-0.5 text-xs font-semibold text-foreground tabular-nums">{value}</div>
    </div>
  );
}

export function ExerciseEditorModal({
  value,
  coachOverride = null,
  onClose,
  onSaveCoachDefaults,
  onResetCoachDefaults,
}: {
  value: Exercise;
  coachOverride?: CoachExerciseAttributeToken[] | null;
  onClose: () => void;
  onSaveCoachDefaults?:
    | ((
        exerciseId: string,
        tokens: CoachExerciseAttributeToken[],
      ) => Promise<{ ok: boolean; error: string | null }> | { ok: boolean; error: string | null } | void)
    | undefined;
  onResetCoachDefaults?:
    | ((
        exerciseId: string,
      ) => Promise<{ ok: boolean; error: string | null }> | { ok: boolean; error: string | null } | void)
    | undefined;
}) {
  const bankDefaults = useMemo(
    () => resolveEffectiveDefaultAttributes(value, null),
    [value],
  );
  const normalizedOverride = useMemo(
    () => normalizeCoachAttributeTokens(coachOverride),
    [coachOverride],
  );
  const hasOverride = Boolean(normalizedOverride && normalizedOverride.length > 0);

  const [selectedTokens, setSelectedTokens] = useState<CoachExerciseAttributeToken[]>(() =>
    resolveEffectiveDefaultAttributes(value, normalizedOverride),
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setSelectedTokens(resolveEffectiveDefaultAttributes(value, normalizedOverride));
    setError("");
  }, [value, normalizedOverride]);

  const toggleToken = (token: CoachExerciseAttributeToken) => {
    setError("");
    setSelectedTokens((prev) => {
      const exists = prev.includes(token);
      if (exists) {
        if (prev.length <= 1) {
          setError("Select at least one default attribute.");
          return prev;
        }
        return prev.filter((item) => item !== token);
      }
      return COACH_EXERCISE_ATTRIBUTE_TOKENS.filter((t) => t === token || prev.includes(t));
    });
  };

  const fStruct = resolveExerciseFStruct(value);
  const baseIntensityDisplay =
    value.baseIntensity !== null && value.baseIntensity !== undefined
      ? value.baseIntensity.toFixed(2)
      : "Auto";
  const plyoDisplay =
    value.plyoRating !== null && value.plyoRating !== undefined
      ? value.plyoRating.toFixed(2)
      : "None";
  const defaultEffortDisplay = value.deSubType
    ? `${value.defaultEffort} (${value.deSubType.replace("DE_", "DE · ")})`
    : value.defaultEffort;
  const defaultLoadTypeDisplay = value.defaultLoadType?.trim() || loadBasisLabel(value.loadBasis);
  const defaultTrackingModeDisplay =
    value.defaultTrackingMode?.trim() ||
    (() => {
      if (bankDefaults.includes("interval") && !bankDefaults.includes("reps")) {
        return "Interval (Work / Rest)";
      }
      if (bankDefaults.includes("distance_or_time") && !bankDefaults.includes("reps")) {
        return "Time / Distance";
      }
      if (bankDefaults.includes("pct_1rm")) return "%1RM / Reps";
      if (bankDefaults.includes("weight")) return "Weight / Reps";
      if (bankDefaults.includes("interval")) return "Interval / Reps";
      return "Reps";
    })();

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="modal-wide exlib-dark-modal">
        <DialogTitle className="flex items-center gap-2">
          <span>{value.name}</span>
        </DialogTitle>
        <DialogDescription className="dialog-subtitle">
          Global formula metrics are locked. Customize only your coaching Default Attributes below.
        </DialogDescription>

        <form
          className="mt-3 space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const normalized = normalizeCoachAttributeTokens(selectedTokens);
            if (!normalized) {
              setError("Select at least one default attribute.");
              return;
            }
            setSaving(true);
            setError("");
            try {
              const res = await onSaveCoachDefaults?.(value.id, normalized);
              if (res && !res.ok) {
                setError(res.error ?? "Unable to save default attributes.");
                return;
              }
            } finally {
              setSaving(false);
            }
          }}
        >
          <section
            aria-label="Default Attributes"
            className="rounded-lg border border-border bg-card/60 p-3.5 space-y-3"
          >
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold text-foreground">Default Attributes</h3>
                <p className="text-xs text-muted-foreground mt-0.5">
                  {hasOverride
                    ? "Using your coach override. Saved per coach without modifying the global exercise bank."
                    : `Using bank default (${bankDefaults
                        .map((t) => COACH_EXERCISE_ATTRIBUTE_LABELS[t])
                        .join(", ")}).`}
                </p>
              </div>
              <span
                className="text-[11px] font-medium text-muted-foreground"
                data-testid="default-attributes-source"
              >
                {hasOverride ? "Coach override" : "Bank default"}
              </span>
            </div>

            <div
              className="grid grid-cols-2 sm:grid-cols-3 gap-2"
              role="group"
              aria-label="Coach default attributes"
            >
              {COACH_EXERCISE_ATTRIBUTE_TOKENS.map((token) => {
                const checked = selectedTokens.includes(token);
                const label = COACH_EXERCISE_ATTRIBUTE_LABELS[token];
                return (
                  <label
                    key={token}
                    className={`flex items-center gap-2 rounded-md border px-2.5 py-2 text-xs font-medium cursor-pointer transition-colors ${
                      checked
                        ? "border-primary bg-primary/10 text-foreground"
                        : "border-border bg-background/40 text-muted-foreground hover:text-foreground"
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      aria-label={`Default attribute ${token}`}
                      onChange={() => toggleToken(token)}
                    />
                    <span>{label}</span>
                  </label>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!hasOverride || saving}
                onClick={async () => {
                  setSaving(true);
                  setError("");
                  try {
                    const res = await onResetCoachDefaults?.(value.id);
                    if (res && !res.ok) {
                      setError(res.error ?? "Unable to reset default attributes.");
                      return;
                    }
                    setSelectedTokens(bankDefaults);
                  } finally {
                    setSaving(false);
                  }
                }}
              >
                <RotateCcw size={13} />
                Reset to bank default
              </Button>
              <span className="text-[11px] text-muted-foreground">
                Bank default: {bankDefaults.map((t) => COACH_EXERCISE_ATTRIBUTE_LABELS[t]).join(" · ")}
              </span>
            </div>
          </section>

          <section
            aria-label="Locked global formula metrics"
            data-testid="locked-formula-metrics"
            className="rounded-lg border border-border/80 bg-muted/10 p-3.5 space-y-2.5"
          >
            <div className="flex items-center gap-1.5 text-xs font-semibold text-muted-foreground">
              <Lock size={12} aria-hidden="true" />
              <span>Locked global metrics (read-only)</span>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              <ReadOnlyMetric label="Category" value={value.subCategory || value.category} />
              {value.catalogVersion && (
                <ReadOnlyMetric label="Catalog Version" value={value.catalogVersion} />
              )}
              <ReadOnlyMetric label="Default Effort Mode" value={defaultEffortDisplay} />
              <ReadOnlyMetric label="Default Load Type" value={defaultLoadTypeDisplay} />
              <ReadOnlyMetric label="Default Tracking Mode" value={defaultTrackingModeDisplay} />
              <ReadOnlyMetric
                label="Requires Weight"
                value={value.requiresWeight === undefined ? "Auto" : value.requiresWeight ? "Yes" : "No"}
              />
              {value.defaultReps && (
                <ReadOnlyMetric label="Default Reps" value={value.defaultReps} />
              )}
              {value.defaultWorkSeconds !== null && value.defaultWorkSeconds !== undefined && (
                <ReadOnlyMetric label="Default Work Sec" value={`${value.defaultWorkSeconds}s`} />
              )}
              {value.defaultIntervalSeconds !== null &&
                value.defaultIntervalSeconds !== undefined && (
                  <ReadOnlyMetric
                    label="Default Interval Sec"
                    value={`${value.defaultIntervalSeconds}s`}
                  />
                )}
              {value.defaultRestSeconds !== null && value.defaultRestSeconds !== undefined && (
                <ReadOnlyMetric label="Default Rest Sec" value={`${value.defaultRestSeconds}s`} />
              )}
              <ReadOnlyMetric label="Load Basis" value={loadBasisLabel(value.loadBasis)} />
              <ReadOnlyMetric label="E-Tier" value={value.eTier.toFixed(2)} />
              <ReadOnlyMetric label="M-Tier" value={value.mTier.toFixed(2)} />
              <ReadOnlyMetric label="F_struct" value={fStruct.toFixed(2)} />
              <ReadOnlyMetric label="F_bw" value={value.bodyweightFactor.toFixed(2)} />
              <ReadOnlyMetric label="Base Intensity" value={baseIntensityDisplay} />
              <ReadOnlyMetric label="Default Plyo Rating" value={plyoDisplay} />
              <ReadOnlyMetric label="Rep Multiplier" value={`${value.repMultiplier ?? 1}×`} />
              <ReadOnlyMetric
                label="Single-Limb"
                value={value.isUnilateral ? "Yes (Unilateral)" : "No (Bilateral)"}
              />
              <ReadOnlyMetric
                label="2-Implement"
                value={value.implementCount === 2 ? "Yes (2-Implement)" : "No (1-Implement)"}
              />
            </div>

            {value.description && (
              <p className="text-xs text-muted-foreground pt-1">{value.description}</p>
            )}
          </section>

          {error && (
            <p className="text-destructive text-xs font-medium" role="alert">
              {error}
            </p>
          )}

          <div className="form-actions">
            <Button type="button" variant="outline" onClick={onClose} disabled={saving}>
              Close
            </Button>
            <Button type="submit" disabled={saving}>
              <Check size={14} />
              Save default attributes
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
