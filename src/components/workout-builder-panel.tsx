import { useEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  BookmarkPlus,
  Check,
  ClipboardCopy,
  ClipboardPaste,
  Clock,
  Copy,
  GripVertical,
  Layers,
  Pencil,
  Plus,
  Search,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { ExerciseEditorModal } from "@/components/exercise-library-view";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_MP_REST_SECONDS,
  DEFAULT_MP_WORK_SECONDS,
  estimateBlockSeconds,
  estimateWorkoutSeconds,
  formatProjectedDuration,
  normalizeWorkRestInterval,
  resolveBlockTimer,
  sessionClock,
} from "@/lib/session-timer";
import { calculateWorkload } from "@/lib/strength-workload-adapter";
import {
  applyWorkoutCadenceAdjustment,
  projectRirFromIntensity,
  resolveExerciseMetadataForBuilder,
  type BuilderExerciseDiagnostic,
  type ParseWorkoutTextResult,
} from "@/lib/workoutBuilderParser";
import {
  DEFAULT_EFFORT_OPTIONS,
  EXERCISE_CATEGORIES,
  EXERCISE_LOAD_BASIS_OPTIONS,
  SET_TEST_MODE_OPTIONS,
  appendBlockItemSet,
  applyAthleteWeights,
  blockItems,
  blockWorkItems,
  cloneWorkout,
  coachTokensToBuilderAttrs,
  compactEffortBadge,
  createCustomExerciseRecord,
  createSavedBlockTemplate,
  exerciseInputMode,
  exerciseMax,
  exerciseRequiresWeight,
  findExerciseInLibrary,
  instantiateSavedBlock,
  isEligibleForBilateralSideToggle,
  isListBlock,
  isRestBlock,
  isRestBlockItem,
  isSetRirManual,
  loadBasisLabel,
  moveExerciseWithinWorkout,
  moveWorkoutBlock,
  newBlock,
  newRestBlock,
  newRestSubExercise,
  newSubExercise,
  normalizeBlockType,
  normalizeExercise,
  removeBlockItemSet,
  reorderBlockExercises,
  reorderBlocks,
  resolveDefaultMpIntervalSeconds,
  resolveDefaultMpWorkSeconds,
  setBlockType,
  resolveAutoProjectedRir,
  resolveEffectiveDefaultAttributes,
  resolveSetTestMode,
  resolveSideLabels,
  resolveSideMode,
  sampleSavedBlocks,
  workingWeight,
  type Athlete,
  type Block,
  type BlockItem,
  type BuilderDeSubType,
  type BuilderEffortMode,
  type CoachExerciseAttributeToken,
  type CreateCustomExerciseInput,
  type DefaultEffortLabel,
  type Exercise,
  type ExerciseAttributeKey,
  type ExerciseCategory,
  type PerSideWorkSec,
  type SideLabels,
  type SideMode,
  type ExerciseLoadBasis,
  type MoveExerciseTarget,
  type Program,
  type SavedBlock,
  type SetTestMode,
  type SubExercise,
  type TrainingSet,
  type Workout,
} from "@/lib/training";

export type WorkoutDestination = { library: boolean; programId: string; day: number };

type DragPayload =
  | { kind: "block"; blockIndex: number }
  | { kind: "exercise"; blockIndex: number; itemIndex: number };

type LoadKind = "percent" | "external" | "reps" | "time";

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label>
      <span className="input-label">{label}</span>
      {children}
    </label>
  );
}

function inferItemLoadKind(item: BlockItem): LoadKind {
  const hasPercent =
    item.percent !== null || item.sets.some((s) => s.percent !== undefined && s.percent !== null);
  if (hasPercent) return "percent";
  const hasManualExternal = item.sets.some(
    (s) => (s.weight !== null && s.weightSource === "manual") || s.externalUnit !== undefined,
  );
  if (hasManualExternal) return "external";
  if (item.sets.every((s) => s.workSeconds > 0) || exerciseInputMode(item) === "time") {
    return "time";
  }
  return "reps";
}

function buildEffortFromItem(
  effortMode: BuilderEffortMode,
  deSubType: BuilderDeSubType | undefined,
  loadKind: LoadKind,
  explicitRir?: number,
): string {
  if (effortMode === "MP") {
    return "MP";
  }
  if (effortMode === "DE") {
    if (deSubType === "DE_plyo") return "DE · Plyo";
    if (deSubType === "DE_ballistic") return "DE · Ballistic";
    return "DE · Loaded";
  }
  if (loadKind === "time") return `Time · ${effortMode}`;
  if (explicitRir !== undefined) return `${effortMode} · ${explicitRir} RIR`;
  return effortMode;
}

function formatBlockSummary(saved: SavedBlock): string {
  const b = saved.block;
  if (isListBlock(b)) return "List";
  const rounds = Math.max(1, b.sets.length);
  const interval =
    b.roundInterval && b.roundInterval > 0 ? sessionClock(b.roundInterval) : "Per-set";
  return `${rounds}×${interval}`;
}

export function buildExerciseEntryDefaults(
  exerciseName: string,
  library: Exercise[],
  rounds: number,
  coachExerciseDefaults?: Record<string, CoachExerciseAttributeToken[]>,
): {
  percent: number | null;
  effort: string;
  effortMode: BuilderEffortMode;
  deSubType?: BuilderDeSubType;
  eTier: number;
  fStruct: number;
  mTier: number;
  isUnilateral: boolean;
  implementCount: 1 | 2;
  plyoRating?: number;
  attributes?: ExerciseAttributeKey[];
  sets: TrainingSet[];
} {
  const cleanName = exerciseName.trim();
  const saved = findExerciseInLibrary(library, cleanName);
  const coachOverride = saved ? (coachExerciseDefaults?.[saved.id] ?? null) : null;
  const hasExplicitDefaultAttrs = Boolean(
    (coachOverride && coachOverride.length > 0) ||
      (saved?.defaultAttributes && saved.defaultAttributes.length > 0),
  );
  const resolvedBuilderAttrs = saved
    ? coachTokensToBuilderAttrs(resolveEffectiveDefaultAttributes(saved, coachOverride))
    : [];
  const preMeta = resolveExerciseMetadataForBuilder(cleanName, {}, library);
  const isMP =
    preMeta.effortMode === "MP" || saved?.defaultEffort === "Movement Prep (MP)";
  const isTime =
    !isMP &&
    (saved
      ? saved.loadBasis === "time_only" || saved.defaultEffort === "Isometric / Mobility"
      : /\b(stretch|windmill|plank|hold)\b/i.test(cleanName));
  const rawLoadType = saved?.defaultLoadType?.trim().toLowerCase();
  const hasMetadataWeight = Boolean(
    saved?.requiresWeight === true ||
      saved?.loadBasis === "external_only" ||
      (rawLoadType && rawLoadType !== "none"),
  );
  const isPercent = saved ? !isMP && !isTime && saved.loadBasis === "1rm" : false;
  const meta = resolveExerciseMetadataForBuilder(cleanName, {}, library, {
    isTimed: isMP || isTime,
  });

  const loadKind: LoadKind =
    hasExplicitDefaultAttrs && resolvedBuilderAttrs.length > 0
      ? resolvedBuilderAttrs.includes("percent")
        ? "percent"
        : resolvedBuilderAttrs.includes("weight")
          ? "external"
          : resolvedBuilderAttrs.includes("time") ||
              (isMP && resolvedBuilderAttrs.includes("interval"))
            ? "time"
            : "reps"
      : isMP
        ? "time"
        : isTime
          ? "time"
          : isPercent
            ? "percent"
            : meta.deSubType === "DE_plyo"
              ? "reps"
              : hasMetadataWeight
                ? "external"
                : "reps";
  const effort = isMP
    ? "MP"
    : loadKind === "time"
      ? `Time · ${meta.effortMode}`
      : buildEffortFromItem(meta.effortMode, meta.deSubType, loadKind);

  const starterPercent = loadKind === "percent" ? 75 : null;
  const starterReps =
    loadKind === "time" || (isMP && !resolvedBuilderAttrs.includes("reps"))
      ? 1
      : meta.effortMode === "DE"
        ? 5
        : 8;
  const isIntervalDefault =
    saved?.defaultTrackingMode?.trim().toLowerCase() === "interval";
  const useInterval =
    resolvedBuilderAttrs.includes("interval") ||
    (!hasExplicitDefaultAttrs && (isMP || isIntervalDefault));
  const useRest = resolvedBuilderAttrs.includes("restInterval");
  const mpWorkDefault = resolveDefaultMpWorkSeconds(saved, DEFAULT_MP_WORK_SECONDS);
  const mpIntervalSec = useInterval
    ? resolveDefaultMpIntervalSeconds(saved, DEFAULT_MP_WORK_SECONDS, DEFAULT_MP_REST_SECONDS)
    : 0;
  const starterWorkSeconds =
    hasExplicitDefaultAttrs
      ? resolvedBuilderAttrs.includes("time")
        ? mpWorkDefault
        : 0
      : isMP || isIntervalDefault
        ? 0
        : isTime
          ? mpWorkDefault > 0 && saved?.defaultWorkSeconds
            ? mpWorkDefault
            : 20
          : 0;
  const starterRestIntervalSec = useRest
    ? (saved?.defaultRestSeconds ?? DEFAULT_MP_REST_SECONDS)
    : undefined;

  const sets: TrainingSet[] = Array.from({ length: Math.max(1, rounds) }, (_, sIdx) => ({
    reps: starterReps,
    weight: null,
    weightSource: null,
    done: false,
    interval: useInterval ? mpIntervalSec : 0,
    ...(useInterval ? { intervalSec: mpIntervalSec } : {}),
    ...(starterRestIntervalSec !== undefined ? { restIntervalSec: starterRestIntervalSec } : {}),
    workSeconds: starterWorkSeconds,
    rir: isMP ? 5 : projectRirFromIntensity(starterPercent, meta.effortMode, starterReps, sIdx),
    rirManual: false,
    ...(starterPercent !== null ? { percent: starterPercent } : {}),
    ...(!isMP && loadKind === "external" ? { externalUnit: "lb" as const } : {}),
    ...(isMP && loadKind === "external" ? { externalUnit: "lb" as const } : {}),
  }));

  const effectiveAttributes: ExerciseAttributeKey[] | undefined = hasExplicitDefaultAttrs
    ? (resolvedBuilderAttrs as ExerciseAttributeKey[])
    : isMP || isIntervalDefault
      ? (["interval"] as ExerciseAttributeKey[])
      : undefined;

  return {
    percent: starterPercent,
    effort,
    effortMode: isMP ? "MP" : meta.effortMode,
    ...(meta.deSubType && !isMP ? { deSubType: meta.deSubType } : {}),
    eTier: isMP ? 0 : meta.eTier,
    fStruct: isMP ? 0 : meta.fStruct,
    mTier: isMP ? 0.25 : meta.mTier,
    isUnilateral: meta.isUnilateral,
    implementCount: meta.implementCount,
    ...(meta.plyoRating !== undefined && !isMP ? { plyoRating: meta.plyoRating } : {}),
    ...(effectiveAttributes && effectiveAttributes.length > 0
      ? { attributes: effectiveAttributes }
      : {}),
    sets,
  };
}

function buildDiagnosticsFromWorkout(
  workout: Workout,
  athlete: Athlete | undefined,
  library: Exercise[],
): {
  diagnostics: BuilderExerciseDiagnostic[];
  warnings: string[];
  workload: ReturnType<typeof calculateWorkload>;
} {
  const refAthlete: Athlete = athlete ?? {
    id: "preview-default",
    name: "Reference Athlete",
    initials: "RA",
    sport: "Strength",
    dob: "1998-01-01",
    bodyweight: 185,
    unit: "lb",
    roundingIncrement: 5,
    program: "",
    maxes: {},
    color: "mint",
  };
  const resolved = athlete ? applyAthleteWeights(workout, athlete, false) : workout;
  const workload = calculateWorkload(resolved, refAthlete, "planned", library);
  const warnings: string[] = [];
  const diagnostics: BuilderExerciseDiagnostic[] = [];

  resolved.blocks.forEach((block, blockIndex) => {
    if (isRestBlock(block)) return;
    const blockTitle = block.title?.trim() || `Block ${blockIndex + 1}`;
    blockWorkItems(block).forEach((item) => {
      const resolvedMeta = resolveExerciseMetadataForBuilder(
        item.exercise,
        {
          ...(item.effortMode !== undefined ? { effortMode: item.effortMode } : {}),
          ...(item.deSubType !== undefined ? { deSubType: item.deSubType } : {}),
          ...(item.eTier !== undefined ? { eTier: item.eTier } : {}),
          ...(item.mTier !== undefined ? { mTier: item.mTier } : {}),
          ...(item.isUnilateral !== undefined ? { isUnilateral: item.isUnilateral } : {}),
          ...(item.plyoRating !== undefined ? { plyoRating: item.plyoRating } : {}),
        },
        library,
      );
      const percents = item.sets.map((s) => (s.percent !== undefined ? s.percent : item.percent));
      const rirOverrideMatch = item.effort.match(/(\d+(?:\.\d+)?)\s*RIR/i);
      let anySetOverridden = Boolean(rirOverrideMatch);
      const projectedRirs = item.sets.map((s, sIdx) => {
        const effPct = s.percent !== undefined ? s.percent : item.percent;
        const autoProjected = projectRirFromIntensity(
          effPct,
          resolvedMeta.effortMode,
          s.reps,
          sIdx,
        );
        if (isSetRirManual(s)) {
          if (Math.abs(s.rir! - autoProjected) > 0.01) anySetOverridden = true;
          return s.rir!;
        }
        return rirOverrideMatch ? Number(rirOverrideMatch[1]) : autoProjected;
      });
      const hasPercent = percents.some((p) => p !== null);
      const max = athlete ? exerciseMax(athlete.maxes, item.exercise) : undefined;
      const hasMissing1RM = Boolean(hasPercent && athlete && (max === undefined || max <= 0));
      const itemWarnings: string[] = [];
      if (hasMissing1RM && athlete) {
        itemWarnings.push(
          `${item.exercise}: No saved 1RM for ${athlete.name} — weights left blank/open; stress projected from %1RM.`,
        );
      } else if (
        !hasPercent &&
        item.sets.every((s) => s.weight === null) &&
        resolvedMeta.effortMode !== "DE" &&
        resolvedMeta.eTier > 0 &&
        !item.sets.every((s) => s.workSeconds > 0)
      ) {
        itemWarnings.push(
          `${item.exercise}: Open load (no %1RM or lb/kg specified) — mechanical stress remains 0 until loaded.`,
        );
      }
      warnings.push(...itemWarnings);
      diagnostics.push({
        blockIndex,
        blockTitle,
        exercise: item.exercise,
        effortMode: resolvedMeta.effortMode,
        ...(resolvedMeta.deSubType !== undefined ? { deSubType: resolvedMeta.deSubType } : {}),
        ...(resolvedMeta.plyoRating !== undefined ? { plyoRating: resolvedMeta.plyoRating } : {}),
        isUnilateral: resolvedMeta.isUnilateral,
        implementCount: resolvedMeta.implementCount,
        eTier: resolvedMeta.eTier,
        fStruct: resolvedMeta.fStruct,
        mTier: resolvedMeta.mTier,
        setCount: item.sets.length,
        percents,
        projectedRirs,
        rirOverridden: anySetOverridden,
        hasMissing1RM,
        resolvedWeights: item.sets.map((s) => s.weight),
        externalLoads: item.sets
          .filter((s) => s.weight !== null && s.externalUnit !== undefined)
          .map((s) => ({ weight: s.weight!, unit: s.externalUnit! })),
        warnings: itemWarnings,
      });
    });
  });

  return { diagnostics, warnings: Array.from(new Set(warnings)), workload };
}

