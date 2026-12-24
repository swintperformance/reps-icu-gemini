import { useEffect, useMemo, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  Clock,
  Copy,
  Layers,
  Pencil,
  Plus,
  Search,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import {
  InlineExercisePicker,
  buildExerciseEntryDefaults,
} from "@/components/workout-builder-panel";
import { estimateBlockSeconds, resolveBlockTimer, sessionClock } from "@/lib/session-timer";
import {
  EFFORT_PRESET_OPTIONS,
  EXERCISE_ATTRIBUTE_OPTIONS,
  applyEffortPresetToBlockItem,
  inferEffortPresetFromItem,
  resolveActiveExerciseAttributes,
  toggleExerciseAttributeInBlock,
} from "@/lib/workoutBuilderParser";
import {
  SET_TEST_MODE_OPTIONS,
  appendBlockItemSet,
  blockItems,
  blockWorkItems,
  createCustomExerciseRecord,
  createSavedBlockTemplate,
  isEligibleForBilateralSideToggle,
  isListBlock,
  isRestBlockItem,
  isSetRirManual,
  newBlock,
  newSubExercise,
  normalizeBlockType,
  parseClockSeconds,
  removeBlockItem,
  removeBlockItemSet,
  reorderBlockExercises,
  resizeBlockRounds,
  resolveAutoProjectedRir,
  resolveFinalSetRir,
  resolveSetTestMode,
  resolveSideMode,
  setBlockType,
  toggleBlockItemSideSplit,
  updateBlockItemSet,
  type Block,
  type CoachExerciseAttributeToken,
  type CreateCustomExerciseInput,
  type EffortPresetKey,
  type Exercise,
  type SavedBlock,
  type SetTestMode,
} from "@/lib/training";

const BLOCK_CATEGORIES = [
  "Strength",
  "Power",
  "Core",
  "Mobility",
  "Conditioning",
  "General",
] as const;

function BlockModalRirInput({
  value,
  isManual,
  ariaLabel,
  onSetManual,
  onClearToAuto,
}: {
  value: number;
  isManual: boolean;
  ariaLabel: string;
  onSetManual: (rir: number) => void;
  onClearToAuto: () => void;
}) {
  const [draft, setDraft] = useState<string | null>(null);

  useEffect(() => {
    if (!isManual) {
      setDraft(null);
    }
  }, [isManual, value]);

  const displayed = draft !== null ? draft : `${value}`;
  return (
    <input
      type="number"
      min={0}
      max={6}
      step={0.5}
      aria-label={ariaLabel}
      className="coach-prog-cell-box coach-final-rir-input tabular-nums"
      value={displayed}
      onChange={(e) => {
        const next = e.target.value;
        const trimmed = next.trim();
        if (trimmed === "") {
          setDraft("");
          return;
        }
        const num = Number(trimmed);
        if (Number.isFinite(num)) {
          setDraft(next);
          onSetManual(num);
        }
      }}
      onBlur={() => {
        if (draft !== null && draft.trim() === "") {
          onClearToAuto();
        }
        setDraft(null);
      }}
    />
  );
}

export function BlockLibraryView({
  savedBlocks,
  exercises,
  coachExerciseDefaults = {},
  editorTarget,
  onOpenEditor,
  onCloseEditor,
  onSaveBlockTemplate,
  onDuplicateBlockTemplate,
  onDeleteBlockTemplate,
  onCreateExercise,
  onNotice,
}: {
  savedBlocks: SavedBlock[];
  exercises: Exercise[];
  coachExerciseDefaults?: Record<string, CoachExerciseAttributeToken[]>;
  editorTarget: SavedBlock | "new" | null;
  onOpenEditor: (target: SavedBlock | "new") => void;
  onCloseEditor: () => void;
  onSaveBlockTemplate: (saved: SavedBlock) => void;
  onDuplicateBlockTemplate: (source: SavedBlock) => SavedBlock;
  onDeleteBlockTemplate: (id: string) => void;
  onCreateExercise?: (input: string | CreateCustomExerciseInput) => Exercise;
  onNotice?: (
    message: string,
    tone?: "success" | "error",
    action?: { label: string; onClick: () => void },
  ) => void;
}) {
  const [searchQuery, setSearchQuery] = useState("");
  const [categoryFilter, setCategoryFilter] = useState<string>("all");

  const categories = useMemo(() => {
    const present = new Set<string>(BLOCK_CATEGORIES);
    savedBlocks.forEach((sb) => {
      if (sb.category?.trim()) present.add(sb.category.trim());
    });
    return Array.from(present);
  }, [savedBlocks]);

  const filteredBlocks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return savedBlocks.filter((sb) => {
      if (categoryFilter !== "all" && sb.category.toLowerCase() !== categoryFilter.toLowerCase()) {
        return false;
      }
      if (!q) return true;
      const itemsText = blockWorkItems(sb.block)
        .map((item) => `${item.exercise} ${item.effort}`)
        .join(" ");
      return (
        sb.name.toLowerCase().includes(q) ||
        sb.category.toLowerCase().includes(q) ||
        itemsText.toLowerCase().includes(q) ||
        (sb.tags ?? []).some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [savedBlocks, searchQuery, categoryFilter]);

  return (
    <div className="coach-builder-canvas exlib-canvas" data-testid="block-library-view">
      <div className="exlib-header-bar">
        <div className="exlib-summary-row">
          <div className="exlib-stat-line tabular-nums">
            <strong>{savedBlocks.length}</strong> saved blocks
            <span aria-hidden="true">·</span>
            <span>Reusable across workouts and programs</span>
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
            aria-label="Search saved blocks"
            placeholder="Search blocks by name, category, or movement…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
          {searchQuery && (
            <button
              type="button"
              className="coach-icon-btn"
              aria-label="Clear block search"
              onClick={() => setSearchQuery("")}
            >
              <X size={13} />
            </button>
          )}
        </label>

        <div className="exlib-filter-groups">
          <div className="exlib-filter-row" role="group" aria-label="Block category filter">
            <button
              type="button"
              aria-pressed={categoryFilter === "all"}
              className={`coach-selector-btn ${categoryFilter === "all" ? "active" : ""}`}
              onClick={() => setCategoryFilter("all")}
            >
              All categories
            </button>
            {categories.map((cat) => (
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

      {filteredBlocks.length === 0 ? (
        <div className="exlib-empty-state">
          <Layers size={24} className="mx-auto mb-2 opacity-60" />
          <h3>No saved blocks match this filter</h3>
          <p>Create a reusable block template or save one directly from any workout builder.</p>
          <button
            type="button"
            className="coach-action-btn mt-3 mx-auto"
            onClick={() => onOpenEditor("new")}
          >
            <Plus size={13} />
            Create saved block
          </button>
        </div>
      ) : (
        <div className="exlib-table-wrap">
          <table className="exlib-table" aria-label="Saved blocks library table">
            <thead>
              <tr>
                <th>Block</th>
                <th>Category</th>
                <th>Exercises</th>
                <th>Structure &amp; Time</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredBlocks.map((sb) => {
                const workItems = blockWorkItems(sb.block);
                const rounds = Math.max(1, sb.block.sets.length);
                const durationSec = estimateBlockSeconds(sb.block, { isLastBlock: true });
                return (
                  <tr key={sb.id} data-testid={`saved-block-row-${sb.id}`}>
                    <td data-label="Block">
                      <div className="exlib-name-cell">
                        <strong className="truncate">{sb.name}</strong>
                      </div>
                    </td>
                    <td data-label="Category" className="exlib-muted-cell">
                      {sb.category}
                    </td>
                    <td data-label="Exercises">
                      <div className="blklib-ex-summary">
                        {workItems.map((item) => (
                          <span key={item.id} className="blklib-ex-line">
                            <strong>{item.exercise}</strong>
                            <span className="exlib-sub-label"> · {item.effort}</span>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td data-label="Structure & Time" className="exlib-muted-cell tabular-nums">
                      <span className="inline-flex items-center gap-1.5">
                        <Clock size={12} />
                        {isListBlock(sb.block)
                          ? `List · ${sessionClock(durationSec)}`
                          : `Circuit · ${rounds} rnds${
                              sb.block.roundInterval && sb.block.roundInterval > 0
                                ? ` @ ${sessionClock(sb.block.roundInterval)}`
                                : " · per-set"
                            } · ${sessionClock(durationSec)}`}
                      </span>
                    </td>
                    <td data-label="Actions">
                      <div className="exlib-row-actions">
                        <button
                          type="button"
                          className="coach-action-btn"
                          aria-label={`Edit ${sb.name}`}
                          title={`Edit ${sb.name}`}
                          onClick={() => onOpenEditor(sb)}
                        >
                          <Pencil size={12} />
                          <span>Edit</span>
                        </button>
                        <button
                          type="button"
                          className="coach-action-btn"
                          aria-label={`Duplicate ${sb.name}`}
                          title={`Duplicate ${sb.name}`}
                          onClick={() => {
                            const created = onDuplicateBlockTemplate(sb);
                            onNotice?.(`Duplicated "${sb.name}" as "${created.name}".`);
                          }}
                        >
                          <Copy size={12} />
                          <span>Duplicate</span>
                        </button>
                        <button
                          type="button"
                          className="coach-action-btn exlib-delete-btn"
                          aria-label={`Delete ${sb.name}`}
                          title={`Delete ${sb.name}`}
                          onClick={() => {
                            onDeleteBlockTemplate(sb.id);
                            onNotice?.(`Removed "${sb.name}" from Blocks library.`);
                          }}
                        >
                          <Trash2 size={12} />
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

      {editorTarget && (
        <BlockEditorModal
          value={editorTarget}
          exercises={exercises}
          coachExerciseDefaults={coachExerciseDefaults}
          onClose={onCloseEditor}
          onCreateExercise={onCreateExercise}
          onNotice={onNotice}
          onSave={(saved) => {
            onSaveBlockTemplate(saved);
            onCloseEditor();
            onNotice?.(`Saved "${saved.name}" to your Blocks library.`);
          }}
        />
      )}
    </div>
  );
}

function buildStarterBlockForEditor(
  exercises: Exercise[],
  coachExerciseDefaults?: Record<string, CoachExerciseAttributeToken[]>,
): Block {
  const firstExercise = exercises[0]?.name ?? "Back Squat";
  const defaults = buildExerciseEntryDefaults(firstExercise, exercises, 3, coachExerciseDefaults);
  const block = newBlock(firstExercise);
  block.title = "Custom Training Block";
  block.roundInterval = 180;
  block.percent = defaults.percent;
  block.effortMode = defaults.effortMode;
  if (defaults.deSubType) block.deSubType = defaults.deSubType;
  if (defaults.plyoRating !== undefined) block.plyoRating = defaults.plyoRating;
  block.eTier = defaults.eTier;
  block.mTier = defaults.mTier;
  block.isUnilateral = defaults.isUnilateral;
  if (defaults.attributes) block.attributes = defaults.attributes;
  block.effort = defaults.effort;
  block.sets = defaults.sets;
  return block;
}

export function BlockEditorModal({
  value,
  exercises,
  coachExerciseDefaults = {},
  onClose,
  onSave,
  onCreateExercise,
  onNotice,
}: {
  value: SavedBlock | "new";
  exercises: Exercise[];
  coachExerciseDefaults?: Record<string, CoachExerciseAttributeToken[]>;
  onClose: () => void;
  onSave: (saved: SavedBlock) => void;
  onCreateExercise?: ((input: string | CreateCustomExerciseInput) => Exercise) | undefined;
  onNotice?:
    | ((
        message: string,
        tone?: "success" | "error",
        action?: { label: string; onClick: () => void },
      ) => void)
    | undefined;
}) {
  const [localExercises, setLocalExercises] = useState<Exercise[]>([]);
  const effectiveExercises = useMemo(() => {
    if (!localExercises.length) return exercises;
    const seen = new Set(exercises.map((e) => e.id));
    return [...exercises, ...localExercises.filter((e) => !seen.has(e.id))];
  }, [exercises, localExercises]);

  const [name, setName] = useState(() => (value === "new" ? "" : value.name));
  const [category, setCategory] = useState(() => (value === "new" ? "Strength" : value.category));
  const [block, setBlock] = useState<Block>(() =>
    value === "new"
      ? buildStarterBlockForEditor(exercises, coachExerciseDefaults)
      : structuredClone(value.block),
  );
  const [intervalText, setIntervalText] = useState(() =>
    block.roundInterval && block.roundInterval > 0 ? sessionClock(block.roundInterval) : "",
  );
  const [addingExercise, setAddingExercise] = useState(false);
  const [openAttrIndex, setOpenAttrIndex] = useState<number | null>(null);
  const [openFinalRirMap, setOpenFinalRirMap] = useState<Record<number, boolean>>({});
  const [error, setError] = useState("");
  const [localUndoNotice, setLocalUndoNotice] = useState<{
    text: string;
    onUndo: () => void;
  } | null>(null);

  const handleCreateExerciseLocal = (input: string | CreateCustomExerciseInput): Exercise => {
    const created = onCreateExercise
      ? onCreateExercise(input)
      : createCustomExerciseRecord(input, effectiveExercises);
    setLocalExercises((prev) => [...prev.filter((e) => e.id !== created.id), created]);
    return created;
  };

  const handleAddExercise = (exerciseName: string, createdExercise?: Exercise) => {
    const pool =
      createdExercise && !effectiveExercises.some((e) => e.id === createdExercise.id)
        ? [...effectiveExercises, createdExercise]
        : effectiveExercises;
    const rounds = Math.max(1, block.sets.length);
    const defaults = buildExerciseEntryDefaults(exerciseName, pool, rounds, coachExerciseDefaults);
    const sub = newSubExercise(exerciseName, rounds);
    sub.percent = defaults.percent;
    sub.effortMode = defaults.effortMode;
    if (defaults.deSubType) sub.deSubType = defaults.deSubType;
    if (defaults.plyoRating !== undefined) sub.plyoRating = defaults.plyoRating;
    sub.eTier = defaults.eTier;
    sub.mTier = defaults.mTier;
    sub.isUnilateral = defaults.isUnilateral;
    if (defaults.attributes) sub.attributes = defaults.attributes;
    sub.effort = defaults.effort;
    sub.sets = defaults.sets;
    setBlock((prev) => ({
      ...prev,
      subExercises: [...(prev.subExercises ?? []), sub],
    }));
    setAddingExercise(false);
  };

  const rounds = Math.max(1, block.sets.length);
  const items = blockItems(block);
  const durationSec = estimateBlockSeconds(block, { isLastBlock: true });

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className="modal-wide exlib-dark-modal">
        <DialogTitle>
          {value === "new" ? "Create saved block" : `Edit block · ${value.name}`}
        </DialogTitle>
        <DialogDescription className="dialog-subtitle">
          Configure block type, exercises, effort presets, and Test Set / Final RIR defaults.
        </DialogDescription>

        <form
          className="grid gap-3 mt-2"
          onSubmit={(e) => {
            e.preventDefault();
            const cleanName = name.trim();
            if (!cleanName) {
              setError("Block name is required.");
              return;
            }
            const tags = isListBlock(block)
              ? ["list"]
              : [
                  `${Math.max(1, block.sets.length)}x${
                    block.roundInterval && block.roundInterval > 0
                      ? sessionClock(block.roundInterval)
                      : "Set"
                  }`,
                ];
            const template = createSavedBlockTemplate(
              { ...block, title: cleanName },
              cleanName,
              category,
              tags,
            );
            const finalTemplate: SavedBlock =
              value === "new" ? template : { ...template, id: value.id };
            onSave(finalTemplate);
          }}
        >
          <div className="form-grid">
            <label className="block">
              <span className="input-label">Block name</span>
              <input
                className="input"
                aria-label="Block name"
                required
                placeholder="e.g. Lower Strength Primer"
                value={name}
                onChange={(e) => {
                  setError("");
                  setName(e.target.value);
                }}
              />
            </label>

            <label className="block">
              <span className="input-label">Category</span>
              <select
                className="input"
                aria-label="Block category"
                value={category}
                onChange={(e) => setCategory(e.target.value)}
              >
                {BLOCK_CATEGORIES.map((cat) => (
                  <option key={cat} value={cat}>
                    {cat}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="input-label">Block type</span>
              <select
                className="input"
                aria-label="Block type"
                title="Circuit: shared rounds and optional round interval. List: sequential exercises without rounds or block interval."
                value={normalizeBlockType(block.blockType)}
                onChange={(e) => {
                  const nextType = normalizeBlockType(e.target.value);
                  setBlock((prev) => setBlockType(prev, nextType));
                  if (nextType === "list") setIntervalText("");
                }}
              >
                <option value="circuit">Circuit</option>
                <option value="list">List</option>
              </select>
            </label>

            {!isListBlock(block) && (
              <>
                <label className="block">
                  <span className="input-label">Rounds (Rnds)</span>
                  <input
                    className="input tabular-nums"
                    type="number"
                    inputMode="numeric"
                    enterKeyHint="done"
                    autoComplete="off"
                    min={1}
                    max={20}
                    aria-label="Block rounds"
                    value={rounds}
                    onChange={(e) => {
                      const n = Math.max(1, Math.min(20, Number(e.target.value) || 1));
                      setBlock((prev) => resizeBlockRounds(prev, n));
                    }}
                  />
                </label>

                <label className="block">
                  <span className="input-label">
                    Block interval (Int · Est. {sessionClock(durationSec)})
                  </span>
                  <input
                    className="input tabular-nums"
                    type="text"
                    inputMode="numeric"
                    enterKeyHint="done"
                    autoComplete="off"
                    placeholder="00:00 (optional)"
                    aria-label="Block interval"
                    value={intervalText}
                    onChange={(e) => setIntervalText(e.target.value)}
                    onBlur={() => {
                      const parsed = parseClockSeconds(intervalText);
                      if (parsed === null) {
                        setIntervalText(
                          block.roundInterval && block.roundInterval > 0
                            ? sessionClock(block.roundInterval)
                            : "",
                        );
                        return;
                      }
                      const nextInt = parsed > 0 ? parsed : null;
                      setBlock((prev) => ({ ...prev, roundInterval: nextInt }));
                      setIntervalText(nextInt ? sessionClock(nextInt) : "");
                    }}
                  />
                </label>
              </>
            )}
          </div>

          {!isListBlock(block) && (
            <div className="flex items-center justify-between gap-2 flex-wrap">
              {(() => {
                const resolved = resolveBlockTimer(block);
                const timerEnabled = block.timerEnabled !== false;
                return (
                  <button
                    type="button"
                    aria-pressed={timerEnabled}
                    className={`coach-block-timer-toggle ${timerEnabled ? `is-${resolved.mode}` : "is-off"}`}
                    onClick={() =>
                      setBlock((prev) => ({
                        ...prev,
                        timerEnabled: prev.timerEnabled === false ? true : false,
                      }))
                    }
                  >
                    <Timer size={11} />
                    <span>
                      Block timer:{" "}
                      {!timerEnabled
                        ? "Off"
                        : resolved.mode === "work_rest"
                          ? "W/R"
                          : resolved.mode === "interval"
                            ? "Int"
                            : "Off"}
                    </span>
                  </button>
                );
              })()}
            </div>
          )}

          <div className="grid gap-2">
            <div className="flex items-center justify-between">
              <span className="input-label m-0">Exercises in block ({items.length})</span>
              {!addingExercise && (
                <button
                  type="button"
                  className="coach-action-btn"
                  onClick={() => setAddingExercise(true)}
                >
                  <Plus size={12} />
                  Add exercise
                </button>
              )}
            </div>

            {addingExercise && (
              <InlineExercisePicker
                exercises={effectiveExercises}
                ariaLabel="Add exercise to saved block"
                testId="block-editor-inline-exercise"
                onSelectExercise={handleAddExercise}
                onCreateExercise={handleCreateExerciseLocal}
                onBack={() => setAddingExercise(false)}
              />
            )}

            <div className="grid gap-2 max-h-[340px] overflow-y-auto pr-1">
              {items.map((item, itemIdx) => {
                if (isRestBlockItem(item)) return null;
                const savedEx = effectiveExercises.find(
                  (e) => e.name.trim().toLowerCase() === item.exercise.trim().toLowerCase(),
                );
                const activeAttrs = resolveActiveExerciseAttributes(item, {
                  savedExercise: savedEx,
                  coachOverride: savedEx ? coachExerciseDefaults[savedEx.id] : null,
                });
                const effortPreset = inferEffortPresetFromItem(item);
                const colCountClass = `cols-${Math.min(7, Math.max(1, activeAttrs.length))}`;
                const hideTestAndFinalRir =
                  effortPreset === "movement" ||
                  (!activeAttrs.includes("percent") &&
                    !activeAttrs.includes("weight") &&
                    !activeAttrs.includes("reps") &&
                    activeAttrs.includes("time"));
                const finalIdx = item.sets.length - 1;
                const finalSet = item.sets[finalIdx];
                const finalEffortMode = item.effortMode ?? "RE";
                const projectedFinal = finalSet
                  ? resolveAutoProjectedRir(finalSet, finalEffortMode, item.percent, finalIdx)
                  : null;
                const resolvedFinal = finalSet
                  ? resolveFinalSetRir(finalSet, finalEffortMode, item.percent, finalIdx)
                  : null;
                const isManualFinal = isSetRirManual(finalSet);
                const isFinalOpen = openFinalRirMap[itemIdx] ?? isManualFinal;

                return (
                  <div key={item.id} className="coach-prog-ex-row">
                    <div className="coach-prog-ex-name-row">
                      <div className="coach-prog-ex-name">{item.exercise}</div>
                      {isEligibleForBilateralSideToggle(item, savedEx) && (() => {
                        const activeSideMode = resolveSideMode(item, item.sets[0] ?? null, {
                          isIntervalTracking:
                            activeAttrs.includes("interval") ||
                            activeAttrs.includes("time") ||
                            activeAttrs.includes("restInterval"),
                          isUnilateralFallback: Boolean(item.isUnilateral ?? savedEx?.isUnilateral),
                        });
                        const isSplitOn =
                          activeSideMode === "per_side" || activeSideMode === "alternating_split";
                        return (
                          <button
                            type="button"
                            aria-pressed={isSplitOn}
                            aria-label={`Split L/R (2×) for ${item.exercise}`}
                            title={
                              isSplitOn
                                ? "Runs Left then Right (2×). Click to run once."
                                : "Click to run twice: 1× Left, 1× Right."
                            }
                            data-testid={`block-editor-side-toggle-${itemIdx}`}
                            className={`coach-side-toggle-btn ${isSplitOn ? "active" : ""}`}
                            onClick={() =>
                              setBlock((prev) => toggleBlockItemSideSplit(prev, itemIdx, !isSplitOn))
                            }
                          >
                            L/R
                          </button>
                        );
                      })()}
                      <button
                        type="button"
                        className="coach-icon-btn"
                        disabled={itemIdx === 0}
                        aria-label={`Move ${item.exercise} up`}
                        onClick={() =>
                          setBlock((prev) => reorderBlockExercises(prev, itemIdx, itemIdx - 1))
                        }
                      >
                        <ArrowUp size={11} />
                      </button>
                      <button
                        type="button"
                        className="coach-icon-btn"
                        disabled={itemIdx >= items.length - 1}
                        aria-label={`Move ${item.exercise} down`}
                        onClick={() =>
                          setBlock((prev) => reorderBlockExercises(prev, itemIdx, itemIdx + 1))
                        }
                      >
                        <ArrowDown size={11} />
                      </button>
                      <button
                        type="button"
                        className="coach-icon-btn"
                        disabled={items.length <= 1}
                        aria-label={`Remove ${item.exercise}`}
                        onClick={() => {
                          if (items.length <= 1) return;
                          const prevBlock = structuredClone(block);
                          const removedName = item.exercise;
                          const next = removeBlockItem(block, itemIdx);
                          if (!next) return;
                          setBlock(next);
                          const message = `Removed ${removedName}.`;
                          const handleUndo = () => {
                            setBlock(prevBlock);
                            setLocalUndoNotice(null);
                          };
                          if (onNotice) {
                            onNotice(message, "success", { label: "Undo", onClick: handleUndo });
                          } else {
                            setLocalUndoNotice({ text: message, onUndo: handleUndo });
                          }
                        }}
                      >
                        <Trash2 size={11} />
                      </button>
                    </div>

                    <div className="coach-prog-ex-controls-row">
                      <div className="coach-effort-select-wrap">
                        <span className="coach-effort-select-label" aria-hidden="true">
                          {EFFORT_PRESET_OPTIONS.find((opt) => opt.key === effortPreset)?.label ??
                            effortPreset}
                        </span>
                        <ChevronDown size={10} className="coach-effort-select-chevron" />
                        <select
                          aria-label={`Effort preset for ${item.exercise}`}
                          className="coach-effort-select-native"
                          value={effortPreset}
                          onChange={(e) =>
                            setBlock((prev) =>
                              applyEffortPresetToBlockItem(
                                prev,
                                itemIdx,
                                e.target.value as EffortPresetKey,
                                effectiveExercises,
                              ),
                            )
                          }
                        >
                          {EFFORT_PRESET_OPTIONS.map((opt) => (
                            <option key={opt.key} value={opt.key}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                      </div>
                      <button
                        type="button"
                        aria-expanded={openAttrIndex === itemIdx}
                        className={`coach-attr-toggle-btn ${openAttrIndex === itemIdx ? "active" : ""}`}
                        onClick={() =>
                          setOpenAttrIndex((prev) => (prev === itemIdx ? null : itemIdx))
                        }
                      >
                        + Attr
                      </button>
                    </div>

                    {openAttrIndex === itemIdx && (
                      <div className="coach-attr-menu" role="group">
                        {EXERCISE_ATTRIBUTE_OPTIONS.map((attrOpt) => {
                          const isActive = activeAttrs.includes(attrOpt.key);
                          return (
                            <button
                              key={attrOpt.key}
                              type="button"
                              disabled={isActive && activeAttrs.length <= 1}
                              aria-pressed={isActive}
                              className={`coach-attr-opt-btn ${isActive ? "active" : ""}`}
                              onClick={() =>
                                setBlock((prev) =>
                                  toggleExerciseAttributeInBlock(
                                    prev,
                                    itemIdx,
                                    attrOpt.key,
                                    !isActive,
                                  ),
                                )
                              }
                            >
                              {attrOpt.label}
                            </button>
                          );
                        })}
                        {isEligibleForBilateralSideToggle(item, savedEx) && (() => {
                          const activeSideMode = resolveSideMode(item, item.sets[0] ?? null, {
                            isIntervalTracking:
                              activeAttrs.includes("interval") ||
                              activeAttrs.includes("time") ||
                              activeAttrs.includes("restInterval"),
                            isUnilateralFallback: Boolean(item.isUnilateral ?? savedEx?.isUnilateral),
                          });
                          const isSplitOn =
                            activeSideMode === "per_side" || activeSideMode === "alternating_split";
                          return (
                            <button
                              type="button"
                              aria-pressed={isSplitOn}
                              data-testid={`block-editor-attr-side-toggle-${itemIdx}`}
                              className={`coach-attr-opt-btn ${isSplitOn ? "active" : ""}`}
                              onClick={() =>
                                setBlock((prev) =>
                                  toggleBlockItemSideSplit(prev, itemIdx, !isSplitOn),
                                )
                              }
                            >
                              L/R (2×)
                            </button>
                          );
                        })()}
                      </div>
                    )}

                    <div className="coach-prog-sets-table">
                      <div
                        className={`coach-prog-sets-head ${hideTestAndFinalRir ? "" : "with-flags"} ${colCountClass}`}
                      >
                        <span />
                        {activeAttrs.map((attrKey) => (
                          <span key={attrKey}>
                            {EXERCISE_ATTRIBUTE_OPTIONS.find((o) => o.key === attrKey)
                              ?.shortLabel ?? attrKey}
                          </span>
                        ))}
                        {!hideTestAndFinalRir && <span className="coach-prog-head-flag">Test</span>}
                      </div>

                      {item.sets.map((set, sIdx) => {
                        const pct = set.percent !== undefined ? set.percent : item.percent;
                        const rirVal = resolveFinalSetRir(
                          set,
                          item.effortMode ?? "RE",
                          item.percent,
                          sIdx,
                        );

                        return (
                          <div
                            key={sIdx}
                            className={`coach-prog-set-line ${hideTestAndFinalRir ? "" : "with-flags"} ${colCountClass}`}
                          >
                            <span className="coach-prog-set-num">Set {sIdx + 1}</span>
                            {activeAttrs.map((attrKey) => {
                              if (attrKey === "percent") {
                                return (
                                  <input
                                    key={attrKey}
                                    type="text"
                                    inputMode="decimal"
                                    enterKeyHint="done"
                                    autoComplete="off"
                                    aria-label={`${item.exercise} set ${sIdx + 1} %1RM`}
                                    className="coach-prog-cell-box coach-prog-cell-input tabular-nums"
                                    defaultValue={pct !== null ? `${pct}%` : "Open"}
                                    onBlur={(e) =>
                                      setBlock((prev) =>
                                        updateBlockItemSet(prev, itemIdx, sIdx, {
                                          percentText: e.target.value,
                                        }),
                                      )
                                    }
                                  />
                                );
                              }
                              if (attrKey === "weight") {
                                return (
                                  <input
                                    key={attrKey}
                                    type="text"
                                    inputMode="decimal"
                                    enterKeyHint="done"
                                    autoComplete="off"
                                    aria-label={`${item.exercise} set ${sIdx + 1} weight`}
                                    className="coach-prog-cell-box coach-prog-cell-input tabular-nums"
                                    defaultValue={
                                      set.weight !== null
                                        ? `${set.weight}${set.externalUnit ?? "lb"}`
                                        : "Open"
                                    }
                                    onBlur={(e) =>
                                      setBlock((prev) =>
                                        updateBlockItemSet(prev, itemIdx, sIdx, {
                                          externalWeightText: e.target.value,
                                        }),
                                      )
                                    }
                                  />
                                );
                              }
                              if (attrKey === "reps") {
                                return (
                                  <input
                                    key={attrKey}
                                    type="number"
                                    inputMode="numeric"
                                    enterKeyHint="done"
                                    autoComplete="off"
                                    min={1}
                                    aria-label={`${item.exercise} set ${sIdx + 1} reps`}
                                    className="coach-prog-cell-box coach-prog-cell-input tabular-nums"
                                    value={set.reps}
                                    onChange={(e) =>
                                      setBlock((prev) =>
                                        updateBlockItemSet(prev, itemIdx, sIdx, {
                                          reps: Math.max(1, Number(e.target.value) || 1),
                                        }),
                                      )
                                    }
                                  />
                                );
                              }
                              if (attrKey === "time") {
                                return (
                                  <input
                                    key={attrKey}
                                    type="text"
                                    inputMode="numeric"
                                    enterKeyHint="done"
                                    autoComplete="off"
                                    aria-label={`${item.exercise} set ${sIdx + 1} time`}
                                    className="coach-prog-cell-box coach-prog-cell-input tabular-nums"
                                    defaultValue={`${set.workSeconds}s`}
                                    onBlur={(e) => {
                                      const sec = parseClockSeconds(e.target.value);
                                      if (sec !== null) {
                                        setBlock((prev) =>
                                          updateBlockItemSet(prev, itemIdx, sIdx, {
                                            workSeconds: sec,
                                          }),
                                        );
                                      }
                                    }}
                                  />
                                );
                              }
                              if (attrKey === "interval") {
                                return (
                                  <input
                                    key={attrKey}
                                    type="text"
                                    inputMode="numeric"
                                    enterKeyHint="done"
                                    autoComplete="off"
                                    aria-label={`${item.exercise} set ${sIdx + 1} interval`}
                                    className="coach-prog-cell-box coach-prog-cell-input tabular-nums"
                                    defaultValue={`${set.interval}s`}
                                    onBlur={(e) => {
                                      const sec = parseClockSeconds(e.target.value);
                                      if (sec !== null) {
                                        setBlock((prev) =>
                                          updateBlockItemSet(prev, itemIdx, sIdx, {
                                            intervalSeconds: sec,
                                          }),
                                        );
                                      }
                                    }}
                                  />
                                );
                              }
                              if (attrKey === "restInterval") {
                                return (
                                  <input
                                    key={attrKey}
                                    type="text"
                                    inputMode="numeric"
                                    enterKeyHint="done"
                                    autoComplete="off"
                                    aria-label={`${item.exercise} set ${sIdx + 1} rest interval`}
                                    className="coach-prog-cell-box coach-prog-cell-input tabular-nums"
                                    defaultValue={`${set.restIntervalSec ?? 0}s`}
                                    onBlur={(e) => {
                                      const sec = parseClockSeconds(e.target.value);
                                      if (sec !== null) {
                                        setBlock((prev) =>
                                          updateBlockItemSet(prev, itemIdx, sIdx, {
                                            restIntervalSeconds: sec,
                                          }),
                                        );
                                      }
                                    }}
                                  />
                                );
                              }
                              return (
                                <input
                                  key={attrKey}
                                  type="number"
                                  inputMode="numeric"
                                  enterKeyHint="done"
                                  autoComplete="off"
                                  min={0}
                                  max={6}
                                  step={0.5}
                                  aria-label={`${item.exercise} set ${sIdx + 1} RIR`}
                                  className="coach-prog-cell-box coach-prog-cell-input tabular-nums"
                                  value={rirVal}
                                  onChange={(e) => {
                                    const raw = e.target.value.trim();
                                    setBlock((prev) =>
                                      updateBlockItemSet(
                                        prev,
                                        itemIdx,
                                        sIdx,
                                        raw === "" ? { clearRir: true } : { rir: Number(raw) },
                                      ),
                                    );
                                  }}
                                />
                              );
                            })}
                            {!hideTestAndFinalRir &&
                              (() => {
                                const testMode = resolveSetTestMode(set);
                                const testMeta = SET_TEST_MODE_OPTIONS.find(
                                  (o) => o.value === testMode,
                                );
                                return (
                                  <select
                                    aria-label={`${item.exercise} set ${sIdx + 1} test mode`}
                                    title={testMeta?.title ?? "Set test mode"}
                                    className={`coach-test-mode-select ${
                                      testMode === "rep_out"
                                        ? "mode-rep-out"
                                        : testMode === "rep_max"
                                          ? "mode-rep-max"
                                          : ""
                                    }`}
                                    value={testMode}
                                    onChange={(e) =>
                                      setBlock((prev) =>
                                        updateBlockItemSet(prev, itemIdx, sIdx, {
                                          testMode: e.target.value as SetTestMode,
                                        }),
                                      )
                                    }
                                  >
                                    {SET_TEST_MODE_OPTIONS.map((opt) => (
                                      <option key={opt.value} value={opt.value} title={opt.title}>
                                        {opt.label}
                                      </option>
                                    ))}
                                  </select>
                                );
                              })()}
                            {isListBlock(block) && (
                              <button
                                type="button"
                                className="coach-icon-btn h-5 w-5 shrink-0"
                                disabled={item.sets.length <= 1}
                                aria-label={`Remove ${item.exercise} set ${sIdx + 1}`}
                                title={`Remove set ${sIdx + 1}`}
                                onClick={() =>
                                  setBlock((prev) => removeBlockItemSet(prev, itemIdx, sIdx))
                                }
                              >
                                ×
                              </button>
                            )}
                          </div>
                        );
                      })}
                    </div>
                    {isListBlock(block) && (
                      <div className="pt-1">
                        <button
                          type="button"
                          className="coach-action-btn text-[10px] py-0.5 px-1.5"
                          aria-label={`Add set to ${item.exercise}`}
                          onClick={() => setBlock((prev) => appendBlockItemSet(prev, itemIdx))}
                        >
                          + Set
                        </button>
                      </div>
                    )}

                    {!hideTestAndFinalRir &&
                      finalSet &&
                      resolvedFinal !== null &&
                      projectedFinal !== null && (
                        <div className="coach-final-rir-row">
                          <button
                            type="button"
                            aria-pressed={isFinalOpen}
                            className={`coach-final-rir-chip ${isManualFinal ? "overridden" : ""}`}
                            onClick={() =>
                              setOpenFinalRirMap((prev) => ({ ...prev, [itemIdx]: !isFinalOpen }))
                            }
                          >
                            <span>Final RIR:</span>
                            <strong className="tabular-nums">{resolvedFinal}</strong>
                            <span className="coach-final-rir-tag">
                              {isManualFinal ? "custom" : "proj"}
                            </span>
                          </button>
                          {isFinalOpen && (
                            <div className="coach-final-rir-editor">
                              <BlockModalRirInput
                                value={resolvedFinal}
                                isManual={isManualFinal}
                                ariaLabel={`${item.exercise} final RIR`}
                                onSetManual={(num) =>
                                  setBlock((prev) =>
                                    updateBlockItemSet(prev, itemIdx, finalIdx, { rir: num }),
                                  )
                                }
                                onClearToAuto={() =>
                                  setBlock((prev) =>
                                    updateBlockItemSet(prev, itemIdx, finalIdx, { clearRir: true }),
                                  )
                                }
                              />
                              <button
                                type="button"
                                aria-pressed={!isManualFinal}
                                className={`coach-final-rir-reset ${!isManualFinal ? "active" : ""}`}
                                title={`Use auto-estimated RIR (${projectedFinal})`}
                                onClick={() => {
                                  setOpenFinalRirMap((prev) => ({ ...prev, [itemIdx]: true }));
                                  setBlock((prev) =>
                                    updateBlockItemSet(prev, itemIdx, finalIdx, {
                                      clearRir: true,
                                    }),
                                  );
                                }}
                              >
                                Auto
                              </button>
                            </div>
                          )}
                        </div>
                      )}
                  </div>
                );
              })}
            </div>
          </div>

          {error && (
            <p className="text-destructive text-xs font-medium" role="alert">
              {error}
            </p>
          )}

          {localUndoNotice && (
            <div
              role="status"
              data-testid="block-editor-undo-toast"
              className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/60 px-3 py-2 text-xs"
            >
              <span>{localUndoNotice.text}</span>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-6 px-2 text-[11px]"
                onClick={localUndoNotice.onUndo}
              >
                Undo
              </Button>
            </div>
          )}

          <div className="form-actions">
            <Button type="button" variant="outline" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit">
              <Check size={14} />
              {value === "new" ? "Create block" : "Save block"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