export function InlineBlockPicker({
  savedBlocks,
  ariaLabel = "Add block",
  testId,
  onCreateNew,
  onSelectSaved,
  onBack,
}: {
  savedBlocks: SavedBlock[];
  ariaLabel?: string;
  testId?: string;
  onCreateNew: (title: string) => void;
  onSelectSaved: (saved: SavedBlock) => void;
  onBack: () => void;
}) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  const trimmed = query.trim();
  const matches = useMemo(() => {
    const clean = trimmed.toLowerCase();
    if (!clean) return savedBlocks;
    return savedBlocks.filter((sb) => {
      const hay = [
        sb.name,
        sb.category,
        ...(sb.tags ?? []),
        sb.block.exercise,
        ...(sb.block.subExercises?.map((s) => s.exercise) ?? []),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(clean);
    });
  }, [savedBlocks, trimmed]);

  return (
    <div className="coach-inline-adder" data-testid={testId}>
      <div className="coach-inline-input-row">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-label={ariaLabel}
          placeholder="Search saved blocks or name new block…"
          className="input coach-inline-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onBack();
            } else if (e.key === "Enter") {
              e.preventDefault();
              const exact = matches.find((m) => m.name.toLowerCase() === trimmed.toLowerCase());
              if (exact) {
                onSelectSaved(exact);
              } else {
                onCreateNew(trimmed);
              }
            }
          }}
        />
        <button type="button" className="coach-action-btn shrink-0" onClick={onBack}>
          Back
        </button>
      </div>
      <ul className="coach-inline-dropdown" role="listbox" aria-label={`${ariaLabel} options`}>
        <li>
          <button
            type="button"
            role="option"
            aria-selected={false}
            className="coach-inline-option create-pinned"
            onClick={() => onCreateNew(trimmed)}
          >
            <span className="font-semibold flex items-center gap-1.5">
              <Plus size={12} />
              Create new block{trimmed ? `: “${trimmed}”` : ""}
            </span>
          </button>
        </li>
        {matches.map((sb) => (
          <li key={sb.id}>
            <button
              type="button"
              role="option"
              aria-selected={false}
              className="coach-inline-option"
              onClick={() => onSelectSaved(sb)}
            >
              <span className="font-semibold truncate">{sb.name}</span>
              <span className="builder-combobox-meta">{formatBlockSummary(sb)}</span>
            </button>
          </li>
        ))}
        {matches.length === 0 && trimmed && (
          <li className="px-2.5 py-2 text-[11px] text-muted-foreground">
            No saved blocks match “{trimmed}”.
          </li>
        )}
      </ul>
    </div>
  );
}

export function InlineExercisePicker({
  exercises,
  ariaLabel = "Add exercise",
  testId,
  onSelectExercise,
  onCreateExercise,
  onBack,
}: {
  exercises: Exercise[];
  ariaLabel?: string;
  testId?: string;
  onSelectExercise: (name: string, createdExercise?: Exercise) => void;
  onCreateExercise?: (input: string | CreateCustomExerciseInput) => Exercise;
  onBack: () => void;
}) {
  const [query, setQuery] = useState("");
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [quickName, setQuickName] = useState("");
  const [quickCategory, setQuickCategory] = useState<ExerciseCategory>("Strength");
  const [quickEffort, setQuickEffort] = useState<DefaultEffortLabel>("Repetition Effort (RE)");
  const [quickLoadBasis, setQuickLoadBasis] = useState<ExerciseLoadBasis>("external_only");
  const [quickVideoUrl, setQuickVideoUrl] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);
  const quickNameRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (quickCreateOpen) {
      quickNameRef.current?.focus();
    }
  }, [quickCreateOpen]);

  const trimmed = query.trim();
  const matches = useMemo(() => {
    if (!trimmed) return exercises;
    const needle = trimmed.toLowerCase();
    const normNeedle = normalizeExercise(trimmed);
    return exercises.filter(
      (ex) =>
        ex.name.toLowerCase().includes(needle) ||
        ex.category.toLowerCase().includes(needle) ||
        ex.defaultEffort.toLowerCase().includes(needle) ||
        normalizeExercise(ex.name).includes(normNeedle),
    );
  }, [exercises, trimmed]);

  const hasExactMatch = useMemo(
    () =>
      Boolean(trimmed) &&
      exercises.some((ex) => ex.name.trim().toLowerCase() === trimmed.toLowerCase()),
    [exercises, trimmed],
  );

  const createAndInsert = (input: string | CreateCustomExerciseInput) => {
    const created = onCreateExercise
      ? onCreateExercise(input)
      : createCustomExerciseRecord(input, exercises);
    onSelectExercise(created.name, created);
  };

  if (quickCreateOpen) {
    return (
      <div className="coach-inline-adder" data-testid={testId}>
        <div className="coach-inline-quick-create">
          <div className="coach-inline-input-row">
            <input
              ref={quickNameRef}
              type="text"
              aria-label="New custom exercise name"
              placeholder="New exercise name…"
              className="input coach-inline-input"
              value={quickName}
              onChange={(e) => setQuickName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Escape") {
                  e.preventDefault();
                  e.stopPropagation();
                  setQuickCreateOpen(false);
                } else if (e.key === "Enter" && quickName.trim()) {
                  e.preventDefault();
                  createAndInsert({
                    name: quickName.trim(),
                    category: quickCategory,
                    defaultEffort: quickEffort,
                    loadBasis: quickLoadBasis,
                    ...(quickVideoUrl.trim() ? { videoUrl: quickVideoUrl.trim() } : {}),
                  });
                }
              }}
            />
            <button
              type="button"
              className="coach-action-btn shrink-0"
              onClick={() => setQuickCreateOpen(false)}
            >
              Back
            </button>
          </div>
          <div className="coach-inline-quick-grid">
            <select
              aria-label="New exercise category"
              className="coach-dark-select"
              value={quickCategory}
              onChange={(e) => setQuickCategory(e.target.value as ExerciseCategory)}
            >
              {EXERCISE_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <select
              aria-label="New exercise default effort"
              className="coach-dark-select"
              value={quickEffort}
              onChange={(e) => {
                const next = e.target.value as DefaultEffortLabel;
                setQuickEffort(next);
                if (next === "Isometric / Mobility") setQuickLoadBasis("time_only");
              }}
            >
              {DEFAULT_EFFORT_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
            <select
              aria-label="New exercise load basis"
              className="coach-dark-select"
              value={quickLoadBasis}
              onChange={(e) => setQuickLoadBasis(e.target.value as ExerciseLoadBasis)}
            >
              {EXERCISE_LOAD_BASIS_OPTIONS.map((basis) => (
                <option key={basis} value={basis}>
                  {loadBasisLabel(basis)}
                </option>
              ))}
            </select>
          </div>
          <input
            type="url"
            aria-label="New exercise video URL"
            placeholder="Video URL (optional, https://…)"
            className="input coach-inline-input"
            value={quickVideoUrl}
            onChange={(e) => setQuickVideoUrl(e.target.value)}
          />
          <div className="flex items-center justify-end gap-1.5">
            <button
              type="button"
              className="coach-action-btn"
              onClick={() => setQuickCreateOpen(false)}
            >
              Cancel
            </button>
            <button
              type="button"
              className="coach-action-btn exlib-add-btn"
              disabled={!quickName.trim()}
              onClick={() =>
                createAndInsert({
                  name: quickName.trim(),
                  category: quickCategory,
                  defaultEffort: quickEffort,
                  loadBasis: quickLoadBasis,
                  ...(quickVideoUrl.trim() ? { videoUrl: quickVideoUrl.trim() } : {}),
                })
              }
            >
              <Plus size={12} />
              Create &amp; Add
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="coach-inline-adder" data-testid={testId}>
      <div className="coach-inline-input-row">
        <input
          ref={inputRef}
          type="text"
          role="combobox"
          aria-expanded="true"
          aria-autocomplete="list"
          aria-label={ariaLabel}
          placeholder="Search exercises…"
          className="input coach-inline-input"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              e.preventDefault();
              e.stopPropagation();
              onBack();
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (matches[0]) {
                onSelectExercise(matches[0].name);
              } else if (trimmed) {
                createAndInsert(trimmed);
              }
            }
          }}
        />
        <button type="button" className="coach-action-btn shrink-0" onClick={onBack}>
          Back
        </button>
      </div>
      <ul className="coach-inline-dropdown" role="listbox" aria-label={`${ariaLabel} options`}>
        {(!trimmed || !hasExactMatch) && (
          <li className="flex items-stretch gap-1">
            <button
              type="button"
              role="option"
              aria-selected={false}
              className="coach-inline-option create-pinned flex-1"
              onClick={() => {
                if (trimmed) {
                  createAndInsert(trimmed);
                } else {
                  setQuickName("");
                  setQuickVideoUrl("");
                  setQuickCreateOpen(true);
                }
              }}
            >
              <span className="font-semibold inline-flex items-center gap-1 flex-wrap text-left">
                <Plus size={12} className="shrink-0" />
                <span>Create new exercise{trimmed ? `: “${trimmed}”` : ""}</span>
              </span>
              <span className="builder-combobox-meta">
                {trimmed ? "Save to Library & add" : "Custom movement"}
              </span>
            </button>
            {trimmed && (
              <button
                type="button"
                className="coach-action-btn shrink-0"
                title="Customize new exercise details before adding"
                aria-label={`Customize new exercise ${trimmed}`}
                onClick={() => {
                  const seed = createCustomExerciseRecord(trimmed, exercises);
                  setQuickName(trimmed);
                  setQuickCategory(seed.category);
                  setQuickEffort(seed.defaultEffort);
                  setQuickLoadBasis(seed.loadBasis);
                  setQuickVideoUrl("");
                  setQuickCreateOpen(true);
                }}
              >
                Details
              </button>
            )}
          </li>
        )}
        {matches.map((ex) => (
          <li key={ex.id}>
            <button
              type="button"
              role="option"
              aria-selected={false}
              className="coach-inline-option"
              onClick={() => onSelectExercise(ex.name)}
            >
              <span className="font-semibold text-left leading-tight">{ex.name}</span>
              <span className="builder-combobox-meta">
                {ex.category} · {ex.defaultEffort}
              </span>
            </button>
          </li>
        ))}
        {matches.length === 0 && trimmed && (
          <li className="px-2.5 py-2 text-[11px] text-muted-foreground">
            No library exercises match “{trimmed}”. Select Create new exercise above.
          </li>
        )}
      </ul>
    </div>
  );
}

export function ExerciseTypeAheadInput({
  value,
  exercises,
  ariaLabel,
  placeholder = "Type or select exercise…",
  clearOnCommit = false,
  inputRef,
  onCommit,
  onCreateExercise,
}: {
  value: string;
  exercises: Exercise[];
  ariaLabel: string;
  placeholder?: string;
  clearOnCommit?: boolean;
  inputRef?: React.RefObject<HTMLInputElement | null>;
  onCommit: (name: string, createdExercise?: Exercise) => void;
  onCreateExercise?: ((input: string | CreateCustomExerciseInput) => Exercise) | undefined;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState(value);
  const [highlightIndex, setHighlightIndex] = useState(0);
  const committedViaOptionRef = useRef(false);

  const displayText = open ? query : value;
  const trimmed = query.trim();

  const matches = useMemo(() => {
    if (!trimmed) return exercises;
    const needle = trimmed.toLowerCase();
    const normNeedle = normalizeExercise(trimmed);
    return exercises.filter(
      (ex) =>
        ex.name.toLowerCase().includes(needle) ||
        ex.category.toLowerCase().includes(needle) ||
        ex.defaultEffort.toLowerCase().includes(needle) ||
        normalizeExercise(ex.name).includes(normNeedle),
    );
  }, [exercises, trimmed]);

  const hasExactMatch = useMemo(
    () =>
      Boolean(trimmed) &&
      exercises.some((ex) => ex.name.trim().toLowerCase() === trimmed.toLowerCase()),
    [exercises, trimmed],
  );

  const hasCreateOption = Boolean(trimmed && !hasExactMatch);
  const optionCount = matches.length + (hasCreateOption ? 1 : 0);

  const commitName = (nextName: string, createdExercise?: Exercise) => {
    const clean = nextName.trim();
    if (!clean) {
      setQuery(value);
      setOpen(false);
      return;
    }
    committedViaOptionRef.current = true;
    onCommit(clean, createdExercise);
    setQuery(clearOnCommit ? "" : clean);
    setOpen(false);
  };

  const commitNewExercise = (rawName: string) => {
    const clean = rawName.trim();
    if (!clean) return;
    const created = onCreateExercise
      ? onCreateExercise(clean)
      : createCustomExerciseRecord(clean, exercises);
    commitName(created.name, created);
  };

  return (
    <div className="builder-combobox">
      <input
        ref={inputRef}
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-autocomplete="list"
        className="input builder-combobox-input"
        placeholder={placeholder}
        value={displayText}
        onFocus={() => {
          setQuery(clearOnCommit ? "" : value);
          setHighlightIndex(0);
          setOpen(true);
        }}
        onChange={(e) => {
          const nextQ = e.target.value;
          setQuery(nextQ);
          const tq = nextQ.trim();
          const exact =
            Boolean(tq) &&
            exercises.some((ex) => ex.name.trim().toLowerCase() === tq.toLowerCase());
          const nextMatchesCount = tq
            ? exercises.filter(
                (ex) =>
                  ex.name.toLowerCase().includes(tq.toLowerCase()) ||
                  ex.category.toLowerCase().includes(tq.toLowerCase()) ||
                  normalizeExercise(ex.name).includes(normalizeExercise(tq)),
              ).length
            : exercises.length;
          setHighlightIndex(Boolean(tq && !exact) && nextMatchesCount > 0 ? 1 : 0);
          if (!open) setOpen(true);
        }}
        onBlur={() => {
          if (committedViaOptionRef.current) {
            committedViaOptionRef.current = false;
            return;
          }
          if (open && trimmed && trimmed !== value) {
            if (!hasExactMatch) {
              commitNewExercise(trimmed);
            } else {
              commitName(trimmed);
            }
          } else {
            setQuery(value);
          }
          setOpen(false);
        }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") {
            e.preventDefault();
            if (!open) setOpen(true);
            else if (optionCount > 0) setHighlightIndex((i) => (i + 1) % optionCount);
          } else if (e.key === "ArrowUp") {
            e.preventDefault();
            if (open && optionCount > 0) {
              setHighlightIndex((i) => (i - 1 + optionCount) % optionCount);
            }
          } else if (e.key === "Enter") {
            if (!open) return;
            e.preventDefault();
            if (hasCreateOption && highlightIndex === 0) {
              commitNewExercise(trimmed);
              return;
            }
            const matchIdx = hasCreateOption ? highlightIndex - 1 : highlightIndex;
            const matchedOption = matches[matchIdx];
            if (matchedOption) {
              commitName(matchedOption.name);
            } else if (trimmed) {
              commitNewExercise(trimmed);
            }
          } else if (e.key === "Escape") {
            setQuery(value);
            setOpen(false);
          }
        }}
      />
      {open && optionCount > 0 && (
        <ul className="builder-combobox-list" role="listbox" aria-label={`${ariaLabel} options`}>
          {hasCreateOption && (
            <li>
              <button
                type="button"
                role="option"
                aria-selected={highlightIndex === 0}
                className={`builder-combobox-option custom ${highlightIndex === 0 ? "active" : ""}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  commitNewExercise(trimmed);
                }}
              >
                <span className="font-semibold flex items-center gap-1.5">
                  <Plus size={12} />
                  Create new exercise: &ldquo;{trimmed}&rdquo;
                </span>
                <span className="builder-combobox-meta">Save to Library &amp; add</span>
              </button>
            </li>
          )}
          {matches.map((ex, idx) => {
            const optionIdx = hasCreateOption ? idx + 1 : idx;
            return (
              <li key={ex.id}>
                <button
                  type="button"
                  role="option"
                  aria-selected={highlightIndex === optionIdx}
                  className={`builder-combobox-option ${highlightIndex === optionIdx ? "active" : ""}`}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    commitName(ex.name);
                  }}
                >
                  <span className="font-semibold truncate">{ex.name}</span>
                  <span className="builder-combobox-meta">
                    {ex.category} · {ex.defaultEffort}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

function SavedBlockTypeAhead({
  savedBlocks,
  onInsert,
}: {
  savedBlocks: SavedBlock[];
  onInsert: (saved: SavedBlock) => void;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [highlightIndex, setHighlightIndex] = useState(0);

  const matches = useMemo(() => {
    const clean = query.trim().toLowerCase();
    if (!clean) return savedBlocks;
    return savedBlocks.filter((sb) => {
      const hay = [
        sb.name,
        sb.category,
        ...(sb.tags ?? []),
        sb.block.exercise,
        ...(sb.block.subExercises?.map((s) => s.exercise) ?? []),
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(clean);
    });
  }, [savedBlocks, query]);

  const handleSelect = (saved: SavedBlock) => {
    onInsert(saved);
    setQuery("");
    setOpen(false);
    setHighlightIndex(0);
  };

  return (
    <div className="builder-combobox flex-1 min-w-[230px]">
      <div className="builder-saved-search-wrap">
        <Search size={14} className="text-muted-foreground shrink-0" />
        <input
          type="text"
          role="combobox"
          aria-label="Insert saved block"
          aria-expanded={open}
          aria-autocomplete="list"
          className="builder-saved-search-input"
          placeholder="Type saved block or movement (e.g. Core Prep, Tier 1, Power)…"
          value={query}
          onFocus={() => {
            setOpen(true);
            setHighlightIndex(0);
          }}
          onChange={(e) => {
            setQuery(e.target.value);
            setHighlightIndex(0);
            if (!open) setOpen(true);
          }}
          onBlur={() => setOpen(false)}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") {
              e.preventDefault();
              if (!open) setOpen(true);
              else if (matches.length > 0) setHighlightIndex((i) => (i + 1) % matches.length);
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              if (open && matches.length > 0) {
                setHighlightIndex((i) => (i - 1 + matches.length) % matches.length);
              }
            } else if (e.key === "Enter") {
              if (!open || !matches.length) return;
              e.preventDefault();
              const chosen = matches[highlightIndex] ?? matches[0];
              if (chosen) handleSelect(chosen);
            } else if (e.key === "Escape") {
              setOpen(false);
            }
          }}
        />
      </div>
      {open && (
        <ul className="builder-combobox-list" role="listbox" aria-label="Saved blocks library">
          {matches.length === 0 ? (
            <li className="px-3 py-2 text-[11px] text-muted-foreground">
              No saved blocks match &ldquo;{query}&rdquo;.
            </li>
          ) : (
            matches.map((sb, idx) => {
              const exercisesSummary = [
                sb.block.exercise,
                ...(sb.block.subExercises?.map((s) => s.exercise) ?? []),
              ].join(" + ");
              return (
                <li key={sb.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={highlightIndex === idx}
                    className={`builder-combobox-option ${highlightIndex === idx ? "active" : ""}`}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelect(sb);
                    }}
                  >
                    <div className="min-w-0">
                      <span className="font-semibold block truncate">{sb.name}</span>
                      <span className="builder-combobox-meta block truncate">
                        {exercisesSummary}
                      </span>
                    </div>
                    <span className="builder-saved-badge shrink-0">
                      {sb.category} · {formatBlockSummary(sb)}
                    </span>
                  </button>
                </li>
              );
            })
          )}
        </ul>
      )}
    </div>
  );
}

function ExerciseCardRow({
  blockIndex,
  item,
  itemIndex,
  totalItems,
  hasBlockInterval,
  blockRoundInterval,
  isCircuit,
  isList,
  exercises,
  previewAthlete,
  dragState,
  onStartDrag,
  onEndDrag,
  onDropExercise,
  onMoveItem,
  onUpdateItem,
  onRemoveItem,
  onRemoveRound,
  onAddSet,
  onRemoveSet,
  onCreateExercise,
  onEditExercise,
  coachExerciseDefaults,
}: {
  blockIndex: number;
  item: BlockItem;
  itemIndex: number;
  totalItems: number;
  hasBlockInterval: boolean;
  blockRoundInterval: number | null | undefined;
  isCircuit: boolean;
  isList: boolean;
  exercises: Exercise[];
  previewAthlete: Athlete | undefined;
  dragState: DragPayload | null;
  onStartDrag: (payload: DragPayload, e: React.DragEvent) => void;
  onEndDrag: () => void;
  onDropExercise: (targetItemIndex: number) => void;
  onMoveItem: (fromIndex: number, toIndex: number) => void;
  onUpdateItem: (patch: {
    exercise?: string;
    percent?: number | null;
    effort?: string;
    effortMode?: BuilderEffortMode;
    deSubType?: BuilderDeSubType | undefined;
    eTier?: number;
    fStruct?: number;
    mTier?: number;
    isUnilateral?: boolean;
    implementCount?: 1 | 2;
    plyoRating?: number | undefined;
    attributes?: ExerciseAttributeKey[] | undefined;
    side_mode?: SideMode | undefined;
    side_labels?: SideLabels | undefined;
    per_side_work_sec?: PerSideWorkSec | undefined;
    sets?: TrainingSet[];
  }) => void;
  onRemoveItem: () => void;
  onRemoveRound: (roundIdx: number) => void;
  onAddSet?: (() => void) | undefined;
  onRemoveSet?: ((setIdx: number) => void) | undefined;
  onCreateExercise?: ((input: string | CreateCustomExerciseInput) => Exercise) | undefined;
  onEditExercise?: ((exerciseName: string) => void) | undefined;
  coachExerciseDefaults?: Record<string, CoachExerciseAttributeToken[]> | undefined;
}) {
  const [isDragOver, setIsDragOver] = useState(false);
  const [showMpAdvanced, setShowMpAdvanced] = useState(false);

  const resolvedMeta = resolveExerciseMetadataForBuilder(
    item.exercise,
    {
      ...(item.effortMode !== undefined ? { effortMode: item.effortMode } : {}),
      ...(item.deSubType !== undefined ? { deSubType: item.deSubType } : {}),
      ...(item.eTier !== undefined ? { eTier: item.eTier } : {}),
      ...(item.mTier !== undefined ? { mTier: item.mTier } : {}),
      ...(item.isUnilateral !== undefined ? { isUnilateral: item.isUnilateral } : {}),
      ...(item.plyoRating !== undefined ? { plyoRating: item.plyoRating } : {}),
    },
    exercises,
  );

  const savedExercise = findExerciseInLibrary(exercises, item.exercise);
  const loadKind = inferItemLoadKind(item);
  const athleteUnit = previewAthlete?.unit ?? "lb";
  const athleteMax = previewAthlete ? exerciseMax(previewAthlete.maxes, item.exercise) : undefined;
  const requiresWeightCol =
    loadKind === "external" ||
    (loadKind === "time" && exerciseRequiresWeight(item, savedExercise));
  const implHint = resolvedMeta.implementCount === 2 ? " (ea)" : "";

  const commitExerciseName = (nextName: string, createdExercise?: Exercise) => {
    const lib =
      createdExercise && !exercises.some((e) => e.id === createdExercise.id)
        ? [...exercises, createdExercise]
        : exercises;
    const defaults = buildExerciseEntryDefaults(
      nextName,
      lib,
      item.sets.length,
      coachExerciseDefaults,
    );
    onUpdateItem({
      exercise: nextName,
      percent: defaults.percent,
      effortMode: defaults.effortMode,
      deSubType: defaults.deSubType,
      eTier: defaults.eTier,
      fStruct: defaults.fStruct,
      mTier: defaults.mTier,
      isUnilateral: defaults.isUnilateral,
      implementCount: defaults.implementCount,
      plyoRating: defaults.plyoRating,
      attributes: defaults.attributes,
      effort: defaults.effort,
      sets: defaults.sets,
    });
  };

  const changeLoadKind = (nextKind: LoadKind) => {
    const nextSets: TrainingSet[] = item.sets.map((s, sIdx) => {
      if (nextKind === "percent") {
        const pct = s.percent ?? item.percent ?? null;
        return {
          ...s,
          ...(pct !== null ? { percent: pct } : { percent: null }),
          weight: null,
          weightSource: null,
          workSeconds: 0,
          rir: projectRirFromIntensity(pct, resolvedMeta.effortMode, s.reps, sIdx),
          rirManual: false,
        };
      }
      if (nextKind === "external") {
        const { percent: _p, ...rest } = s;
        const keepManual = s.weightSource === "manual" && s.weight !== null;
        return {
          ...rest,
          weight: keepManual ? s.weight : null,
          weightSource: keepManual ? "manual" : null,
          externalUnit: s.externalUnit ?? athleteUnit,
          workSeconds: 0,
          rir: projectRirFromIntensity(null, resolvedMeta.effortMode, s.reps, sIdx),
          rirManual: false,
        };
      }
      if (nextKind === "time") {
        const { percent: _p, externalUnit: _u, ...rest } = s;
        return {
          ...rest,
          reps: 1,
          weight: null,
          weightSource: null,
          workSeconds: s.workSeconds > 0 ? s.workSeconds : 20,
          rir: projectRirFromIntensity(null, resolvedMeta.effortMode, 1, sIdx),
          rirManual: false,
        };
      }
      const { percent: _p, externalUnit: _u, ...rest } = s;
      return {
        ...rest,
        weight: null,
        weightSource: null,
        workSeconds: 0,
        reps: Math.max(1, s.reps || 8),
        rir: projectRirFromIntensity(null, resolvedMeta.effortMode, Math.max(1, s.reps || 8), sIdx),
        rirManual: false,
      };
    });
    onUpdateItem({
      percent: nextKind === "percent" ? (item.percent ?? null) : null,
      effort: buildEffortFromItem(resolvedMeta.effortMode, resolvedMeta.deSubType, nextKind),
      sets: nextSets,
    });
  };

  const changeEffortSelection = (val: string) => {
    let effortMode: BuilderEffortMode = "RE";
    let deSubType: BuilderDeSubType | undefined;
    let plyoRating = resolvedMeta.plyoRating;
    let nextPercent = item.percent;
    let nextLoadKind = loadKind;
    let nextSets = item.sets.map((s) => ({ ...s }));

    if (val === "MP") {
      effortMode = "MP";
      deSubType = undefined;
      nextPercent = null;
      nextLoadKind = "time";
      setShowMpAdvanced(false);
      const defaultMpInterval = resolveDefaultMpIntervalSeconds(
        savedExercise,
        DEFAULT_MP_WORK_SECONDS,
        DEFAULT_MP_REST_SECONDS,
      );
      nextSets = item.sets.map((s) => {
        const {
          percent: _p,
          externalUnit: _u,
          workIntervalSec: _wi,
          restIntervalSec: _ri,
          ...rest
        } = s;
        const nextInterval =
          s.interval > 0
            ? s.interval
            : s.intervalSec && s.intervalSec > 0
              ? s.intervalSec
              : defaultMpInterval;
        return {
          ...rest,
          reps: Math.max(1, s.reps || 1),
          weight: null,
          weightSource: null,
          workSeconds: 0,
          interval: nextInterval,
          intervalSec: nextInterval,
          rir: 5,
          rirManual: false,
        };
      });
    } else if (val === "ISOMETRIC") {
      effortMode = "RE";
      deSubType = undefined;
      nextPercent = null;
      nextLoadKind = "time";
      nextSets = item.sets.map((s, sIdx) => {
        const { percent: _p, externalUnit: _u, ...rest } = s;
        return {
          ...rest,
          reps: 1,
          weight: null,
          weightSource: null,
          workSeconds: s.workSeconds > 0 ? s.workSeconds : 20,
          rir: projectRirFromIntensity(null, "RE", 1, sIdx),
          rirManual: false,
        };
      });
    } else if (val === "ME" || val === "RE") {
      effortMode = val;
      deSubType = undefined;
      nextSets = item.sets.map((s, sIdx) => ({
        ...s,
        rir: projectRirFromIntensity(
          s.percent !== undefined ? s.percent : item.percent,
          effortMode,
          s.reps,
          sIdx,
        ),
        rirManual: false,
      }));
    } else {
      effortMode = "DE";
      deSubType =
        val === "DE_plyo" ? "DE_plyo" : val === "DE_ballistic" ? "DE_ballistic" : "DE_loaded";
      if (deSubType === "DE_plyo" && plyoRating === undefined) plyoRating = 0.42;
      nextSets = item.sets.map((s, sIdx) => ({
        ...s,
        rir: projectRirFromIntensity(
          s.percent !== undefined ? s.percent : item.percent,
          effortMode,
          s.reps,
          sIdx,
        ),
        rirManual: false,
      }));
    }

    onUpdateItem({
      percent: nextPercent,
      effortMode,
      deSubType,
      plyoRating,
      ...(val === "MP"
        ? {
            eTier: 0,
            mTier: 0.25,
            fStruct: 0,
            attributes: ["interval"] as ExerciseAttributeKey[],
          }
        : { attributes: undefined }),
      effort:
        val === "MP"
          ? "MP"
          : val === "ISOMETRIC"
            ? "Isometric / Mobility · Time"
            : buildEffortFromItem(effortMode, deSubType, nextLoadKind),
      sets: nextSets,
    });
  };

  const isMpMode =
    resolvedMeta.effortMode === "MP" ||
    /\bMP\b/.test(item.effort) ||
    /\bmovement\s*prep\b/i.test(item.effort);

  const isMpIntervalOnly =
    isMpMode &&
    !showMpAdvanced &&
    (!item.attributes || (item.attributes.length === 1 && item.attributes[0] === "interval"));

  const isIsoMode =
    !isMpMode &&
    resolvedMeta.effortMode === "RE" &&
    (loadKind === "time" || resolvedMeta.eTier === 0 || /isometric|mobility/i.test(item.effort));

  const effortSelectValue = isMpMode
    ? "MP"
    : resolvedMeta.effortMode === "DE"
      ? (resolvedMeta.deSubType ?? "DE_loaded")
      : isIsoMode
        ? "ISOMETRIC"
        : resolvedMeta.effortMode;

  const isWorkRestTime =
    !isMpIntervalOnly &&
    loadKind === "time" &&
    item.sets.some((s) => (s.restIntervalSec ?? 0) > 0);

  const tableRowModeClass = isMpIntervalOnly
    ? "mode-interval-only"
    : loadKind === "percent"
      ? "mode-percent"
      : isWorkRestTime
        ? requiresWeightCol
          ? "mode-work-rest-weighted"
          : "mode-work-rest"
        : requiresWeightCol
          ? "mode-external"
          : "mode-simple";

  const canDropHere =
    dragState?.kind === "exercise" &&
    !(dragState.blockIndex === blockIndex && dragState.itemIndex === itemIndex);

  return (
    <div
      data-testid={`exercise-card-${blockIndex}-${itemIndex}`}
      data-drop-kind={isDragOver && canDropHere ? "in-block" : undefined}
      className={`builder-exercise-card ${isDragOver && canDropHere ? "drop-target drop-in-block" : ""}`}
      onDragOver={(e) => {
        if (canDropHere) {
          e.preventDefault();
          e.stopPropagation();
          setIsDragOver(true);
        }
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        if (!canDropHere) return;
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);
        onDropExercise(itemIndex);
      }}
    >
      <div className="builder-exercise-head">
        <button
          type="button"
          draggable
          aria-label={`Drag exercise ${item.exercise}`}
          data-testid={`drag-exercise-${blockIndex}-${itemIndex}`}
          className="builder-drag-handle"
          onDragStart={(e) => {
            e.stopPropagation();
            onStartDrag({ kind: "exercise", blockIndex, itemIndex }, e);
          }}
          onDragEnd={onEndDrag}
        >
          <GripVertical size={14} />
        </button>
        <span className="builder-item-order">{String.fromCharCode(65 + itemIndex)}</span>
        <div className="flex-1 min-w-[180px]">
          <ExerciseTypeAheadInput
            value={item.exercise}
            exercises={exercises}
            ariaLabel={`Block ${blockIndex + 1} exercise ${itemIndex + 1}`}
            onCommit={commitExerciseName}
            onCreateExercise={onCreateExercise}
          />
        </div>
        <div className="flex items-center gap-1 shrink-0">
          {isEligibleForBilateralSideToggle(
            {
              exercise: item.exercise,
              ...(resolvedMeta.isUnilateral !== undefined
                ? { isUnilateral: resolvedMeta.isUnilateral }
                : {}),
              ...(item.side_mode !== undefined ? { side_mode: item.side_mode } : {}),
            },
            savedExercise,
          ) && (() => {
            const activeSideMode = resolveSideMode(item, item.sets[0] ?? null, {
              isIntervalTracking: isMpIntervalOnly || isWorkRestTime || loadKind === "time",
              isUnilateralFallback: Boolean(resolvedMeta.isUnilateral),
            });
            const isSplitOn =
              activeSideMode === "per_side" || activeSideMode === "alternating_split";
            const nextLabels: SideLabels =
              item.side_labels && item.side_labels[0]?.trim() && item.side_labels[1]?.trim()
                ? resolveSideLabels(item)
                : ["L", "R"];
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
                data-testid={`header-side-toggle-${blockIndex}-${itemIndex}`}
                className={`coach-side-toggle-btn ${isSplitOn ? "active" : ""}`}
                onClick={() => {
                  if (isSplitOn) {
                    onUpdateItem({ side_mode: "none", per_side_work_sec: undefined });
                  } else {
                    onUpdateItem({
                      side_mode: "per_side",
                      side_labels: nextLabels,
                      per_side_work_sec: undefined,
                    });
                  }
                }}
              >
                L/R
              </button>
            );
          })()}
          {onEditExercise && (
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              aria-label={`Edit ${item.exercise} in library`}
              title={`Edit ${item.exercise} details & video`}
              onClick={() => onEditExercise(item.exercise)}
            >
              <Pencil size={12} />
            </Button>
          )}
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={itemIndex === 0}
            aria-label={`Move ${item.exercise} up`}
            title="Move exercise up"
            onClick={() => onMoveItem(itemIndex, itemIndex - 1)}
          >
            <ArrowUp size={13} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={itemIndex >= totalItems - 1}
            aria-label={`Move ${item.exercise} down`}
            title="Move exercise down"
            onClick={() => onMoveItem(itemIndex, itemIndex + 1)}
          >
            <ArrowDown size={13} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={totalItems <= 1}
            aria-label={`Remove ${item.exercise}`}
            title="Remove exercise from block"
            onClick={onRemoveItem}
          >
            <Trash2 size={13} />
          </Button>
        </div>
      </div>

      <div className="builder-exercise-meta-grid">
        {!isMpIntervalOnly && (
          <label className="builder-compact-field">
            <span>Load type</span>
            <select
              className="input h-8 text-[11px]"
              aria-label={`${item.exercise} load type`}
              value={loadKind}
              onChange={(e) => changeLoadKind(e.target.value as LoadKind)}
            >
              <option value="percent">% of 1RM (optional)</option>
              <option value="external">External lb/kg (optional)</option>
              <option value="reps">Reps / Bodyweight</option>
              <option value="time">Timed Hold</option>
            </select>
          </label>
        )}

        <div className="builder-compact-field">
          <span>Effort level</span>
          <div className="flex items-center gap-1.5">
            <select
              className="input h-8 text-[11px] flex-1 min-w-[125px]"
              aria-label={`${item.exercise} effort mode`}
              value={effortSelectValue}
              onChange={(e) => changeEffortSelection(e.target.value)}
            >
              <option value="RE">Repetition Effort (RE)</option>
              <option value="ME">Max Effort (ME)</option>
              <option value="DE_loaded">DE · Loaded</option>
              <option value="DE_plyo">DE · Plyo</option>
              <option value="DE_ballistic">DE · Ballistic</option>
              <option value="MP">Movement Prep (MP)</option>
              <option value="ISOMETRIC">Isometric / Mobility</option>
            </select>
            {isMpMode && (
              <button
                type="button"
                className="builder-set-default-btn"
                aria-expanded={showMpAdvanced}
                onClick={() => setShowMpAdvanced((prev) => !prev)}
              >
                {showMpAdvanced ? "Interval only" : "Advanced"}
              </button>
            )}
          </div>
        </div>

        {!isMpIntervalOnly && (
          <>
            <label className="builder-compact-field">
              <span>E-Tier</span>
              <select
                className="input h-8 text-[11px]"
                aria-label={`${item.exercise} E tier`}
                value={String(resolvedMeta.eTier)}
                onChange={(e) => onUpdateItem({ eTier: Number(e.target.value) })}
              >
                <option value="1.4">1.40 · Lower Bilateral</option>
                <option value="1.2">1.20 · Lower Unilateral</option>
                <option value="1">1.00 · Upper Unsupported</option>
                <option value="0.85">0.85 · Upper Supported</option>
                <option value="0.6">0.60 · Lower Isolation</option>
                <option value="0.45">0.45 · Upper Isolation</option>
                <option value="0.4">0.40 · Core</option>
                <option value="0">0.00 · Prep / Mobility</option>
              </select>
            </label>

            <label className="builder-compact-field">
              <span>M-Tier</span>
              <select
                className="input h-8 text-[11px]"
                aria-label={`${item.exercise} M tier`}
                value={String(resolvedMeta.mTier)}
                onChange={(e) => onUpdateItem({ mTier: Number(e.target.value) })}
              >
                <option value="1.35">1.35 · Lower Compound</option>
                <option value="1.2">1.20 · Lower Unilateral</option>
                <option value="1">1.00 · Upper Compound</option>
                <option value="0.65">0.65 · Lower Isolation</option>
                <option value="0.45">0.45 · Upper Isolation</option>
                <option value="0.2">0.20 · Core</option>
                <option value="0.25">0.25/m · Prep / Mobility</option>
              </select>
            </label>

            {effortSelectValue === "DE_plyo" && (
              <label className="builder-compact-field">
                <span>Plyo</span>
                <input
                  className="input h-8 text-[11px]"
                  type="number"
                  min="0"
                  max="5"
                  step="0.02"
                  aria-label={`${item.exercise} plyo rating`}
                  value={resolvedMeta.plyoRating ?? 0.38}
                  onChange={(e) => onUpdateItem({ plyoRating: Number(e.target.value) })}
                />
              </label>
            )}

            <label className="builder-uni-toggle">
              <input
                type="checkbox"
                checked={resolvedMeta.isUnilateral}
                aria-label={`Unilateral ${item.exercise}`}
                onChange={(e) => onUpdateItem({ isUnilateral: e.target.checked })}
              />
              <span>{resolvedMeta.isUnilateral ? "Unilateral" : "Bilateral"}</span>
            </label>
          </>
        )}

        {isEligibleForBilateralSideToggle(
          {
            exercise: item.exercise,
            ...(resolvedMeta.isUnilateral !== undefined
              ? { isUnilateral: resolvedMeta.isUnilateral }
              : {}),
            ...(item.side_mode !== undefined ? { side_mode: item.side_mode } : {}),
          },
          savedExercise,
        ) &&
          (isMpIntervalOnly ||
            isWorkRestTime ||
            loadKind === "time" ||
            (item.side_mode !== undefined && item.side_mode !== "none")) && (() => {
          const activeSideMode = resolveSideMode(item, item.sets[0] ?? null, {
            isIntervalTracking: isMpIntervalOnly || isWorkRestTime || loadKind === "time",
            isUnilateralFallback: Boolean(resolvedMeta.isUnilateral),
          });
          const activeLabels: SideLabels =
            item.side_labels && item.side_labels[0]?.trim() && item.side_labels[1]?.trim()
              ? resolveSideLabels(item)
              : ["L", "R"];
          const perSide = item.per_side_work_sec ?? [null, null];
          return (
            <div
              className="flex flex-wrap items-center gap-1.5 col-span-full"
              data-testid={`side-mode-control-${blockIndex}-${itemIndex}`}
            >
              <span className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground mr-0.5">
                Sides
              </span>
              {(
                [
                  ["none", "Single (1x)"],
                  ["per_side", "L/R (2×)"],
                  ["alternating_split", "Split Labels"],
                ] as const
              ).map(([modeVal, modeLabel]) => {
                const isSelected = activeSideMode === modeVal;
                return (
                  <button
                    key={modeVal}
                    type="button"
                    aria-pressed={isSelected}
                    data-testid={`side-mode-${blockIndex}-${itemIndex}-${modeVal}`}
                    className={`rounded border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                      isSelected
                        ? "border-primary bg-primary/15 text-foreground"
                        : "border-border bg-background/40 text-muted-foreground hover:text-foreground"
                    }`}
                    onClick={() => {
                      if (modeVal === "alternating_split") {
                        onUpdateItem({
                          side_mode: modeVal,
                          side_labels: activeLabels,
                        });
                      } else if (modeVal === "per_side") {
                        onUpdateItem({
                          side_mode: modeVal,
                          side_labels: activeLabels,
                          per_side_work_sec: undefined,
                        });
                      } else {
                        onUpdateItem({
                          side_mode: "none",
                          per_side_work_sec: undefined,
                        });
                      }
                    }}
                  >
                    {modeLabel}
                  </button>
                );
              })}
              {activeSideMode === "per_side" && (
                <span className="text-[10px] text-muted-foreground ml-1">
                  {activeLabels[0]} · {activeLabels[1]}
                </span>
              )}
              {activeSideMode === "alternating_split" && (
                <div className="flex flex-wrap items-center gap-1.5 w-full mt-1">
                  {([0, 1] as const).map((sideIdx) => {
                    const sideName = sideIdx === 0 ? "Side A" : "Side B";
                    return (
                      <div key={sideIdx} className="flex items-center gap-1">
                        <span className="text-[10px] font-semibold text-muted-foreground">
                          {sideName}
                        </span>
                        <input
                          type="text"
                          aria-label={`${item.exercise} ${sideName} label`}
                          data-testid={`side-label-${blockIndex}-${itemIndex}-${sideIdx}`}
                          placeholder={sideName}
                          className="input h-7 text-[11px] w-32"
                          value={activeLabels[sideIdx]}
                          onChange={(e) => {
                            const nextLabels: SideLabels = [activeLabels[0], activeLabels[1]];
                            nextLabels[sideIdx] = e.target.value;
                            onUpdateItem({ side_labels: nextLabels });
                          }}
                        />
                        <input
                          type="number"
                          min="0"
                          step="5"
                          aria-label={`${item.exercise} ${sideName} work seconds`}
                          data-testid={`side-work-${blockIndex}-${itemIndex}-${sideIdx}`}
                          placeholder={`${item.sets[0]?.workSeconds || 0}s`}
                          className="input h-7 text-[11px] w-16 tabular-nums"
                          value={perSide[sideIdx] ?? ""}
                          onChange={(e) => {
                            const raw = e.target.value.trim();
                            const parsed = raw === "" ? null : Number(raw);
                            const safe =
                              parsed === null || !Number.isFinite(parsed) || parsed <= 0
                                ? null
                                : Math.round(parsed);
                            const nextPerSide: PerSideWorkSec = [perSide[0], perSide[1]];
                            nextPerSide[sideIdx] = safe;
                            onUpdateItem({ per_side_work_sec: nextPerSide });
                          }}
                        />
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          );
        })()}
      </div>

      <div className="sets-scroll">
        <div className={`builder-set-table-row header ${tableRowModeClass}`}>
          <span>{isCircuit || hasBlockInterval ? "RND" : "SET"}</span>
          {!isMpIntervalOnly && loadKind === "percent" && <span>% 1RM</span>}
          {!isMpIntervalOnly && loadKind === "percent" && (
            <span
              title={
                resolvedMeta.implementCount === 2 ? "Per-implement weight (2× implement)" : undefined
              }
            >
              EST ({athleteUnit}){implHint}
            </span>
          )}
          {!isMpIntervalOnly && requiresWeightCol && (
            <span
              title={
                resolvedMeta.implementCount === 2 ? "Per-implement weight (2× implement)" : undefined
              }
            >
              WEIGHT{implHint}
            </span>
          )}
          {!isMpIntervalOnly && requiresWeightCol && <span>UNIT</span>}
          {!isMpIntervalOnly && <span>{loadKind === "time" ? "WORK (S)" : "REPS"}</span>}
          {!isMpIntervalOnly && isWorkRestTime && <span>REST (S)</span>}
          {!isMpIntervalOnly && !isWorkRestTime && <span>RIR</span>}
          <span>{isMpIntervalOnly ? "INT (S)" : isWorkRestTime ? "INT (S)" : "TIMER"}</span>
          <span />
        </div>
        {item.sets.map((set, setIdx) => {
          const effPct = set.percent !== undefined ? set.percent : item.percent;
          const autoRir = resolveAutoProjectedRir(
            set,
            resolvedMeta.effortMode,
            item.percent,
            setIdx,
            athleteMax ?? null,
          );
          const isManualRir = isSetRirManual(set);
          const displayedRir = isManualRir ? set.rir! : autoRir;
          const isRirOverridden = isManualRir && Math.abs(set.rir! - autoRir) > 0.01;
          const computedWeight =
            effPct !== null && previewAthlete
              ? workingWeight(effPct, athleteMax, previewAthlete.roundingIncrement)
              : null;

          return (
            <div
              key={setIdx}
              className={`builder-set-table-row ${tableRowModeClass}`}
            >
              <span className="text-[11px] font-semibold text-muted-foreground tabular-nums">
                {setIdx + 1}
              </span>

              {!isMpIntervalOnly && loadKind === "percent" && (
                <div className="flex items-center gap-0.5 min-w-0">
                  <input
                    aria-label={`${item.exercise} set ${setIdx + 1} percent`}
                    className="input h-8 text-[11px] tabular-nums min-w-0"
                    type="number"
                    inputMode="decimal"
                    enterKeyHint="done"
                    autoComplete="off"
                    min="0"
                    max="150"
                    step="2.5"
                    placeholder="Optional"
                    value={effPct ?? ""}
                    onChange={(e) => {
                      const nextPct = e.target.value === "" ? null : Number(e.target.value);
                      const updatedTargetSets = item.sets.map((s, j) =>
                        j === setIdx
                          ? {
                              ...s,
                              percent: nextPct,
                              weight: null,
                              weightSource: null,
                            }
                          : s,
                      );
                      const numeric = updatedTargetSets
                        .map((s) => (s.percent !== undefined ? s.percent : item.percent))
                        .filter((p): p is number => p !== null);
                      const nextMaxPct = numeric.length ? Math.max(...numeric) : null;
                      const nextSets = updatedTargetSets.map((s, j) => {
                        if (isSetRirManual(s)) return s;
                        return {
                          ...s,
                          rir: resolveAutoProjectedRir(
                            s,
                            resolvedMeta.effortMode,
                            nextMaxPct,
                            j,
                            athleteMax ?? null,
                          ),
                          rirManual: false,
                        };
                      });
                      onUpdateItem({
                        percent: nextMaxPct,
                        sets: nextSets,
                      });
                    }}
                  />
                  {effPct !== null && (
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-foreground px-1 h-7 shrink-0"
                      aria-label={`Clear %1RM for ${item.exercise} set ${setIdx + 1}`}
                      title="Clear %1RM"
                      onClick={() => {
                        const updatedTargetSets = item.sets.map((s, j) =>
                          j === setIdx
                            ? { ...s, percent: null, weight: null, weightSource: null }
                            : s,
                        );
                        const numeric = updatedTargetSets
                          .map((s) => (s.percent !== undefined ? s.percent : item.percent))
                          .filter((p): p is number => p !== null);
                        const nextMaxPct = numeric.length ? Math.max(...numeric) : null;
                        onUpdateItem({ percent: nextMaxPct, sets: updatedTargetSets });
                      }}
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>
              )}

              {!isMpIntervalOnly && loadKind === "percent" && (
                <span className="text-[11px] tabular-nums text-muted-foreground truncate">
                  {computedWeight !== null
                    ? `${computedWeight} ${athleteUnit}`
                    : previewAthlete
                      ? "Open"
                      : "—"}
                </span>
              )}

              {!isMpIntervalOnly && requiresWeightCol && (
                <div className="flex items-center gap-0.5 min-w-0">
                  <input
                    aria-label={`${item.exercise} set ${setIdx + 1} weight`}
                    className="input h-8 text-[11px] tabular-nums min-w-0"
                    type="number"
                    inputMode="decimal"
                    enterKeyHint="done"
                    autoComplete="off"
                    min="0"
                    step="0.5"
                    placeholder="Optional"
                    value={set.weight ?? ""}
                    onChange={(e) => {
                      const nextWeight = e.target.value === "" ? null : Number(e.target.value);
                      onUpdateItem({
                        sets: item.sets.map((s, j) => {
                          if (j !== setIdx) return s;
                          const updated: TrainingSet = {
                            ...s,
                            weight: nextWeight,
                            weightSource: nextWeight === null ? null : "manual",
                          };
                          if (!isSetRirManual(updated)) {
                            updated.rir = resolveAutoProjectedRir(
                              updated,
                              resolvedMeta.effortMode,
                              item.percent,
                              j,
                              athleteMax ?? null,
                            );
                            updated.rirManual = false;
                          }
                          return updated;
                        }),
                      });
                    }}
                  />
                  {set.weight !== null && (
                    <button
                      type="button"
                      className="text-muted-foreground hover:text-foreground px-1 h-7 shrink-0"
                      aria-label={`Clear weight for ${item.exercise} set ${setIdx + 1}`}
                      title="Clear weight"
                      onClick={() =>
                        onUpdateItem({
                          sets: item.sets.map((s, j) =>
                            j === setIdx ? { ...s, weight: null, weightSource: null } : s,
                          ),
                        })
                      }
                    >
                      <X size={11} />
                    </button>
                  )}
                </div>
              )}

              {!isMpIntervalOnly && requiresWeightCol && (
                <select
                  aria-label={`${item.exercise} set ${setIdx + 1} unit`}
                  className="input h-8 text-[11px] px-1"
                  value={set.externalUnit ?? athleteUnit}
                  onChange={(e) => {
                    const nextUnit = e.target.value === "kg" ? "kg" : "lb";
                    onUpdateItem({
                      sets: item.sets.map((s, j) =>
                        j === setIdx ? { ...s, externalUnit: nextUnit } : s,
                      ),
                    });
                  }}
                >
                  <option value="lb">lb</option>
                  <option value="kg">kg</option>
                </select>
              )}

              {!isMpIntervalOnly && (loadKind === "time" ? (
                <input
                  aria-label={`${item.exercise} set ${setIdx + 1} work`}
                  className="input h-8 text-[11px] tabular-nums"
                  type="number"
                  inputMode="numeric"
                  enterKeyHint="done"
                  autoComplete="off"
                  min="1"
                  step="5"
                  value={set.workSeconds || ""}
                  onChange={(e) => {
                    const secs = Math.max(0, Number(e.target.value));
                    onUpdateItem({
                      sets: item.sets.map((s, j) => {
                        if (j !== setIdx) return s;
                        const restSec = s.restIntervalSec ?? 0;
                        if (isWorkRestTime && secs > 0 && restSec > 0) {
                          return {
                            ...s,
                            ...normalizeWorkRestInterval(secs, restSec),
                            reps: Math.max(1, s.reps || 1),
                          };
                        }
                        return { ...s, workSeconds: secs, workIntervalSec: secs, reps: Math.max(1, s.reps || 1) };
                      }),
                    });
                  }}
                />
              ) : (
                <input
                  aria-label={`${item.exercise} set ${setIdx + 1} reps`}
                  className="input h-8 text-[11px] tabular-nums"
                  type="number"
                  inputMode="numeric"
                  enterKeyHint="done"
                  autoComplete="off"
                  min="1"
                  step="1"
                  value={set.reps || ""}
                  onChange={(e) => {
                    const nextReps = Math.max(1, Number(e.target.value));
                    onUpdateItem({
                      sets: item.sets.map((s, j) => {
                        if (j !== setIdx) return s;
                        const updated: TrainingSet = {
                          ...s,
                          reps: nextReps,
                          workSeconds: 0,
                        };
                        if (!isSetRirManual(updated)) {
                          updated.rir = resolveAutoProjectedRir(
                            updated,
                            resolvedMeta.effortMode,
                            item.percent,
                            j,
                            athleteMax ?? null,
                          );
                          updated.rirManual = false;
                        }
                        return updated;
                      }),
                    });
                  }}
                />
              ))}

              {!isMpIntervalOnly && (isWorkRestTime ? (
                <input
                  aria-label={`${item.exercise} set ${setIdx + 1} rest interval`}
                  className="input h-8 text-[11px] tabular-nums"
                  type="number"
                  inputMode="numeric"
                  enterKeyHint="done"
                  autoComplete="off"
                  min="0"
                  step="5"
                  value={set.restIntervalSec ?? ""}
                  onChange={(e) => {
                    const restSecs = Math.max(0, Number(e.target.value));
                    onUpdateItem({
                      sets: item.sets.map((s, j) => {
                        if (j !== setIdx) return s;
                        const workSecs = s.workIntervalSec ?? s.workSeconds ?? 0;
                        if (workSecs > 0 && restSecs > 0) {
                          return { ...s, ...normalizeWorkRestInterval(workSecs, restSecs) };
                        }
                        return { ...s, restIntervalSec: restSecs };
                      }),
                    });
                  }}
                />
              ) : (
                <div className="flex items-center gap-1 min-w-0">
                  <input
                    aria-label={`${item.exercise} set ${setIdx + 1} rir`}
                    className="input h-8 text-[11px] tabular-nums px-1.5"
                    type="number"
                    inputMode="numeric"
                    enterKeyHint="done"
                    autoComplete="off"
                    min="0"
                    max="6"
                    step="0.5"
                    value={displayedRir}
                    onChange={(e) => {
                      const nextRir = e.target.value === "" ? undefined : Number(e.target.value);
                      onUpdateItem({
                        sets: item.sets.map((s, j) => {
                          if (j !== setIdx) return s;
                          if (nextRir === undefined) {
                            const { rir: _omit, rirManual: _omitManual, ...rest } = s;
                            return rest;
                          }
                          return {
                            ...s,
                            rir: Math.max(0, Math.min(6, nextRir)),
                            rirManual: true,
                          };
                        }),
                      });
                    }}
                  />
                  <span
                    className={`text-[9px] shrink-0 ${isRirOverridden ? "text-amber-600 font-bold" : "text-muted-foreground"}`}
                  >
                    {setIdx === item.sets.length - 1 ? "Final" : isRirOverridden ? "ovr" : "proj"}
                  </span>
                  <button
                    type="button"
                    aria-pressed={!isManualRir}
                    className={`coach-final-rir-reset ${!isManualRir ? "active" : ""}`}
                    title={`Use auto-estimated RIR (${autoRir})`}
                    onClick={() =>
                      onUpdateItem({
                        sets: item.sets.map((s, j) => {
                          if (j !== setIdx) return s;
                          const { rir: _omit, rirManual: _omitManual, ...rest } = s;
                          return rest;
                        }),
                      })
                    }
                  >
                    Auto
                  </button>
                </div>
              ))}

              {hasBlockInterval || isCircuit ? (
                <span className="text-[10px] text-muted-foreground tabular-nums truncate">
                  {hasBlockInterval && blockRoundInterval
                    ? `${sessionClock(blockRoundInterval)} shared`
                    : "Circuit"}
                </span>
              ) : isWorkRestTime ? (
                <span
                  className="text-[11px] font-semibold tabular-nums text-muted-foreground text-center"
                  title="Work + Rest interval total"
                >
                  {(set.workIntervalSec ?? set.workSeconds ?? 0) + (set.restIntervalSec ?? 0)}s
                </span>
              ) : (
                <input
                  aria-label={`${item.exercise} set ${setIdx + 1} rest`}
                  className="input h-8 text-[11px] tabular-nums"
                  type="number"
                  inputMode="numeric"
                  enterKeyHint="done"
                  autoComplete="off"
                  min="0"
                  step="15"
                  value={set.interval}
                  onChange={(e) => {
                    const rest = Math.max(0, Number(e.target.value));
                    onUpdateItem({
                      sets: item.sets.map((s, j) =>
                        j === setIdx ? { ...s, interval: rest, intervalSec: rest } : s,
                      ),
                    });
                  }}
                />
              )}

              <div className="flex items-center gap-0.5">
                {!isMpIntervalOnly && (() => {
                  const testMode = resolveSetTestMode(set);
                  const testMeta = SET_TEST_MODE_OPTIONS.find((o) => o.value === testMode);
                  return (
                    <select
                      aria-label={`${item.exercise} set ${setIdx + 1} test mode`}
                      title={testMeta?.title ?? "Set test mode"}
                      className={`coach-test-mode-select ${
                        testMode === "rep_out"
                          ? "mode-rep-out"
                          : testMode === "rep_max"
                            ? "mode-rep-max"
                            : ""
                      }`}
                      value={testMode}
                      onChange={(e) => {
                        const nextMode = e.target.value as SetTestMode;
                        onUpdateItem({
                          sets: item.sets.map((s, j) => {
                            if (j !== setIdx) return s;
                            if (nextMode === "none") {
                              const { testMode: _tm, isTestSet: _drop, ...rest } = s;
                              return rest;
                            }
                            return { ...s, testMode: nextMode, isTestSet: true };
                          }),
                        });
                      }}
                    >
                      {SET_TEST_MODE_OPTIONS.map((opt) => (
                        <option key={opt.value} value={opt.value} title={opt.title}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  );
                })()}
                {(isList || itemIndex === 0) && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    disabled={item.sets.length <= 1}
                    title={isList ? `Remove set ${setIdx + 1}` : `Remove round ${setIdx + 1}`}
                    aria-label={
                      isList
                        ? `Remove ${item.exercise} set ${setIdx + 1}`
                        : `Remove round ${setIdx + 1}`
                    }
                    onClick={() =>
                      isList && onRemoveSet ? onRemoveSet(setIdx) : onRemoveRound(setIdx)
                    }
                  >
                    <X size={12} />
                  </Button>
                )}
              </div>
            </div>
          );
        })}
        {isList && onAddSet && (
          <div className="px-2 pt-1.5 pb-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-[11px]"
              aria-label={`Add set to ${item.exercise}`}
              onClick={onAddSet}
            >
              <Plus size={12} />
              Add set
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}

function StructuredBlockCard({
  block,
  index,
  totalBlocks,
  exercises,
  previewAthlete,
  workoutCategory,
  dragState,
  onStartDrag,
  onEndDrag,
  onDropBlock,
  onDropExerciseToBlock,
  onMoveBlock,
  onChange,
  onAddBlockAfter,
  onDuplicate,
  onCopyToClipboard,
  onSaveTemplate,
  onRemove,
  onExerciseRemoved,
  onCreateExercise,
  onEditExercise,
  coachExerciseDefaults,
}: {
  block: Block;
  index: number;
  totalBlocks: number;
  exercises: Exercise[];
  previewAthlete: Athlete | undefined;
  workoutCategory: string;
  dragState: DragPayload | null;
  onStartDrag: (payload: DragPayload, e: React.DragEvent) => void;
  onEndDrag: () => void;
  onDropBlock: (targetBlockIndex: number) => void;
  onDropExerciseToBlock: (targetBlockIndex: number, targetItemIndex?: number) => void;
  onMoveBlock: (fromIndex: number, toIndex: number) => void;
  onChange: (b: Block) => void;
  onAddBlockAfter: () => void;
  onDuplicate: () => void;
  onCopyToClipboard: () => void;
  onSaveTemplate: (name: string) => void;
  onRemove: () => void;
  onExerciseRemoved?: ((prevBlock: Block, removedExerciseName: string) => void) | undefined;
  onCreateExercise?: ((input: string | CreateCustomExerciseInput) => Exercise) | undefined;
  onEditExercise?: ((exerciseName: string) => void) | undefined;
  coachExerciseDefaults?: Record<string, CoachExerciseAttributeToken[]> | undefined;
}) {
  const [isBlockDragOver, setIsBlockDragOver] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [templateName, setTemplateName] = useState(
    () => block.title?.trim() || block.exercise || `Block ${index + 1}`,
  );
  const [savedToast, setSavedToast] = useState(false);
  const addExInputRef = useRef<HTMLInputElement | null>(null);

  const canDropBlockHere = dragState?.kind === "block" && dragState.blockIndex !== index;
  const canDropExerciseHere =
    !isRestBlock(block) && dragState?.kind === "exercise" && dragState.blockIndex !== index;

  if (isRestBlock(block)) {
    const restSec = Math.max(5, block.restSeconds ?? 60);
    return (
      <section
        data-testid={`builder-block-${index}`}
        data-block-kind="rest"
        className={`builder-block-card builder-rest-block-card ${isBlockDragOver && canDropBlockHere ? "drop-target" : ""}`}
        onDragOver={(e) => {
          if (canDropBlockHere) {
            e.preventDefault();
            setIsBlockDragOver(true);
          }
        }}
        onDragLeave={() => setIsBlockDragOver(false)}
        onDrop={(e) => {
          if (!canDropBlockHere) return;
          e.preventDefault();
          setIsBlockDragOver(false);
          onDropBlock(index);
        }}
      >
        <div className="builder-rest-block-row">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <button
              type="button"
              draggable
              aria-label={`Drag block ${index + 1}`}
              data-testid={`drag-block-${index}`}
              className="builder-drag-handle"
              onDragStart={(e) => onStartDrag({ kind: "block", blockIndex: index }, e)}
              onDragEnd={onEndDrag}
            >
              <GripVertical size={14} />
            </button>
            <span className="builder-rest-pill">
              <Clock size={11} />
              Rest
            </span>
            <div className="inline-flex items-center gap-1">
              <input
                type="number"
                inputMode="numeric"
                enterKeyHint="done"
                autoComplete="off"
                min="5"
                step="5"
                aria-label={`Rest block ${index + 1} seconds`}
                className="input h-7 w-20 text-[11px] tabular-nums"
                value={restSec}
                onChange={(e) =>
                  onChange({ ...block, restSeconds: Math.max(5, Number(e.target.value) || 30) })
                }
              />
              <span className="text-[11px] text-muted-foreground">s</span>
            </div>
          </div>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7 shrink-0"
            type="button"
            aria-label={`Remove block ${index + 1}`}
            onClick={onRemove}
          >
            <Trash2 size={13} />
          </Button>
        </div>
      </section>
    );
  }

  const items = blockItems(block);
  const subs = block.subExercises ?? [];
  const blockType = normalizeBlockType(block.blockType);
  const isList = isListBlock(block);
  const hasBlockInterval =
    !isList &&
    block.roundInterval !== undefined &&
    block.roundInterval !== null &&
    block.roundInterval > 0;
  const isCircuit = !isList && subs.filter((s) => s.kind !== "rest").length > 0;
  const roundCount = Math.max(1, block.sets.length);

  const updateItemAtIndex = (
    itemIndex: number,
    patch: {
      exercise?: string;
      percent?: number | null;
      effort?: string;
      effortMode?: BuilderEffortMode;
      deSubType?: BuilderDeSubType | undefined;
      eTier?: number;
      mTier?: number;
      isUnilateral?: boolean;
      plyoRating?: number | undefined;
      side_mode?: SideMode | undefined;
      side_labels?: SideLabels | undefined;
      per_side_work_sec?: PerSideWorkSec | undefined;
      sets?: TrainingSet[];
    },
  ) => {
    if (itemIndex === 0) {
      const next: Block = {
        ...block,
        ...(patch.exercise !== undefined ? { exercise: patch.exercise } : {}),
        ...(patch.percent !== undefined ? { percent: patch.percent } : {}),
        ...(patch.effort !== undefined ? { effort: patch.effort } : {}),
        ...(patch.effortMode !== undefined ? { effortMode: patch.effortMode } : {}),
        ...(patch.eTier !== undefined ? { eTier: patch.eTier } : {}),
        ...(patch.mTier !== undefined ? { mTier: patch.mTier } : {}),
        ...(patch.isUnilateral !== undefined ? { isUnilateral: patch.isUnilateral } : {}),
        ...(patch.sets !== undefined ? { sets: patch.sets } : {}),
      };
      if ("deSubType" in patch) {
        if (patch.deSubType !== undefined) next.deSubType = patch.deSubType;
        else delete next.deSubType;
      }
      if ("plyoRating" in patch) {
        if (patch.plyoRating !== undefined) next.plyoRating = patch.plyoRating;
        else delete next.plyoRating;
      }
      if ("side_mode" in patch) {
        if (patch.side_mode !== undefined) next.side_mode = patch.side_mode;
        else delete next.side_mode;
      }
      if ("side_labels" in patch) {
        if (patch.side_labels !== undefined) next.side_labels = patch.side_labels;
        else delete next.side_labels;
      }
      if ("per_side_work_sec" in patch) {
        if (patch.per_side_work_sec !== undefined) next.per_side_work_sec = patch.per_side_work_sec;
        else delete next.per_side_work_sec;
      }
      onChange(next);
      return;
    }
    const subIdx = itemIndex - 1;
    const nextSubs: SubExercise[] = subs.map((s, idx) => {
      if (idx !== subIdx) return s;
      const updated: SubExercise = {
        ...s,
        ...(patch.exercise !== undefined ? { exercise: patch.exercise } : {}),
        ...(patch.percent !== undefined ? { percent: patch.percent } : {}),
        ...(patch.effort !== undefined ? { effort: patch.effort } : {}),
        ...(patch.effortMode !== undefined ? { effortMode: patch.effortMode } : {}),
        ...(patch.eTier !== undefined ? { eTier: patch.eTier } : {}),
        ...(patch.mTier !== undefined ? { mTier: patch.mTier } : {}),
        ...(patch.isUnilateral !== undefined ? { isUnilateral: patch.isUnilateral } : {}),
        ...(patch.sets !== undefined ? { sets: patch.sets } : {}),
      };
      if ("deSubType" in patch) {
        if (patch.deSubType !== undefined) updated.deSubType = patch.deSubType;
        else delete updated.deSubType;
      }
      if ("plyoRating" in patch) {
        if (patch.plyoRating !== undefined) updated.plyoRating = patch.plyoRating;
        else delete updated.plyoRating;
      }
      if ("side_mode" in patch) {
        if (patch.side_mode !== undefined) updated.side_mode = patch.side_mode;
        else delete updated.side_mode;
      }
      if ("side_labels" in patch) {
        if (patch.side_labels !== undefined) updated.side_labels = patch.side_labels;
        else delete updated.side_labels;
      }
      if ("per_side_work_sec" in patch) {
        if (patch.per_side_work_sec !== undefined) updated.per_side_work_sec = patch.per_side_work_sec;
        else delete updated.per_side_work_sec;
      }
      return updated;
    });
    onChange({ ...block, subExercises: nextSubs });
  };

  const removeItemAtIndex = (itemIndex: number) => {
    if (items.length <= 1) return;
    const prevBlock = structuredClone(block);
    const removedName = items[itemIndex]?.exercise ?? "exercise";
    if (itemIndex === 0) {
      const promoted = reorderBlockExercises(block, 1, 0);
      const remaining = (promoted.subExercises ?? []).slice(1);
      const next = { ...promoted };
      if (remaining.length) next.subExercises = remaining;
      else delete next.subExercises;
      onChange(next);
      onExerciseRemoved?.(prevBlock, removedName);
      return;
    }
    const remaining = subs.filter((_, idx) => idx !== itemIndex - 1);
    const next = { ...block };
    if (remaining.length) next.subExercises = remaining;
    else delete next.subExercises;
    onChange(next);
    onExerciseRemoved?.(prevBlock, removedName);
  };

  const setRoundCount = (nextRounds: number) => {
    const safeRounds = Math.max(1, Math.min(20, Math.round(nextRounds)));
    const resizeSets = (existing: TrainingSet[]): TrainingSet[] => {
      if (existing.length === safeRounds) return existing;
      if (existing.length > safeRounds) return existing.slice(0, safeRounds);
      const tail = existing.at(-1) ?? {
        reps: 5,
        weight: null,
        weightSource: null,
        done: false,
        interval: hasBlockInterval ? 0 : 120,
        workSeconds: 0,
      };
      return [
        ...existing,
        ...Array.from({ length: safeRounds - existing.length }, () => structuredClone(tail)),
      ];
    };
    onChange({
      ...block,
      sets: resizeSets(block.sets),
      ...(subs.length
        ? {
            subExercises: subs.map((sub) => ({
              ...sub,
              sets: resizeSets(sub.sets),
            })),
          }
        : {}),
    });
  };

  const removeRound = (roundIdx: number) => {
    if (roundCount <= 1) return;
    onChange({
      ...block,
      sets: block.sets.filter((_, j) => j !== roundIdx),
      ...(subs.length
        ? {
            subExercises: subs.map((sub) => ({
              ...sub,
              sets: sub.sets.filter((_, j) => j !== roundIdx),
            })),
          }
        : {}),
    });
  };

  const addExerciseToBlock = (exerciseName: string, createdExercise?: Exercise) => {
    const cleanName = exerciseName.trim();
    if (!cleanName) return;
    const lib =
      createdExercise && !exercises.some((e) => e.id === createdExercise.id)
        ? [...exercises, createdExercise]
        : exercises;
    const defaults = buildExerciseEntryDefaults(cleanName, lib, roundCount, coachExerciseDefaults);
    const newSub = newSubExercise(cleanName, roundCount);
    newSub.percent = defaults.percent;
    newSub.effortMode = defaults.effortMode;
    if (defaults.deSubType) newSub.deSubType = defaults.deSubType;
    if (defaults.plyoRating !== undefined) newSub.plyoRating = defaults.plyoRating;
    newSub.eTier = defaults.eTier;
    newSub.fStruct = defaults.fStruct;
    newSub.mTier = defaults.mTier;
    newSub.isUnilateral = defaults.isUnilateral;
    newSub.implementCount = defaults.implementCount;
    if (defaults.attributes) newSub.attributes = defaults.attributes;
    newSub.effort = defaults.effort;
    newSub.sets = defaults.sets;
    onChange({
      ...block,
      subExercises: [...subs, newSub],
    });
  };

  return (
    <section
      data-testid={`builder-block-${index}`}
      data-drop-kind={isBlockDragOver && canDropExerciseHere ? "in-block" : undefined}
      className={`builder-block-card ${isBlockDragOver && canDropBlockHere ? "drop-target" : ""} ${isBlockDragOver && canDropExerciseHere ? "drop-target drop-in-block" : ""}`}
      onDragOver={(e) => {
        if (canDropBlockHere || canDropExerciseHere) {
          e.preventDefault();
          setIsBlockDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
          setIsBlockDragOver(false);
        }
      }}
      onDrop={(e) => {
        if (canDropExerciseHere) {
          e.preventDefault();
          e.stopPropagation();
          setIsBlockDragOver(false);
          onDropExerciseToBlock(index);
          return;
        }
        if (!canDropBlockHere) return;
        e.preventDefault();
        setIsBlockDragOver(false);
        onDropBlock(index);
      }}
    >
      {isBlockDragOver && canDropExerciseHere && (
        <div className="coach-inblock-drop-banner" data-drop-indicator="in-block">
          Drop inside {block.title?.trim() || `Block ${index + 1}`}
        </div>
      )}
      <div className="builder-block-head">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <button
            type="button"
            draggable
            aria-label={`Drag block ${index + 1}`}
            data-testid={`drag-block-${index}`}
            className="builder-drag-handle"
            onDragStart={(e) => onStartDrag({ kind: "block", blockIndex: index }, e)}
            onDragEnd={onEndDrag}
          >
            <GripVertical size={15} />
          </button>
          <span className="block-number">{String(index + 1).padStart(2, "0")}</span>
          <input
            type="text"
            aria-label={`Block ${index + 1} title`}
            className="input builder-block-title-input"
            value={block.title ?? ""}
            placeholder={`TIER ${index + 1} ${workoutCategory.toUpperCase()} BLOCK`}
            onChange={(e) => onChange({ ...block, title: e.target.value })}
          />
          <select
            aria-label={`Block ${index + 1} type`}
            data-testid={`builder-block-type-${index}`}
            title="Circuit: shared rounds and optional round interval. List: sequential exercises without rounds or block interval."
            className="input h-7 px-2 text-[11px] font-medium shrink-0 w-auto"
            value={blockType}
            onChange={(e) => {
              const nextType = normalizeBlockType(e.target.value);
              onChange(setBlockType(block, nextType));
            }}
          >
            <option value="circuit">Circuit</option>
            <option value="list">List</option>
          </select>
          <span className="builder-block-cadence-badge tabular-nums">
            {isList
              ? "List"
              : `${roundCount}×${hasBlockInterval && block.roundInterval ? sessionClock(block.roundInterval) : "Per-set"}`}
          </span>
          <span
            className="builder-block-duration-badge inline-flex items-center gap-1 text-[11px] font-semibold text-muted-foreground tabular-nums shrink-0"
            data-testid={`builder-block-duration-${index}`}
            aria-label={`Block ${index + 1} estimated duration ${sessionClock(estimateBlockSeconds(block, { isLastBlock: index === totalBlocks - 1 }))}`}
          >
            <Clock size={11} aria-hidden="true" />
            {sessionClock(
              estimateBlockSeconds(block, { isLastBlock: index === totalBlocks - 1 }),
            )}
          </span>
          {!isList && (() => {
            const resolved = resolveBlockTimer(block);
            const timerEnabled = block.timerEnabled !== false;
            return (
              <button
                type="button"
                aria-pressed={timerEnabled}
                aria-label={`Toggle timer for block ${index + 1}`}
                data-testid={`builder-block-timer-toggle-${index}`}
                className={`coach-block-timer-toggle ${timerEnabled ? `is-${resolved.mode}` : "is-off"}`}
                onClick={() =>
                  onChange({ ...block, timerEnabled: block.timerEnabled === false ? true : false })
                }
              >
                <Timer size={10} />
                <span>
                  {!timerEnabled
                    ? "Timer: Off"
                    : resolved.mode === "work_rest"
                      ? "Timer: W/R"
                      : resolved.mode === "interval"
                        ? "Timer: Int"
                        : "Timer: Off"}
                </span>
              </button>
            );
          })()}
        </div>

        <div className="flex items-center gap-1 flex-wrap shrink-0">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={index === 0}
            aria-label={`Move block ${index + 1} up`}
            title="Move block up"
            onClick={() => onMoveBlock(index, index - 1)}
          >
            <ArrowUp size={13} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            disabled={index >= totalBlocks - 1}
            aria-label={`Move block ${index + 1} down`}
            title="Move block down"
            onClick={() => onMoveBlock(index, index + 1)}
          >
            <ArrowDown size={13} />
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-[11px]"
            title="Copy block to clipboard"
            onClick={onCopyToClipboard}
          >
            <ClipboardCopy size={12} />
            Copy
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-7 px-2 text-[11px]"
            title="Duplicate block in workout"
            onClick={onDuplicate}
          >
            <Copy size={12} />
            Dup
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2 text-[11px]"
            onClick={() => {
              setTemplateName(block.title?.trim() || block.exercise || `Block ${index + 1}`);
              setSavingTemplate((v) => !v);
            }}
          >
            <BookmarkPlus size={12} />
            Save block
          </Button>
          <Button
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            type="button"
            title={`Remove block ${index + 1}`}
            aria-label={`Remove block ${index + 1}`}
            onClick={onRemove}
          >
            <Trash2 size={13} />
          </Button>
        </div>
      </div>

      {savingTemplate && (
        <div className="builder-save-template-bar">
          <input
            type="text"
            aria-label="Saved block template name"
            className="input h-8 flex-1 min-w-[180px]"
            placeholder="Saved block name (e.g. Lower Strength Block)"
            value={templateName}
            onChange={(e) => setTemplateName(e.target.value)}
          />
          <Button
            type="button"
            size="sm"
            onClick={() => {
              onSaveTemplate(templateName);
              setSavingTemplate(false);
              setSavedToast(true);
              setTimeout(() => setSavedToast(false), 2500);
            }}
          >
            <Check size={13} />
            Confirm Save
          </Button>
          <Button type="button" variant="ghost" size="sm" onClick={() => setSavingTemplate(false)}>
            Cancel
          </Button>
        </div>
      )}
      {savedToast && (
        <p className="text-[11px] font-semibold text-primary px-3 pt-2" role="status">
          Saved &ldquo;{templateName}&rdquo; to Saved Blocks library.
        </p>
      )}

      <div className="builder-block-timing-strip">
        {!isList && (
          <label className="builder-compact-field">
            <span>Rounds</span>
            <input
              type="number"
              inputMode="numeric"
              enterKeyHint="done"
              autoComplete="off"
              min="1"
              max="20"
              aria-label={`Block ${index + 1} rounds`}
              className="input h-8 w-20 text-[11px] tabular-nums"
              value={roundCount}
              onChange={(e) => setRoundCount(Number(e.target.value) || 1)}
            />
          </label>
        )}

        {!isList && (
          <label className="builder-compact-field">
            <span>Shared block timer (sec)</span>
            <div className="flex items-center gap-1.5">
              <input
                type="number"
                inputMode="numeric"
                enterKeyHint="done"
                autoComplete="off"
                min="0"
                step="5"
                aria-label={`Block ${index + 1} round interval`}
                placeholder="Per-set"
                className="input h-8 w-24 text-[11px] tabular-nums"
                value={block.roundInterval ?? ""}
                onChange={(e) => {
                  const raw = e.target.value === "" ? null : Math.max(0, Number(e.target.value));
                  onChange({ ...block, roundInterval: raw && raw > 0 ? raw : null });
                }}
              />
              <div className="flex items-center gap-1">
                {[40, 180, 240].map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    className={`builder-preset-btn tabular-nums ${block.roundInterval === preset ? "active" : ""}`}
                    onClick={() => onChange({ ...block, roundInterval: preset })}
                  >
                    {sessionClock(preset)}
                  </button>
                ))}
                <button
                  type="button"
                  className={`builder-preset-btn ${!hasBlockInterval ? "active" : ""}`}
                  onClick={() => onChange({ ...block, roundInterval: null })}
                >
                  Per-set
                </button>
              </div>
            </div>
          </label>
        )}

        <label className="builder-compact-field">
          <span>Rest after block (sec)</span>
          <input
            type="number"
            inputMode="numeric"
            enterKeyHint="done"
            autoComplete="off"
            min="0"
            step="15"
            aria-label={`Block ${index + 1} transition rest`}
            placeholder="0"
            className="input h-8 w-20 text-[11px] tabular-nums"
            value={block.restAfterSeconds ?? ""}
            onChange={(e) => {
              const raw = e.target.value === "" ? null : Math.max(0, Number(e.target.value));
              const next = { ...block };
              if (raw && raw > 0) next.restAfterSeconds = raw;
              else delete next.restAfterSeconds;
              onChange(next);
            }}
          />
        </label>
      </div>

      {hasBlockInterval && (
        <p className="text-[11px] text-muted-foreground px-3 pt-1">
          Shared timer ({sessionClock(block.roundInterval!)}) governs each full round
          {isCircuit ? " across all exercises in this block (no separate sub-timers)" : ""}.
        </p>
      )}

      <div className="builder-exercise-list">
        {items.map((item, itemIdx) => {
          if (isRestBlockItem(item)) {
            const slotSec = Math.max(5, item.restSeconds ?? 30);
            return (
              <div
                key={item.id}
                data-testid={`exercise-card-${index}-${itemIdx}`}
                data-item-kind="rest"
                className="builder-inblock-rest-card"
              >
                <div className="flex items-center gap-2 flex-wrap flex-1 min-w-0">
                  <button
                    type="button"
                    draggable
                    aria-label={`Drag rest slot ${itemIdx + 1}`}
                    data-testid={`drag-exercise-${index}-${itemIdx}`}
                    className="builder-drag-handle"
                    onDragStart={(e) => {
                      e.stopPropagation();
                      onStartDrag({ kind: "exercise", blockIndex: index, itemIndex: itemIdx }, e);
                    }}
                    onDragEnd={onEndDrag}
                  >
                    <GripVertical size={14} />
                  </button>
                  <span className="builder-rest-pill">
                    <Clock size={11} />
                    Rest
                  </span>
                  <div className="inline-flex items-center gap-1">
                    <input
                      type="number"
                      min="5"
                      step="5"
                      aria-label={`Block ${index + 1} rest slot ${itemIdx + 1} seconds`}
                      className="input h-7 w-20 text-[11px] tabular-nums"
                      value={slotSec}
                      onChange={(e) => {
                        const nextSec = Math.max(5, Number(e.target.value) || 15);
                        const subIdx = itemIdx - 1;
                        onChange({
                          ...block,
                          subExercises: subs.map((s, idx) =>
                            idx === subIdx ? { ...s, restSeconds: nextSec } : s,
                          ),
                        });
                      }}
                    />
                    <span className="text-[11px] text-muted-foreground">s</span>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    disabled={itemIdx <= 1}
                    aria-label={`Move rest slot ${itemIdx + 1} up`}
                    onClick={() => onChange(reorderBlockExercises(block, itemIdx, itemIdx - 1))}
                  >
                    <ArrowUp size={13} />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    disabled={itemIdx >= items.length - 1}
                    aria-label={`Move rest slot ${itemIdx + 1} down`}
                    onClick={() => onChange(reorderBlockExercises(block, itemIdx, itemIdx + 1))}
                  >
                    <ArrowDown size={13} />
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7"
                    aria-label={`Remove rest slot ${itemIdx + 1}`}
                    onClick={() => removeItemAtIndex(itemIdx)}
                  >
                    <Trash2 size={13} />
                  </Button>
                </div>
              </div>
            );
          }

          return (
            <ExerciseCardRow
              key={item.id}
              blockIndex={index}
              item={item}
              itemIndex={itemIdx}
              totalItems={items.length}
              hasBlockInterval={hasBlockInterval}
              blockRoundInterval={block.roundInterval}
              isCircuit={isCircuit}
              isList={isList}
              exercises={exercises}
              previewAthlete={previewAthlete}
              dragState={dragState}
              onStartDrag={onStartDrag}
              onEndDrag={onEndDrag}
              onDropExercise={(targetIdx) => {
                if (dragState?.kind !== "exercise") return;
                if (dragState.blockIndex === index) {
                  onChange(reorderBlockExercises(block, dragState.itemIndex, targetIdx));
                } else {
                  const insertAt = targetIdx;
                  onDropExerciseToBlock(index, insertAt);
                }
              }}
              onMoveItem={(from, to) => onChange(reorderBlockExercises(block, from, to))}
              onUpdateItem={(patch) => updateItemAtIndex(itemIdx, patch)}
              onRemoveItem={() => removeItemAtIndex(itemIdx)}
              onRemoveRound={removeRound}
              onAddSet={isList ? () => onChange(appendBlockItemSet(block, itemIdx)) : undefined}
              onRemoveSet={
                isList
                  ? (setIdx) => onChange(removeBlockItemSet(block, itemIdx, setIdx))
                  : undefined
              }
              onCreateExercise={onCreateExercise}
              onEditExercise={onEditExercise}
              coachExerciseDefaults={coachExerciseDefaults}
            />
          );
        })}
      </div>

      <div className="builder-block-footer">
        <div className="flex items-center gap-2 flex-1 min-w-[210px]">
          <Plus size={14} className="text-muted-foreground shrink-0" />
          <ExerciseTypeAheadInput
            inputRef={addExInputRef}
            value=""
            clearOnCommit
            exercises={exercises}
            ariaLabel={`Add exercise to block ${index + 1}`}
            placeholder="Add exercise to block (type movement name)…"
            onCommit={addExerciseToBlock}
            onCreateExercise={onCreateExercise}
          />
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          <Button
            variant="outline"
            type="button"
            size="sm"
            aria-label={`Add rest to block ${index + 1}`}
            data-testid={`builder-add-rest-${index}`}
            onClick={() =>
              onChange({
                ...block,
                subExercises: [...subs, newRestSubExercise(30)],
              })
            }
          >
            <Plus size={13} />
            Rest
          </Button>
          <Button variant="outline" type="button" size="sm" onClick={onAddBlockAfter}>
            <Plus size={13} />
            Block
          </Button>
          {!isList && (
            <Button
              variant="ghost"
              type="button"
              size="sm"
              onClick={() => setRoundCount(roundCount + 1)}
            >
              <Plus size={13} />
              Add {isCircuit || hasBlockInterval ? "round" : "set"}
            </Button>
          )}
        </div>
      </div>
    </section>
  );
}

export function CoachStressDiagnostics({
  workout,
  athlete,
  exercises,
  parsedResult,
}: {
  workout: Workout;
  athlete: Athlete | undefined;
  exercises: Exercise[];
  parsedResult?: ParseWorkoutTextResult | null;
}) {
  const computed = useMemo(
    () => (parsedResult ? null : buildDiagnosticsFromWorkout(workout, athlete, exercises)),
    [parsedResult, workout, athlete, exercises],
  );
  const workload = parsedResult?.workload ?? computed!.workload;
  const diagExercises = parsedResult?.exercises ?? computed!.diagnostics;
  const warnings = parsedResult?.warnings ?? computed!.warnings;
  const errors = parsedResult?.errors ?? [];
  const durationLabel = formatProjectedDuration(estimateWorkoutSeconds(workout));
  const unit = athlete?.unit ?? "lb";

  return (
    <div className="coach-diagnostics" data-testid="coach-diagnostics">
      <div className="coach-diagnostics-head">
        <div>
          <strong>Coach Stress &amp; Load Diagnostics</strong>
          <small>
            {athlete ? `Previewing for ${athlete.name} (${unit})` : "Reference profile"} ·{" "}
            {durationLabel}
          </small>
        </div>
        <div className="coach-stress-kpis">
          <div>
            <span>S_mech</span>
            <strong className="tabular-nums">{workload.S_mech.toFixed(1)}</strong>
          </div>
          <div>
            <span>S_neuro</span>
            <strong className="tabular-nums">{workload.S_neuro.toFixed(1)}</strong>
          </div>
          <div>
            <span>S_met</span>
            <strong className="tabular-nums">{workload.S_met.toFixed(1)}</strong>
          </div>
          <div>
            <span>Density</span>
            <strong className="tabular-nums">{workload.restDensityFactor.toFixed(2)}×</strong>
          </div>
        </div>
      </div>

      {errors.length > 0 && (
        <div className="builder-alert builder-alert-error" role="alert">
          {errors.map((err, i) => (
            <p key={i}>{err}</p>
          ))}
        </div>
      )}

      {warnings.length > 0 && (
        <div className="builder-alert builder-alert-warn">
          {warnings.map((warn, i) => (
            <p key={i}>
              <AlertTriangle size={12} className="inline mr-1" />
              {warn}
            </p>
          ))}
        </div>
      )}

      {diagExercises.length > 0 && (
        <div className="coach-diag-list">
          {diagExercises.map((ex, idx) => {
            const pctSummary = ex.percents.some((p) => p !== null)
              ? Array.from(new Set(ex.percents)).length === 1
                ? `${ex.percents[0]}%`
                : ex.percents.map((p) => (p !== null ? `${p}%` : "Open")).join("/")
              : "Open";
            const rirUnique = Array.from(new Set(ex.projectedRirs));
            const rirSummary =
              rirUnique.length === 1
                ? `${rirUnique[0]} RIR`
                : ex.projectedRirs.map((r) => `${r}`).join("/") + " RIR";
            const weightSummary = ex.externalLoads.length
              ? `${ex.externalLoads[0]!.weight} ${ex.externalLoads[0]!.unit}`
              : ex.resolvedWeights.some((w) => w !== null)
                ? ex.resolvedWeights.map((w) => (w !== null ? `${w}` : "Open")).join("/") +
                  ` ${unit}`
                : ex.hasMissing1RM
                  ? "Blank (no 1RM)"
                  : "Open";
            return (
              <div className="coach-diag-row" key={`${ex.blockIndex}-${ex.exercise}-${idx}`}>
                <div className="min-w-0">
                  <strong>{ex.exercise}</strong>
                  <small>
                    {ex.blockTitle} · {ex.setCount} sets · {pctSummary} → {weightSummary}
                  </small>
                </div>
                <div className="coach-diag-meta">
                  <span>
                    {ex.deSubType ?? ex.effortMode}
                    {ex.plyoRating ? ` (p=${ex.plyoRating})` : ""}
                  </span>
                  <span className="tabular-nums">
                    E {ex.eTier.toFixed(2)} / M {ex.mTier.toFixed(2)}
                  </span>
                  <span>{ex.isUnilateral ? "Unilateral" : "Bilateral"}</span>
                  <span className="tabular-nums">
                    {rirSummary}
                    {ex.rirOverridden ? " (override)" : " (proj)"}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

export function WorkoutBuilderPanel({
  value,
  athletes,
  exercises,
  programs,
  savedBlocks = sampleSavedBlocks,
  blockClipboard = null,
  inProgram = false,
  onClose,
  onSave,
  onSaveBlockTemplate,
  onCopyBlockToClipboard,
  onCreateExercise,
  coachExerciseDefaults = {},
  onSaveCoachDefaults,
  onResetCoachDefaults,
  onNotice,
}: {
  value: Workout | "new";
  athletes: Athlete[];
  exercises: Exercise[];
  programs: Program[];
  savedBlocks?: SavedBlock[];
  blockClipboard?: Block | null;
  inProgram?: boolean;
  onClose: () => void;
  onSave: (w: Workout, destination?: WorkoutDestination) => void;
  onSaveBlockTemplate?: (saved: SavedBlock) => void;
  onCopyBlockToClipboard?: (block: Block) => void;
  onCreateExercise?: (input: string | CreateCustomExerciseInput) => Exercise;
  coachExerciseDefaults?: Record<string, CoachExerciseAttributeToken[]>;
  onSaveCoachDefaults?: (
    exerciseId: string,
    tokens: CoachExerciseAttributeToken[],
  ) => Promise<{ ok: boolean; error: string | null }> | void;
  onResetCoachDefaults?: (
    exerciseId: string,
  ) => Promise<{ ok: boolean; error: string | null }> | void;
  onNotice?:
    | ((
        text: string,
        tone?: "success" | "error",
        action?: { label: string; onClick: () => void },
      ) => void)
    | undefined;
}) {
  const [localSavedBlocks, setLocalSavedBlocks] = useState<SavedBlock[]>(() => savedBlocks);
  const activeSavedBlocks = onSaveBlockTemplate ? savedBlocks : localSavedBlocks;
  const [localExercises, setLocalExercises] = useState<Exercise[]>([]);
  const [editingLibraryExercise, setEditingLibraryExercise] = useState<Exercise | null>(null);
  const [localUndoNotice, setLocalUndoNotice] = useState<{
    text: string;
    onUndo: () => void;
  } | null>(null);
  const effectiveExercises = useMemo(() => {
    if (!localExercises.length) return exercises;
    const byId = new Map(localExercises.map((e) => [e.id, e]));
    const merged = exercises.map((e) => byId.get(e.id) ?? e);
    const seen = new Set(exercises.map((e) => e.id));
    return [...merged, ...localExercises.filter((e) => !seen.has(e.id))];
  }, [exercises, localExercises]);

  const handleCreateExercise = (input: string | CreateCustomExerciseInput): Exercise => {
    const created = onCreateExercise
      ? onCreateExercise(input)
      : createCustomExerciseRecord(input, effectiveExercises);
    setLocalExercises((prev) =>
      prev.some((e) => e.id === created.id) ? prev : [...prev, created],
    );
    return created;
  };

  const openEditExerciseModal = (exerciseName: string) => {
    const existing =
      findExerciseInLibrary(effectiveExercises, exerciseName) ??
      createCustomExerciseRecord(exerciseName, effectiveExercises);
    setEditingLibraryExercise(existing);
  };

  const [form, setForm] = useState<Workout>(() => {
    if (value !== "new") return cloneWorkout(value);
    const starterBlock = instantiateSavedBlock(
      savedBlocks.find((b) => b.id === "sb-tier1-strength") ??
        savedBlocks[0] ??
        sampleSavedBlocks[2]!,
    );
    return {
      id: crypto.randomUUID(),
      name: "",
      category: "Strength",
      blocks: [starterBlock],
    };
  });

  const [previewAthleteId, setPreviewAthleteId] = useState(athletes[0]?.id ?? "");
  const [cadenceDelta, setCadenceDelta] = useState(0);
  const [dragState, setDragState] = useState<DragPayload | null>(null);
  const [adjacentHoverSlot, setAdjacentHoverSlot] = useState<number | null>(null);
  const [localClipboard, setLocalClipboard] = useState<Block | null>(null);
  const [destination, setDestination] = useState("library");
  const [programId, setProgramId] = useState(programs[0]?.id ?? "");
  const [week, setWeek] = useState(0);
  const [day, setDay] = useState(0);
  const [inlineAdder, setInlineAdder] = useState<"block" | "exercise" | null>(null);

  const activeClipboard = blockClipboard ?? localClipboard;
  const previewAthlete = athletes.find((a) => a.id === previewAthleteId) ?? athletes[0];
  const selectedProgram = programs.find((p) => p.id === programId);

  const effectiveWorkout = useMemo(
    () =>
      cadenceDelta !== 0
        ? applyWorkoutCadenceAdjustment(form, { cadenceSecondsDelta: cadenceDelta })
        : form,
    [form, cadenceDelta],
  );

  const handleInsertSavedBlock = (saved: SavedBlock) => {
    const freshBlock = instantiateSavedBlock(saved);
    setForm((prev) => ({ ...prev, blocks: [...prev.blocks, freshBlock] }));
    setInlineAdder(null);
  };

  const makeDefaultWorkBlock = (
    blockPosition: number,
    firstExercise = "Back Squat",
    customTitle?: string,
  ): Block => {
    const fresh = newBlock(firstExercise);
    fresh.title =
      customTitle?.trim() || `TIER ${blockPosition + 1} ${form.category.toUpperCase()} BLOCK`;
    fresh.roundInterval = 180;
    fresh.sets = Array.from({ length: 3 }, (_, sIdx) => ({
      reps: 5,
      weight: null,
      weightSource: null,
      done: false,
      interval: 0,
      workSeconds: 0,
      percent: 75,
      rir: projectRirFromIntensity(75, "RE", 5, sIdx),
      rirManual: false,
    }));
    fresh.percent = 75;
    fresh.effort = "RE";
    fresh.effortMode = "RE";
    fresh.eTier = 1.4;
    fresh.mTier = 1.35;
    fresh.isUnilateral = false;
    return fresh;
  };

  const handleAddEmptyBlock = (insertAtIndex?: number, customTitle?: string) => {
    setForm((prev) => {
      const next = [...prev.blocks];
      const pos = insertAtIndex !== undefined ? insertAtIndex : next.length;
      const fresh = makeDefaultWorkBlock(pos, "Back Squat", customTitle);
      next.splice(pos, 0, fresh);
      return { ...prev, blocks: next };
    });
    setInlineAdder(null);
  };

  const handleAddRestBlockAt = (insertAtIndex: number) => {
    setForm((prev) => {
      const next = [...prev.blocks];
      next.splice(insertAtIndex, 0, newRestBlock(60, "Rest"));
      return { ...prev, blocks: next };
    });
  };

  const handleAddQuickExerciseToWorkout = (exerciseName: string, createdExercise?: Exercise) => {
    const clean = exerciseName.trim();
    if (!clean) return;
    const lib =
      createdExercise && !effectiveExercises.some((e) => e.id === createdExercise.id)
        ? [...effectiveExercises, createdExercise]
        : effectiveExercises;
    setForm((prev) => {
      const lastWorkIdx = [...prev.blocks].reverse().findIndex((b) => !isRestBlock(b));
      if (lastWorkIdx === -1) {
        const defaults = buildExerciseEntryDefaults(clean, lib, 3, coachExerciseDefaults);
        const fresh = makeDefaultWorkBlock(0, clean);
        fresh.effortMode = defaults.effortMode;
        if (defaults.deSubType) fresh.deSubType = defaults.deSubType;
        if (defaults.plyoRating !== undefined) fresh.plyoRating = defaults.plyoRating;
        fresh.eTier = defaults.eTier;
        fresh.mTier = defaults.mTier;
        fresh.isUnilateral = defaults.isUnilateral;
        fresh.percent = defaults.percent;
        if (defaults.attributes) fresh.attributes = defaults.attributes;
        fresh.effort = defaults.effort;
        fresh.sets = defaults.sets;
        return { ...prev, blocks: [...prev.blocks, fresh] };
      }
      const targetIndex = prev.blocks.length - 1 - lastWorkIdx;
      const targetBlock = prev.blocks[targetIndex]!;
      const rounds = Math.max(1, targetBlock.sets.length);
      const defaults = buildExerciseEntryDefaults(clean, lib, rounds, coachExerciseDefaults);
      const newSub = newSubExercise(clean, rounds);
      newSub.percent = defaults.percent;
      newSub.effortMode = defaults.effortMode;
      if (defaults.deSubType) newSub.deSubType = defaults.deSubType;
      if (defaults.plyoRating !== undefined) newSub.plyoRating = defaults.plyoRating;
      newSub.eTier = defaults.eTier;
      newSub.mTier = defaults.mTier;
      newSub.isUnilateral = defaults.isUnilateral;
      if (defaults.attributes) newSub.attributes = defaults.attributes;
      newSub.effort = defaults.effort;
      newSub.sets = defaults.sets;
      return {
        ...prev,
        blocks: prev.blocks.map((b, i) =>
          i === targetIndex ? { ...b, subExercises: [...(b.subExercises ?? []), newSub] } : b,
        ),
      };
    });
    setInlineAdder(null);
  };

  const handleSaveTemplate = (block: Block, name: string) => {
    const created = createSavedBlockTemplate(block, name, form.category);
    if (onSaveBlockTemplate) {
      onSaveBlockTemplate(created);
    } else {
      setLocalSavedBlocks((prev) => [created, ...prev]);
    }
  };

  const handleCopyBlock = (block: Block) => {
    const cloned = structuredClone(block);
    if (onCopyBlockToClipboard) onCopyBlockToClipboard(cloned);
    setLocalClipboard(cloned);
  };

  const handlePasteBlock = () => {
    if (!activeClipboard) return;
    const cloned = instantiateSavedBlock({
      id: "clipboard",
      name: activeClipboard.title || activeClipboard.exercise,
      category: form.category,
      block: activeClipboard,
    });
    setForm((prev) => ({ ...prev, blocks: [...prev.blocks, cloned] }));
  };

  const handleStartDrag = (payload: DragPayload, e: React.DragEvent) => {
    setDragState(payload);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData("text/plain", JSON.stringify(payload));
    }
  };

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const finalWorkout: Workout = {
          ...effectiveWorkout,
          id: form.id,
          name: form.name.trim(),
          category: form.category,
        };
        onSave(
          finalWorkout,
          inProgram
            ? undefined
            : {
                library: destination !== "program",
                programId: destination === "library" ? "" : programId,
                day: week * 7 + day,
              },
        );
      }}
    >
      <div className="builder-toolbar">
        <div className="flex items-center gap-2 flex-wrap">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold">
            <Layers size={14} />
            Structured Block Builder
          </span>
          <span
            className="inline-flex items-center gap-1 text-xs font-semibold text-muted-foreground tabular-nums"
            data-testid="builder-workout-duration"
            aria-label={`Workout estimated duration ${formatProjectedDuration(estimateWorkoutSeconds(effectiveWorkout))}`}
          >
            <Clock size={12} aria-hidden="true" />
            {formatProjectedDuration(estimateWorkoutSeconds(effectiveWorkout))}
          </span>
          <label className="text-builder-cadence">
            <span>Cadence</span>
            <select
              className="input w-auto h-8 py-1"
              aria-label="Program interval cadence adjustment"
              value={cadenceDelta}
              onChange={(e) => setCadenceDelta(Number(e.target.value))}
            >
              <option value={-30}>-30s / round</option>
              <option value={-15}>-15s / round</option>
              <option value={0}>Base interval (0s)</option>
              <option value={15}>+15s / round</option>
              <option value={30}>+30s / round</option>
            </select>
          </label>
        </div>

        <div className="flex items-center gap-2 flex-wrap">
          <select
            className="input w-auto max-w-44"
            aria-label="Preview athlete"
            value={previewAthlete?.id ?? ""}
            onChange={(e) => setPreviewAthleteId(e.target.value)}
          >
            {athletes.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="form-grid">
        <Field label="Workout name">
          <input
            className="input"
            required
            placeholder="e.g. Lower Body Strength"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        <Field label="Category">
          <select
            className="input"
            value={form.category}
            onChange={(e) => setForm({ ...form, category: e.target.value })}
          >
            {["Strength", "Power", "Conditioning", "Recovery"].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
        </Field>
      </div>

      <div className="builder-insert-bar">
        <SavedBlockTypeAhead savedBlocks={activeSavedBlocks} onInsert={handleInsertSavedBlock} />
        <Button type="button" variant="outline" size="sm" onClick={() => setInlineAdder("block")}>
          + Block
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setInlineAdder("exercise")}
        >
          + Exercise
        </Button>
        {activeClipboard && (
          <Button type="button" variant="outline" size="sm" onClick={handlePasteBlock}>
            <ClipboardPaste size={14} />
            Paste block ({activeClipboard.title || activeClipboard.exercise})
          </Button>
        )}
      </div>

      <div className="builder-blocks-stack">
        {(() => {
          const handleMoveExerciseTarget = (
            sourceBlockIdx: number,
            sourceItemIdx: number,
            target: MoveExerciseTarget,
          ) => {
            setForm((prev) => ({
              ...prev,
              blocks: moveExerciseWithinWorkout(prev.blocks, sourceBlockIdx, sourceItemIdx, target),
            }));
          };

          const renderAdjacentSlot = (slotIdx: number) => {
            const armed = dragState !== null;
            const active = armed && adjacentHoverSlot === slotIdx;
            const hint =
              dragState?.kind === "exercise"
                ? "Drop adjacent as standalone exercise"
                : "Drop block here";
            return (
              <div
                key={`builder-adj-${slotIdx}`}
                data-testid={`builder-adjacent-drop-${slotIdx}`}
                data-drop-kind="adjacent"
                className={`coach-adj-drop-slot ${armed ? "armed" : ""} ${active ? "active" : ""}`}
                onDragOver={(e) => {
                  if (!dragState) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setAdjacentHoverSlot(slotIdx);
                }}
                onDragLeave={() => setAdjacentHoverSlot((prev) => (prev === slotIdx ? null : prev))}
                onDrop={(e) => {
                  if (!dragState) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setAdjacentHoverSlot(null);
                  if (dragState.kind === "block") {
                    setForm((prev) => ({
                      ...prev,
                      blocks: moveWorkoutBlock(prev.blocks, dragState.blockIndex, slotIdx),
                    }));
                  } else if (dragState.kind === "exercise") {
                    handleMoveExerciseTarget(dragState.blockIndex, dragState.itemIndex, {
                      kind: "standalone",
                      insertBlockIndex: slotIdx,
                    });
                  }
                  setDragState(null);
                }}
              >
                {active && <span>{hint}</span>}
              </div>
            );
          };

          return (
            <>
              {renderAdjacentSlot(0)}
              {form.blocks.map((block, blockIdx) => (
                <div key={block.id} className="contents">
                  <StructuredBlockCard
                    block={block}
                    index={blockIdx}
                    totalBlocks={form.blocks.length}
                    exercises={effectiveExercises}
                    previewAthlete={previewAthlete}
                    workoutCategory={form.category}
                    dragState={dragState}
                    onStartDrag={handleStartDrag}
                    onEndDrag={() => {
                      setDragState(null);
                      setAdjacentHoverSlot(null);
                    }}
                    onDropBlock={(targetIdx) => {
                      if (dragState?.kind !== "block") return;
                      setForm((prev) => ({
                        ...prev,
                        blocks: reorderBlocks(prev.blocks, dragState.blockIndex, targetIdx),
                      }));
                      setDragState(null);
                      setAdjacentHoverSlot(null);
                    }}
                    onDropExerciseToBlock={(targetBlockIdx, targetItemIdx) => {
                      if (dragState?.kind !== "exercise") return;
                      handleMoveExerciseTarget(dragState.blockIndex, dragState.itemIndex, {
                        kind: "in-block",
                        blockIndex: targetBlockIdx,
                        insertItemIndex: targetItemIdx,
                      });
                      setDragState(null);
                      setAdjacentHoverSlot(null);
                    }}
                    onMoveBlock={(from, to) =>
                      setForm((prev) => ({ ...prev, blocks: reorderBlocks(prev.blocks, from, to) }))
                    }
                    onChange={(updated) =>
                      setForm((prev) => ({
                        ...prev,
                        blocks: prev.blocks.map((b) => (b.id === block.id ? updated : b)),
                      }))
                    }
                    onAddBlockAfter={() => handleAddEmptyBlock(blockIdx + 1)}
                    onDuplicate={() => {
                      const dup = instantiateSavedBlock({
                        id: "dup",
                        name: block.title || block.exercise,
                        category: form.category,
                        block,
                      });
                      setForm((prev) => {
                        const next = [...prev.blocks];
                        next.splice(blockIdx + 1, 0, dup);
                        return { ...prev, blocks: next };
                      });
                    }}
                    onCopyToClipboard={() => handleCopyBlock(block)}
                    onSaveTemplate={(name) => handleSaveTemplate(block, name)}
                    onCreateExercise={handleCreateExercise}
                    onEditExercise={openEditExerciseModal}
                    coachExerciseDefaults={coachExerciseDefaults}
                    onRemove={() =>
                      setForm((prev) => ({
                        ...prev,
                        blocks: prev.blocks.filter((b) => b.id !== block.id),
                      }))
                    }
                    onExerciseRemoved={(prevBlock, removedName) => {
                      const message = `Removed ${removedName}.`;
                      const handleUndo = () => {
                        setForm((prev) => ({
                          ...prev,
                          blocks: prev.blocks.map((b) => (b.id === prevBlock.id ? prevBlock : b)),
                        }));
                        setLocalUndoNotice(null);
                      };
                      if (onNotice) {
                        onNotice(message, "success", { label: "Undo", onClick: handleUndo });
                      } else {
                        setLocalUndoNotice({ text: message, onUndo: handleUndo });
                      }
                    }}
                  />
                  {renderAdjacentSlot(blockIdx + 1)}
                  {blockIdx < form.blocks.length - 1 &&
                    !isRestBlock(block) &&
                    !isRestBlock(form.blocks[blockIdx + 1]!) && (
                      <div
                        className="builder-rest-divider"
                        data-testid={`builder-rest-divider-${blockIdx}`}
                      >
                        <button
                          type="button"
                          className="builder-rest-divider-btn"
                          aria-label={`Insert rest between block ${blockIdx + 1} and block ${blockIdx + 2}`}
                          onClick={() => handleAddRestBlockAt(blockIdx + 1)}
                        >
                          <Plus size={11} />
                          Rest
                        </button>
                      </div>
                    )}
                </div>
              ))}
            </>
          );
        })()}
      </div>

      <div className="builder-workout-end-add">
        {inlineAdder === "block" ? (
          <InlineBlockPicker
            savedBlocks={activeSavedBlocks}
            ariaLabel="Add block to workout"
            testId="workout-inline-block-picker"
            onCreateNew={(title) => handleAddEmptyBlock(undefined, title)}
            onSelectSaved={handleInsertSavedBlock}
            onBack={() => setInlineAdder(null)}
          />
        ) : inlineAdder === "exercise" ? (
          <InlineExercisePicker
            exercises={effectiveExercises}
            ariaLabel="Add exercise to workout"
            testId="workout-inline-exercise-picker"
            onSelectExercise={handleAddQuickExerciseToWorkout}
            onCreateExercise={handleCreateExercise}
            onBack={() => setInlineAdder(null)}
          />
        ) : (
          <div className="flex items-center gap-2 flex-wrap">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setInlineAdder("block")}
            >
              + Block
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setInlineAdder("exercise")}
            >
              + Exercise
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              data-testid="builder-add-block-rest"
              onClick={() => handleAddRestBlockAt(form.blocks.length)}
            >
              + Block Rest
            </Button>
          </div>
        )}
      </div>

      <CoachStressDiagnostics
        workout={effectiveWorkout}
        athlete={previewAthlete}
        exercises={effectiveExercises}
      />

      {!inProgram && (
        <>
          <Field label="Save to">
            <select
              className="input"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
            >
              <option value="library">Workout library</option>
              <option value="program" disabled={!programs.length}>
                Program day only
              </option>
              <option value="both" disabled={!programs.length}>
                Library and program day
              </option>
            </select>
          </Field>
          {destination !== "library" && (
            <>
              <Field label="Program">
                <select
                  className="input"
                  value={programId}
                  onChange={(e) => {
                    setProgramId(e.target.value);
                    setWeek(0);
                  }}
                >
                  {programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </Field>
              <div className="form-grid">
                <Field label="Week">
                  <select
                    className="input"
                    value={week}
                    onChange={(e) => setWeek(Number(e.target.value))}
                  >
                    {Array.from({ length: selectedProgram?.weeks ?? 0 }, (_, i) => (
                      <option key={i} value={i}>
                        Week {i + 1}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Day">
                  <select
                    className="input"
                    value={day}
                    onChange={(e) => setDay(Number(e.target.value))}
                  >
                    {Array.from({ length: 7 }, (_, i) => (
                      <option key={i} value={i}>
                        Day {i + 1}
                      </option>
                    ))}
                  </select>
                </Field>
              </div>
            </>
          )}
        </>
      )}

      {localUndoNotice && (
        <div
          role="status"
          data-testid="workout-builder-undo-toast"
          className="flex items-center justify-between gap-2 rounded-md border border-border bg-muted/60 px-3 py-2 text-xs mb-2"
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
        <Button
          type="submit"
          disabled={
            !effectiveWorkout.blocks.length ||
            !form.name.trim() ||
            (!inProgram && destination !== "library" && !selectedProgram)
          }
        >
          <Check />
          Save workout
        </Button>
      </div>

      {editingLibraryExercise && (
        <ExerciseEditorModal
          value={editingLibraryExercise}
          coachOverride={coachExerciseDefaults[editingLibraryExercise.id] ?? null}
          onClose={() => setEditingLibraryExercise(null)}
          onSaveCoachDefaults={async (exerciseId, tokens) => {
            const res = await onSaveCoachDefaults?.(exerciseId, tokens);
            if (res && !res.ok) return res;
            setEditingLibraryExercise(null);
            return { ok: true, error: null };
          }}
          onResetCoachDefaults={onResetCoachDefaults}
        />
      )}
    </form>
  );
}
