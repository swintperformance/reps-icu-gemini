import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeftRight,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Clock,
  Copy,
  GripVertical,
  Pencil,
  Plus,
  Timer,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ExerciseEditorModal } from "@/components/exercise-library-view";
import {
  InlineBlockPicker,
  InlineExercisePicker,
  buildExerciseEntryDefaults,
} from "@/components/workout-builder-panel";
import {
  estimateBlockSeconds,
  estimateWorkoutSeconds,
  resolveBlockTimer,
  sessionClock,
} from "@/lib/session-timer";
import { calculateWorkload } from "@/lib/strength-workload-adapter";
import {
  EFFORT_PRESET_OPTIONS,
  EXERCISE_ATTRIBUTE_OPTIONS,
  applyEffortPresetToBlockItem,
  applyProgramProgression,
  inferEffortPresetFromItem,
  projectRirFromIntensity,
  resolveActiveExerciseAttributes,
  swapExerciseInBlock,
  toggleExerciseAttributeInBlock,
} from "@/lib/workoutBuilderParser";
import {
  MESOCYCLE_BOUNDARY_NEXT,
  MESOCYCLE_BOUNDARY_PREV,
  SET_TEST_MODE_OPTIONS,
  appendBlockItemSet,
  blockAllSets,
  blockDisplayName,
  blockItems,
  blockWorkItems,
  cloneWorkout,
  compareProgramMesocycleDays,
  createCustomExerciseRecord,
  createSavedBlockTemplate,
  createStandaloneBlockFromItem,
  exerciseMax,
  exerciseRequiresWeight,
  extractBlockItem,
  findExerciseInLibrary,
  inferImplementCountFromName,
  insertBlockItem,
  instantiateSavedBlock,
  isEligibleForBilateralSideToggle,
  isListBlock,
  isRestBlock,
  isRestBlockItem,
  isSetRirManual,
  moveExerciseWithinWorkout,
  moveWorkoutBlock,
  newBlock,
  newRestBlock,
  newRestSubExercise,
  newSubExercise,
  normalizeBlockType,
  normalizeExercise,
  parseClockSeconds,
  removeBlockItem,
  removeBlockItemSet,
  resizeBlockRounds,
  resolveAutoProjectedRir,
  resolveFinalSetRir,
  resolveSetTestMode,
  resolveSideMode,
  sampleSavedBlocks,
  setBlockType,
  stepMesocycleBlock,
  syncDayAcrossWeeks,
  syncWeekSlotsAcrossWeeks,
  toggleBlockItemSideSplit,
  updateBlockItemSet,
  type Athlete,
  type Block,
  type CoachExerciseAttributeToken,
  type CreateCustomExerciseInput,
  type EffortPresetKey,
  type Exercise,
  type Program,
  type SavedBlock,
  type SetTestMode,
  type Workout,
} from "@/lib/training";

const DAY_LABELS = ["Day 1", "Day 2", "Day 3", "Day 4", "Day 5", "Day 6", "Day 7"];

function isGenericDayWorkoutName(name: string): boolean {
  return /^(?:Wk\s+\d+\s+·\s+)?Day\s+\d+$/i.test(name.trim());
}

type ProgramDragPayload =
  | { kind: "program-workout"; sourceIndex: number }
  | { kind: "program-block"; sourceEntryIndex: number; blockIndex: number }
  | { kind: "program-exercise"; sourceEntryIndex: number; blockIndex: number; itemIndex: number };

function summarizeBlockShort(block: Block): string {
  if (isRestBlock(block)) {
    const sec = Math.max(5, block.restSeconds ?? 60);
    return `Rest · ${sec < 60 ? `${sec}s` : sessionClock(sec)}`;
  }
  const items = blockWorkItems(block);
  const first = items[0];
  if (!first) return block.exercise;
  const roundCount = first.sets.length;
  const pcts = first.sets.map((s) => (s.percent !== undefined ? s.percent : first.percent));
  const uniquePcts = Array.from(new Set(pcts.filter((p): p is number => p !== null)));
  const weights = Array.from(
    new Set(first.sets.map((s) => s.weight).filter((w): w is number => w !== null)),
  );
  const firstSet = first.sets[0];

  let target = "";
  if (uniquePcts.length > 0) {
    const allPcts = pcts.filter((p): p is number => p !== null);
    target =
      uniquePcts.length === 1
        ? `${uniquePcts[0]}% ×${firstSet?.reps ?? 5}`
        : `${allPcts.map((p) => `${p}%`).join("/")} ×${firstSet?.reps ?? 5}`;
  } else if (firstSet && firstSet.workSeconds > 0) {
    target = `${firstSet.workSeconds}s`;
  } else if (weights.length > 0) {
    target = `${weights[0]}${firstSet?.externalUnit ?? "lb"} ×${firstSet?.reps ?? 5}`;
  } else {
    target = `×${firstSet?.reps ?? 5}`;
  }

  const displayName = blockDisplayName(block);
  const customTitle = block.title?.trim();
  const titlePrefix =
    customTitle && customTitle.toLowerCase() !== displayName.toLowerCase()
      ? `${customTitle} · `
      : "";
  if (isListBlock(block)) {
    return `${titlePrefix}${displayName} (${target})`;
  }
  const timerTag =
    block.roundInterval && block.roundInterval > 0 ? `@${sessionClock(block.roundInterval)}` : "";
  return `${titlePrefix}${displayName} · ${roundCount}×${timerTag} (${target})`;
}

function summarizeWorkoutBlocks(workout: Workout) {
  return workout.blocks.map((block, blockIndex) => ({
    block,
    blockIndex,
    summary: summarizeBlockShort(block),
  }));
}

function BlockIntervalInput({
  valueSeconds,
  ariaLabel,
  testId,
  onCommit,
}: {
  valueSeconds: number | null | undefined;
  ariaLabel: string;
  testId?: string;
  onCommit: (nextSeconds: number | null) => void;
}) {
  const formatted =
    valueSeconds !== undefined && valueSeconds !== null && valueSeconds > 0
      ? sessionClock(valueSeconds)
      : "";
  const [draft, setDraft] = useState(formatted);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(formatted);
  }, [formatted, focused]);

  const commitDraft = (raw: string) => {
    const parsed = parseClockSeconds(raw);
    if (parsed === null) {
      setDraft(formatted);
      return;
    }
    onCommit(parsed > 0 ? parsed : null);
    setDraft(parsed > 0 ? sessionClock(parsed) : "");
  };

  return (
    <input
      type="text"
      inputMode="numeric"
      enterKeyHint="done"
      autoComplete="off"
      aria-label={ariaLabel}
      data-testid={testId}
      className="coach-interval-input tabular-nums"
      placeholder="00:00"
      value={draft}
      onFocus={() => setFocused(true)}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        if (/^\d{1,2}:\d{2}$/.test(next.trim())) {
          const parsed = parseClockSeconds(next);
          if (parsed !== null) {
            onCommit(parsed > 0 ? parsed : null);
          }
        }
      }}
      onBlur={() => {
        setFocused(false);
        commitDraft(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          commitDraft(draft);
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function FinalRirInput({
  value,
  isManual,
  ariaLabel,
  testId,
  onSetManual,
  onClearToAuto,
}: {
  value: number;
  isManual: boolean;
  ariaLabel: string;
  testId?: string;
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
      inputMode="numeric"
      enterKeyHint="done"
      autoComplete="off"
      min="0"
      max="6"
      step="0.5"
      aria-label={ariaLabel}
      data-testid={testId}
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

function SetCellInput({
  value,
  ariaLabel,
  testId,
  inputMode = "text",
  commitOnPattern,
  onCommit,
}: {
  value: string;
  ariaLabel: string;
  testId?: string;
  inputMode?: "text" | "numeric" | "decimal";
  commitOnPattern?: RegExp;
  onCommit: (raw: string) => void;
}) {
  const [draft, setDraft] = useState(value);
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(value);
  }, [value, focused]);

  return (
    <input
      type="text"
      inputMode={inputMode}
      enterKeyHint="done"
      autoComplete="off"
      aria-label={ariaLabel}
      data-testid={testId}
      className="coach-prog-cell-box coach-prog-cell-input tabular-nums"
      value={draft}
      onFocus={(e) => {
        setFocused(true);
        e.currentTarget.select();
      }}
      onChange={(e) => {
        const next = e.target.value;
        setDraft(next);
        if (commitOnPattern && commitOnPattern.test(next.trim())) {
          onCommit(next);
        }
      }}
      onBlur={() => {
        setFocused(false);
        if (draft !== value) onCommit(draft);
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          if (draft !== value) onCommit(draft);
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
    />
  );
}

function ColumnStressBarGraph({
  label,
  mech,
  neuro,
  met,
  mechScale,
  neuroScale,
  metScale,
  className = "",
  dataAttrs,
  testId,
}: {
  label: string;
  mech: number;
  neuro: number;
  met: number;
  mechScale: number;
  neuroScale: number;
  metScale: number;
  className?: string;
  dataAttrs?: Record<string, string>;
  testId?: string;
}) {
  const bars = [
    { key: "mech", label: "Mech", value: mech, scale: mechScale, tone: "mech" },
    { key: "neuro", label: "Neuro", value: neuro, scale: neuroScale, tone: "neuro" },
    { key: "met", label: "Met", value: met, scale: metScale, tone: "met" },
  ];

  return (
    <div
      className={`coach-stress-bar-card ${className}`}
      data-testid={testId}
      aria-label={`${label} stress: Mechanical ${mech.toFixed(1)}, Neuromuscular ${neuro.toFixed(1)}, Metabolic ${met.toFixed(1)}`}
      {...dataAttrs}
    >
      <div className="coach-stress-bar-cols">
        {bars.map((bar) => {
          const pct =
            bar.value > 0 && bar.scale > 0
              ? Math.max(8, Math.min(100, (bar.value / bar.scale) * 100))
              : 0;
          return (
            <div key={bar.key} className="coach-stress-bar-item">
              <span className="coach-stress-bar-val tabular-nums">{bar.value.toFixed(1)}</span>
              <div className="coach-stress-bar-track">
                <div
                  className={`coach-stress-bar-fill tone-${bar.tone}`}
                  data-stress-metric={bar.key}
                  style={{ height: `${pct}%` }}
                />
              </div>
              <span className="coach-stress-bar-label">{bar.label}</span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

type InlineAdderTarget =
  | {
      mode: "block";
      dayOffset: number;
      entryIndex: number | null;
      insertAfterIndex?: number;
      scopeKey: string;
    }
  | {
      mode: "exercise";
      dayOffset: number;
      entryIndex: number | null;
      blockIndex: number | "last";
      scopeKey: string;
    }
  | {
      mode: "swap";
      dayOffset: number;
      entryIndex: number;
      blockIndex: number;
      itemIndex: number;
      scopeKey: string;
    };

export function ProgramBuilderWorkspace({
  program,
  tab,
  workouts: _workouts,
  athletes,
  exercises,
  savedBlocks = sampleSavedBlocks,
  copyToAllWeeks: controlledCopyToAllWeeks,
  onChangeCopyToAllWeeks,
  onCreateExercise,
  coachExerciseDefaults = {},
  onSaveCoachDefaults,
  onResetCoachDefaults,
  onSaveBlockTemplate,
  onChangeTab,
  onChangeProgram,
  onNotice,
  onEditWorkout,
}: {
  program: Program;
  tab: "week" | "progression";
  workouts: Workout[];
  athletes: Athlete[];
  exercises: Exercise[];
  savedBlocks?: SavedBlock[];
  copyToAllWeeks?: boolean;
  onChangeCopyToAllWeeks?: (next: boolean) => void;
  onCreateExercise?: (input: string | CreateCustomExerciseInput) => Exercise;
  coachExerciseDefaults?: Record<string, CoachExerciseAttributeToken[]>;
  onSaveCoachDefaults?: (
    exerciseId: string,
    tokens: CoachExerciseAttributeToken[],
  ) => Promise<{ ok: boolean; error: string | null }> | void;
  onResetCoachDefaults?: (
    exerciseId: string,
  ) => Promise<{ ok: boolean; error: string | null }> | void;
  onSaveBlockTemplate?: (saved: SavedBlock) => void;
  onChangeTab?: (nextTab: "week" | "progression") => void;
  onChangeProgram: (next: Program) => void;
  onNotice?:
    | ((
        text: string,
        tone?: "success" | "error",
        action?: { label: string; onClick: () => void },
      ) => void)
    | undefined;
  onEditWorkout: (payload: {
    value: Workout | "new";
    index: number | null;
    dayOffset: number;
  }) => void;
}) {
  const [localExercises, setLocalExercises] = useState<Exercise[]>([]);
  const [localSavedBlocks, setLocalSavedBlocks] = useState<SavedBlock[]>([]);
  const [savedBlockFlashKey, setSavedBlockFlashKey] = useState<string | null>(null);
  const [openAttrScopeKey, setOpenAttrScopeKey] = useState<string | null>(null);
  const [editingExercise, setEditingExercise] = useState<Exercise | null>(null);
  const [openFinalRirScopes, setOpenFinalRirScopes] = useState<Record<string, boolean>>({});
  const [localUndoNotice, setLocalUndoNotice] = useState<{
    text: string;
    onUndo: () => void;
  } | null>(null);

  const effectiveExercises = useMemo(() => {
    if (!localExercises.length) return exercises;
    const localMap = new Map(localExercises.map((e) => [e.id, e]));
    const merged = exercises.map((e) => localMap.get(e.id) ?? e);
    const seen = new Set(merged.map((e) => e.id));
    return [...merged, ...localExercises.filter((e) => !seen.has(e.id))];
  }, [exercises, localExercises]);

  const effectiveSavedBlocks = useMemo(() => {
    if (!localSavedBlocks.length) return savedBlocks;
    const seenIds = new Set(localSavedBlocks.map((b) => b.id));
    const seenNames = new Set(localSavedBlocks.map((b) => b.name.trim().toLowerCase()));
    return [
      ...localSavedBlocks,
      ...savedBlocks.filter(
        (b) => !seenIds.has(b.id) && !seenNames.has(b.name.trim().toLowerCase()),
      ),
    ];
  }, [localSavedBlocks, savedBlocks]);

  const handleSaveBlockToLibrary = (
    block: Block,
    blockTitle: string,
    category: string,
    flashKey: string,
  ) => {
    const template = createSavedBlockTemplate(block, blockTitle, category);
    if (onSaveBlockTemplate) {
      onSaveBlockTemplate(template);
    } else {
      setLocalSavedBlocks((prev) => {
        const idx = prev.findIndex(
          (b) =>
            b.id === template.id ||
            b.name.trim().toLowerCase() === template.name.trim().toLowerCase(),
        );
        if (idx >= 0) return prev.map((b, i) => (i === idx ? template : b));
        return [template, ...prev];
      });
    }
    setSavedBlockFlashKey(flashKey);
    window.setTimeout(() => {
      setSavedBlockFlashKey((prev) => (prev === flashKey ? null : prev));
    }, 1500);
  };

  const handleCreateExercise = (input: string | CreateCustomExerciseInput): Exercise => {
    const created = onCreateExercise
      ? onCreateExercise(input)
      : createCustomExerciseRecord(input, effectiveExercises);
    setLocalExercises((prev) => [...prev.filter((e) => e.id !== created.id), created]);
    return created;
  };

  const openExerciseEditorForName = (exerciseName: string) => {
    const key = normalizeExercise(exerciseName);
    const existing = effectiveExercises.find((e) => normalizeExercise(e.name) === key);
    if (existing) {
      setEditingExercise(existing);
      return;
    }
    const created = handleCreateExercise(exerciseName);
    setEditingExercise(created);
  };
  const [internalTab, setInternalTab] = useState<"week" | "progression">(tab);
  const activeTab = onChangeTab ? tab : internalTab;
  const setTab = (nextTab: "week" | "progression") => {
    setInternalTab(nextTab);
    onChangeTab?.(nextTab);
  };

  useEffect(() => {
    setInternalTab(tab);
  }, [tab]);

  const initialDaySlot = useMemo(() => {
    const firstEntry = program.days[0];
    return firstEntry ? firstEntry.day % 7 : 0;
  }, [program.days]);

  const [selectedWeek, setSelectedWeek] = useState(0);
  const [activeMobileDay, setActiveMobileDay] = useState(0);
  const [activeProgWeek, setActiveProgWeek] = useState(0);
  const [selectedProgDayFilter, setSelectedProgDayFilter] = useState<number | "all">(
    initialDaySlot,
  );
  const [blockIndex, setBlockIndex] = useState(0);
  const [boundaryMessage, setBoundaryMessage] = useState<string | null>(null);
  const [dragPayload, setDragPayload] = useState<ProgramDragPayload | null>(null);
  const [dropTargetKey, setDropTargetKey] = useState<string | null>(null);
  const [internalCopyToAllWeeks, setInternalCopyToAllWeeks] = useState(false);
  const [inlineAdder, setInlineAdder] = useState<InlineAdderTarget | null>(null);

  const activeCopyToAllWeeks =
    controlledCopyToAllWeeks !== undefined ? controlledCopyToAllWeeks : internalCopyToAllWeeks;
  const setCopyToAllWeeks = (next: boolean) => {
    setInternalCopyToAllWeeks(next);
    onChangeCopyToAllWeeks?.(next);
  };

  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const progTouchStartRef = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    setSelectedWeek((w) => Math.max(0, Math.min(w, Math.max(0, program.weeks - 1))));
    setActiveProgWeek((w) => Math.max(0, Math.min(w, Math.max(0, program.weeks - 1))));
    setBlockIndex(0);
    setBoundaryMessage(null);
  }, [program.id, program.blockLength, program.weeks]);

  const refAthlete: Athlete = athletes[0] ?? {
    id: "ref",
    name: "Reference",
    initials: "RF",
    sport: "Strength",
    dob: "1998-01-01",
    bodyweight: 185,
    unit: "lb",
    roundingIncrement: 5,
    program: "",
    maxes: {},
    color: "mint",
  };

  const makeWorkBlockForProgram = (
    blockPos: number,
    exerciseName = "Back Squat",
    customTitle?: string,
  ): Block => {
    const fresh = newBlock(exerciseName);
    fresh.title =
      customTitle?.trim() || `TIER ${blockPos + 1} ${program.category.toUpperCase()} BLOCK`;
    fresh.roundInterval = 240;
    fresh.percent = 75;
    fresh.effort = "RE";
    fresh.effortMode = "RE";
    fresh.eTier = 1.4;
    fresh.mTier = 1.35;
    fresh.isUnilateral = false;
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
    return fresh;
  };

  const commitDaysChange = (nextDays: Program["days"], syncDayOffset?: number) => {
    const finalDays =
      activeCopyToAllWeeks && syncDayOffset !== undefined
        ? syncDayAcrossWeeks(nextDays, syncDayOffset, program.weeks)
        : nextDays;
    onChangeProgram({ ...program, days: finalDays });
  };

  const handleToggleCopyToAllWeeks = () => {
    const next = !activeCopyToAllWeeks;
    setCopyToAllWeeks(next);
    if (!next) return;
    if (activeTab === "progression" && selectedProgDayFilter !== "all") {
      const preferredDayOffset = activeProgWeek * 7 + selectedProgDayFilter;
      const fallbackEntry = program.days.find((d) => d.day % 7 === selectedProgDayFilter);
      const sourceDayOffset = program.days.some((d) => d.day === preferredDayOffset)
        ? preferredDayOffset
        : fallbackEntry?.day;
      if (sourceDayOffset !== undefined) {
        onChangeProgram({
          ...program,
          days: syncDayAcrossWeeks(program.days, sourceDayOffset, program.weeks),
        });
      }
      return;
    }
    const synced = syncWeekSlotsAcrossWeeks(program.days, selectedWeek, program.weeks);
    if (synced !== program.days) {
      onChangeProgram({ ...program, days: synced });
    }
  };

  const appendBlockToDay = (
    dayOffset: number,
    block: Block,
    targetEntryIndex?: number | null,
    insertAfterIndex?: number,
  ) => {
    const clonedBlock = isRestBlock(block)
      ? newRestBlock(block.restSeconds ?? 60, block.title ?? "Rest")
      : instantiateSavedBlock({
          id: "drop",
          name: block.title || block.exercise,
          category: program.category,
          block,
        });
    if (
      targetEntryIndex !== undefined &&
      targetEntryIndex !== null &&
      program.days[targetEntryIndex]
    ) {
      const nextDays = program.days.map((d, idx) => {
        if (idx !== targetEntryIndex) return d;
        const nextBlocks = [...d.workout.blocks];
        if (insertAfterIndex !== undefined) {
          nextBlocks.splice(insertAfterIndex + 1, 0, clonedBlock);
        } else {
          nextBlocks.push(clonedBlock);
        }
        return { ...d, workout: { ...d.workout, blocks: nextBlocks } };
      });
      commitDaysChange(nextDays, program.days[targetEntryIndex]!.day);
      setInlineAdder(null);
      return;
    }
    const existingIdx = program.days.findIndex((d) => d.day === dayOffset);
    if (existingIdx >= 0) {
      const nextDays = program.days.map((d, idx) =>
        idx === existingIdx
          ? { ...d, workout: { ...d.workout, blocks: [...d.workout.blocks, clonedBlock] } }
          : d,
      );
      commitDaysChange(nextDays, dayOffset);
    } else {
      const dayLabel = DAY_LABELS[dayOffset % 7] ?? `Day ${(dayOffset % 7) + 1}`;
      const newSession: Workout = {
        id: crypto.randomUUID(),
        name: dayLabel,
        category: program.category,
        blocks: [clonedBlock],
      };
      commitDaysChange([...program.days, { day: dayOffset, workout: newSession }], dayOffset);
    }
    setInlineAdder(null);
  };

  const createCustomBlockForDay = (
    dayOffset: number,
    title: string,
    targetEntryIndex?: number | null,
    insertAfterIndex?: number,
  ) => {
    const clean = title.trim();
    const entry =
      targetEntryIndex !== null && targetEntryIndex !== undefined
        ? program.days[targetEntryIndex]
        : undefined;
    const blockPos = entry ? entry.workout.blocks.length : 0;
    const fresh = makeWorkBlockForProgram(blockPos, "Back Squat", clean || undefined);
    appendBlockToDay(dayOffset, fresh, targetEntryIndex, insertAfterIndex);
  };

  const addExerciseToDay = (
    dayOffset: number,
    entryIndex: number | null,
    blockIdx: number | "last",
    exerciseName: string,
    createdExercise?: Exercise,
  ) => {
    const clean = exerciseName.trim();
    if (!clean) return;
    const exercisePool =
      createdExercise && !effectiveExercises.some((e) => e.id === createdExercise.id)
        ? [...effectiveExercises, createdExercise]
        : effectiveExercises;

    const createStarterBlock = (blockPos: number) => {
      const defaults = buildExerciseEntryDefaults(clean, exercisePool, 3, coachExerciseDefaults);
      const fresh = makeWorkBlockForProgram(blockPos, clean);
      fresh.percent = defaults.percent;
      fresh.effortMode = defaults.effortMode;
      if (defaults.deSubType) fresh.deSubType = defaults.deSubType;
      if (defaults.plyoRating !== undefined) fresh.plyoRating = defaults.plyoRating;
      fresh.eTier = defaults.eTier;
      fresh.fStruct = defaults.fStruct;
      fresh.mTier = defaults.mTier;
      fresh.isUnilateral = defaults.isUnilateral;
      fresh.implementCount = defaults.implementCount;
      if (defaults.attributes) fresh.attributes = defaults.attributes;
      else delete fresh.attributes;
      fresh.effort = defaults.effort;
      fresh.sets = defaults.sets;
      return fresh;
    };

    if (entryIndex === null || !program.days[entryIndex]) {
      const existingIdx = program.days.findIndex((d) => d.day === dayOffset);
      if (existingIdx === -1) {
        const dayLabel = DAY_LABELS[dayOffset % 7] ?? `Day ${(dayOffset % 7) + 1}`;
        const newSession: Workout = {
          id: crypto.randomUUID(),
          name: dayLabel,
          category: program.category,
          blocks: [createStarterBlock(0)],
        };
        commitDaysChange([...program.days, { day: dayOffset, workout: newSession }], dayOffset);
        setInlineAdder(null);
        return;
      }
      entryIndex = existingIdx;
    }

    const targetEntry = program.days[entryIndex]!;
    const nextDays = program.days.map((entry, idx) => {
      if (idx !== entryIndex) return entry;
      const blocks = [...entry.workout.blocks];
      const targetBlockIndex =
        blockIdx === "last"
          ? blocks.length - 1 - [...blocks].reverse().findIndex((b) => !isRestBlock(b))
          : blockIdx;

      if (
        targetBlockIndex < 0 ||
        !blocks[targetBlockIndex] ||
        isRestBlock(blocks[targetBlockIndex]!)
      ) {
        return {
          ...entry,
          workout: { ...entry.workout, blocks: [...blocks, createStarterBlock(blocks.length)] },
        };
      }

      const targetBlock = blocks[targetBlockIndex]!;
      const rounds = Math.max(1, targetBlock.sets.length);
      const defaults = buildExerciseEntryDefaults(
        clean,
        exercisePool,
        rounds,
        coachExerciseDefaults,
      );
      const newSub = newSubExercise(clean, rounds);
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
      blocks[targetBlockIndex] = {
        ...targetBlock,
        subExercises: [...(targetBlock.subExercises ?? []), newSub],
      };
      return { ...entry, workout: { ...entry.workout, blocks } };
    });

    commitDaysChange(nextDays, targetEntry.day);
    setInlineAdder(null);
  };

  const removeBlockFromEntry = (entryIndex: number, blockIdx: number) => {
    const targetDay = program.days[entryIndex]?.day;
    const nextDays = program.days
      .map((entry, idx) =>
        idx === entryIndex
          ? {
              ...entry,
              workout: {
                ...entry.workout,
                blocks: entry.workout.blocks.filter((_, bI) => bI !== blockIdx),
              },
            }
          : entry,
      )
      .filter((entry) => entry.workout.blocks.length > 0);
    commitDaysChange(nextDays, targetDay);
  };

  const updateBlockInEntry = (
    entryIndex: number,
    dayOffset: number,
    blockIdx: number,
    updater: (block: Block) => Block,
  ) => {
    const nextDays = program.days.map((entry, idx) =>
      idx === entryIndex
        ? {
            ...entry,
            workout: {
              ...entry.workout,
              blocks: entry.workout.blocks.map((b, bI) => (bI === blockIdx ? updater(b) : b)),
            },
          }
        : entry,
    );
    commitDaysChange(nextDays, dayOffset);
  };

  const removeExerciseFromEntry = (entryIndex: number, blockIdx: number, itemIndex: number) => {
    const prevDays = program.days.map((d) => ({ ...d, workout: cloneWorkout(d.workout) }));
    const targetDay = program.days[entryIndex]?.day;
    const removedBlock = program.days[entryIndex]?.workout.blocks[blockIdx];
    const removedName = removedBlock
      ? (blockItems(removedBlock)[itemIndex]?.exercise ?? "exercise")
      : "exercise";
    const nextDays = program.days
      .map((entry, idx) => {
        if (idx !== entryIndex) return entry;
        const nextBlocks: Block[] = [];
        entry.workout.blocks.forEach((b, bI) => {
          if (bI !== blockIdx) {
            nextBlocks.push(b);
            return;
          }
          const updated = removeBlockItem(b, itemIndex);
          if (updated) nextBlocks.push(updated);
        });
        return {
          ...entry,
          workout: {
            ...entry.workout,
            blocks: nextBlocks,
          },
        };
      })
      .filter((entry) => entry.workout.blocks.length > 0);
    commitDaysChange(nextDays, targetDay);
    const message = `Removed ${removedName}.`;
    const handleUndo = () => {
      commitDaysChange(prevDays, targetDay);
      setLocalUndoNotice(null);
    };
    if (onNotice) {
      onNotice(message, "success", { label: "Undo", onClick: handleUndo });
    } else {
      setLocalUndoNotice({ text: message, onUndo: handleUndo });
    }
  };

  const swapExerciseInEntry = (
    entryIndex: number,
    dayOffset: number,
    blockIdx: number,
    itemIndex: number,
    nextExerciseName: string,
    createdExercise?: Exercise,
  ) => {
    const exercisePool =
      createdExercise && !effectiveExercises.some((e) => e.id === createdExercise.id)
        ? [...effectiveExercises, createdExercise]
        : effectiveExercises;
    updateBlockInEntry(entryIndex, dayOffset, blockIdx, (b) =>
      swapExerciseInBlock(b, itemIndex, nextExerciseName, exercisePool, coachExerciseDefaults),
    );
    setInlineAdder(null);
  };

  const removeDayEntry = (index: number) => {
    const targetDay = program.days[index]?.day;
    const nextDays = program.days.filter((_, idx) => idx !== index);
    commitDaysChange(nextDays, targetDay);
  };

  const handleStartDrag = (payload: ProgramDragPayload, e: React.DragEvent) => {
    setDragPayload(payload);
    if (e.dataTransfer) {
      e.dataTransfer.effectAllowed = e.altKey ? "copy" : "copyMove";
      e.dataTransfer.setData("text/plain", JSON.stringify(payload));
    }
  };

  const handleDropOnTarget = (
    targetDayOffset: number,
    targetEntryIndex: number | null,
    e: React.DragEvent,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTargetKey(null);
    if (!dragPayload) return;

    const copyInsteadOfMove = Boolean(e.altKey);

    if (dragPayload.kind === "program-workout") {
      const sourceEntry = program.days[dragPayload.sourceIndex];
      if (!sourceEntry) {
        setDragPayload(null);
        return;
      }
      if (!copyInsteadOfMove && sourceEntry.day === targetDayOffset) {
        setDragPayload(null);
        return;
      }
      const clonedWorkout = cloneWorkout(sourceEntry.workout);
      if (copyInsteadOfMove) {
        clonedWorkout.id = crypto.randomUUID();
        commitDaysChange(
          [...program.days, { day: targetDayOffset, workout: clonedWorkout }],
          targetDayOffset,
        );
      } else {
        commitDaysChange(
          program.days.map((d, idx) =>
            idx === dragPayload.sourceIndex ? { ...d, day: targetDayOffset } : d,
          ),
          targetDayOffset,
        );
      }
    } else if (dragPayload.kind === "program-block") {
      const sourceEntry = program.days[dragPayload.sourceEntryIndex];
      const sourceBlock = sourceEntry?.workout.blocks[dragPayload.blockIndex];
      if (!sourceEntry || !sourceBlock) {
        setDragPayload(null);
        return;
      }
      if (!copyInsteadOfMove && targetEntryIndex === dragPayload.sourceEntryIndex) {
        setDragPayload(null);
        return;
      }
      const clonedBlock = isRestBlock(sourceBlock)
        ? newRestBlock(sourceBlock.restSeconds ?? 60, sourceBlock.title ?? "Rest")
        : instantiateSavedBlock({
            id: "drag-block",
            name: sourceBlock.title || sourceBlock.exercise,
            category: program.category,
            block: sourceBlock,
          });

      let nextDays = program.days.map((d) => ({ ...d, workout: cloneWorkout(d.workout) }));
      if (!copyInsteadOfMove && sourceEntry.workout.blocks.length > 1) {
        const src = nextDays[dragPayload.sourceEntryIndex];
        if (src) {
          src.workout.blocks = src.workout.blocks.filter(
            (_, bIdx) => bIdx !== dragPayload.blockIndex,
          );
        }
      }

      if (targetEntryIndex !== null && nextDays[targetEntryIndex]) {
        nextDays[targetEntryIndex]!.workout.blocks.push(clonedBlock);
      } else {
        const existingIdx = nextDays.findIndex((d) => d.day === targetDayOffset);
        if (existingIdx >= 0 && nextDays[existingIdx]) {
          nextDays[existingIdx]!.workout.blocks.push(clonedBlock);
        } else {
          const dayLabel = DAY_LABELS[targetDayOffset % 7] ?? `Day ${(targetDayOffset % 7) + 1}`;
          nextDays.push({
            day: targetDayOffset,
            workout: {
              id: crypto.randomUUID(),
              name: dayLabel,
              category: program.category,
              blocks: [clonedBlock],
            },
          });
        }
      }

      if (!copyInsteadOfMove && sourceEntry.workout.blocks.length <= 1) {
        nextDays = nextDays.filter((_, idx) => idx !== dragPayload.sourceEntryIndex);
      }
      commitDaysChange(nextDays, targetDayOffset);
    } else if (dragPayload.kind === "program-exercise") {
      const sourceEntry = program.days[dragPayload.sourceEntryIndex];
      const sourceBlock = sourceEntry?.workout.blocks[dragPayload.blockIndex];
      if (!sourceEntry || !sourceBlock || isRestBlock(sourceBlock)) {
        setDragPayload(null);
        return;
      }
      if (!copyInsteadOfMove && targetEntryIndex === dragPayload.sourceEntryIndex) {
        setDragPayload(null);
        return;
      }
      const extraction = extractBlockItem(sourceBlock, dragPayload.itemIndex);
      if (!extraction) {
        setDragPayload(null);
        return;
      }
      const standaloneBlock = createStandaloneBlockFromItem(
        extraction.extracted,
        isListBlock(sourceBlock) ? null : (sourceBlock.roundInterval ?? null),
      );

      let nextDays = program.days.map((d) => ({ ...d, workout: cloneWorkout(d.workout) }));
      const sourceWasEmptied =
        !copyInsteadOfMove &&
        extraction.remainingBlock === null &&
        sourceEntry.workout.blocks.length <= 1;

      if (!copyInsteadOfMove && !sourceWasEmptied) {
        const src = nextDays[dragPayload.sourceEntryIndex];
        if (src) {
          if (extraction.remainingBlock) {
            src.workout.blocks[dragPayload.blockIndex] = extraction.remainingBlock;
          } else {
            src.workout.blocks = src.workout.blocks.filter(
              (_, bIdx) => bIdx !== dragPayload.blockIndex,
            );
          }
        }
      }

      if (targetEntryIndex !== null && nextDays[targetEntryIndex]) {
        nextDays[targetEntryIndex]!.workout.blocks.push(standaloneBlock);
      } else {
        const existingIdx = nextDays.findIndex((d) => d.day === targetDayOffset);
        if (existingIdx >= 0 && nextDays[existingIdx]) {
          nextDays[existingIdx]!.workout.blocks.push(standaloneBlock);
        } else {
          const dayLabel = DAY_LABELS[targetDayOffset % 7] ?? `Day ${(targetDayOffset % 7) + 1}`;
          nextDays.push({
            day: targetDayOffset,
            workout: {
              id: crypto.randomUUID(),
              name: dayLabel,
              category: program.category,
              blocks: [standaloneBlock],
            },
          });
        }
      }

      if (sourceWasEmptied) {
        nextDays = nextDays.filter((_, idx) => idx !== dragPayload.sourceEntryIndex);
      }
      commitDaysChange(nextDays, targetDayOffset);
    }

    setDragPayload(null);
  };

  const handleDropBlockSlot = (
    targetDayOffset: number,
    targetEntryIndex: number | null,
    insertBlockIndex: number,
    e: React.DragEvent,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTargetKey(null);
    if (!dragPayload) return;

    const copyInsteadOfMove = Boolean(e.altKey);

    if (dragPayload.kind === "program-block") {
      const sourceEntry = program.days[dragPayload.sourceEntryIndex];
      const sourceBlock = sourceEntry?.workout.blocks[dragPayload.blockIndex];
      if (!sourceEntry || !sourceBlock) {
        setDragPayload(null);
        return;
      }

      if (targetEntryIndex !== null && targetEntryIndex === dragPayload.sourceEntryIndex) {
        const nextDays = program.days.map((d, idx) => {
          if (idx !== targetEntryIndex) return d;
          if (copyInsteadOfMove) {
            const dup = isRestBlock(sourceBlock)
              ? newRestBlock(sourceBlock.restSeconds ?? 60, sourceBlock.title ?? "Rest")
              : instantiateSavedBlock({
                  id: "drag-copy",
                  name: sourceBlock.title || sourceBlock.exercise,
                  category: program.category,
                  block: sourceBlock,
                });
            const nextBlocks = [...d.workout.blocks];
            nextBlocks.splice(Math.max(0, Math.min(nextBlocks.length, insertBlockIndex)), 0, dup);
            return { ...d, workout: { ...d.workout, blocks: nextBlocks } };
          }
          return {
            ...d,
            workout: {
              ...d.workout,
              blocks: moveWorkoutBlock(d.workout.blocks, dragPayload.blockIndex, insertBlockIndex),
            },
          };
        });
        commitDaysChange(nextDays, targetDayOffset);
        setDragPayload(null);
        return;
      }

      const clonedBlock = isRestBlock(sourceBlock)
        ? newRestBlock(sourceBlock.restSeconds ?? 60, sourceBlock.title ?? "Rest")
        : instantiateSavedBlock({
            id: "drag-block",
            name: sourceBlock.title || sourceBlock.exercise,
            category: program.category,
            block: sourceBlock,
          });
      let nextDays = program.days.map((d) => ({ ...d, workout: cloneWorkout(d.workout) }));
      const sourceWasEmptied = !copyInsteadOfMove && sourceEntry.workout.blocks.length <= 1;
      if (!copyInsteadOfMove && !sourceWasEmptied) {
        const src = nextDays[dragPayload.sourceEntryIndex];
        if (src) {
          src.workout.blocks = src.workout.blocks.filter(
            (_, bIdx) => bIdx !== dragPayload.blockIndex,
          );
        }
      }
      if (targetEntryIndex !== null && nextDays[targetEntryIndex]) {
        const nextBlocks = nextDays[targetEntryIndex]!.workout.blocks;
        nextBlocks.splice(
          Math.max(0, Math.min(nextBlocks.length, insertBlockIndex)),
          0,
          clonedBlock,
        );
      } else {
        const dayLabel = DAY_LABELS[targetDayOffset % 7] ?? `Day ${(targetDayOffset % 7) + 1}`;
        nextDays.push({
          day: targetDayOffset,
          workout: {
            id: crypto.randomUUID(),
            name: dayLabel,
            category: program.category,
            blocks: [clonedBlock],
          },
        });
      }
      if (sourceWasEmptied) {
        nextDays = nextDays.filter((_, idx) => idx !== dragPayload.sourceEntryIndex);
      }
      commitDaysChange(nextDays, targetDayOffset);
      setDragPayload(null);
      return;
    }

    if (dragPayload.kind === "program-exercise") {
      const sourceEntry = program.days[dragPayload.sourceEntryIndex];
      const sourceBlock = sourceEntry?.workout.blocks[dragPayload.blockIndex];
      if (!sourceEntry || !sourceBlock || isRestBlock(sourceBlock)) {
        setDragPayload(null);
        return;
      }

      if (
        targetEntryIndex !== null &&
        targetEntryIndex === dragPayload.sourceEntryIndex &&
        !copyInsteadOfMove
      ) {
        const nextDays = program.days.map((d, idx) =>
          idx === targetEntryIndex
            ? {
                ...d,
                workout: {
                  ...d.workout,
                  blocks: moveExerciseWithinWorkout(
                    d.workout.blocks,
                    dragPayload.blockIndex,
                    dragPayload.itemIndex,
                    { kind: "standalone", insertBlockIndex },
                  ),
                },
              }
            : d,
        );
        commitDaysChange(nextDays, targetDayOffset);
        setDragPayload(null);
        return;
      }

      const extraction = extractBlockItem(sourceBlock, dragPayload.itemIndex);
      if (!extraction) {
        setDragPayload(null);
        return;
      }
      const standaloneBlock = createStandaloneBlockFromItem(
        extraction.extracted,
        isListBlock(sourceBlock) ? null : (sourceBlock.roundInterval ?? null),
      );
      let nextDays = program.days.map((d) => ({ ...d, workout: cloneWorkout(d.workout) }));
      const sourceWasEmptied =
        !copyInsteadOfMove &&
        extraction.remainingBlock === null &&
        sourceEntry.workout.blocks.length <= 1;

      if (!copyInsteadOfMove && !sourceWasEmptied) {
        const src = nextDays[dragPayload.sourceEntryIndex];
        if (src) {
          if (extraction.remainingBlock) {
            src.workout.blocks[dragPayload.blockIndex] = extraction.remainingBlock;
          } else {
            src.workout.blocks = src.workout.blocks.filter(
              (_, bIdx) => bIdx !== dragPayload.blockIndex,
            );
          }
        }
      }

      if (targetEntryIndex !== null && nextDays[targetEntryIndex]) {
        const nextBlocks = nextDays[targetEntryIndex]!.workout.blocks;
        nextBlocks.splice(
          Math.max(0, Math.min(nextBlocks.length, insertBlockIndex)),
          0,
          standaloneBlock,
        );
      } else {
        const dayLabel = DAY_LABELS[targetDayOffset % 7] ?? `Day ${(targetDayOffset % 7) + 1}`;
        nextDays.push({
          day: targetDayOffset,
          workout: {
            id: crypto.randomUUID(),
            name: dayLabel,
            category: program.category,
            blocks: [standaloneBlock],
          },
        });
      }

      if (sourceWasEmptied) {
        nextDays = nextDays.filter((_, idx) => idx !== dragPayload.sourceEntryIndex);
      }
      commitDaysChange(nextDays, targetDayOffset);
      setDragPayload(null);
    }
  };

  const handleDropInsideBlock = (
    targetDayOffset: number,
    targetEntryIndex: number,
    targetBlockIndex: number,
    insertItemIndex: number | undefined,
    e: React.DragEvent,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setDropTargetKey(null);
    if (!dragPayload || dragPayload.kind !== "program-exercise") return;

    const copyInsteadOfMove = Boolean(e.altKey);
    const sourceEntry = program.days[dragPayload.sourceEntryIndex];
    const sourceBlock = sourceEntry?.workout.blocks[dragPayload.blockIndex];
    const destEntry = program.days[targetEntryIndex];
    const destBlock = destEntry?.workout.blocks[targetBlockIndex];
    if (
      !sourceEntry ||
      !sourceBlock ||
      !destEntry ||
      !destBlock ||
      isRestBlock(sourceBlock) ||
      isRestBlock(destBlock)
    ) {
      setDragPayload(null);
      return;
    }

    if (targetEntryIndex === dragPayload.sourceEntryIndex && !copyInsteadOfMove) {
      const nextDays = program.days.map((d, idx) =>
        idx === targetEntryIndex
          ? {
              ...d,
              workout: {
                ...d.workout,
                blocks: moveExerciseWithinWorkout(
                  d.workout.blocks,
                  dragPayload.blockIndex,
                  dragPayload.itemIndex,
                  { kind: "in-block", blockIndex: targetBlockIndex, insertItemIndex },
                ),
              },
            }
          : d,
      );
      commitDaysChange(nextDays, targetDayOffset);
      setDragPayload(null);
      return;
    }

    const extraction = extractBlockItem(sourceBlock, dragPayload.itemIndex);
    if (!extraction) {
      setDragPayload(null);
      return;
    }

    let nextDays = program.days.map((d) => ({ ...d, workout: cloneWorkout(d.workout) }));
    const targetWorkout = nextDays[targetEntryIndex]?.workout;
    const targetBlk = targetWorkout?.blocks[targetBlockIndex];
    if (targetWorkout && targetBlk) {
      targetWorkout.blocks[targetBlockIndex] = insertBlockItem(
        targetBlk,
        extraction.extracted,
        insertItemIndex,
      );
    }

    const sourceWasEmptied =
      !copyInsteadOfMove &&
      extraction.remainingBlock === null &&
      sourceEntry.workout.blocks.length <= 1;

    if (!copyInsteadOfMove && !sourceWasEmptied) {
      const src = nextDays[dragPayload.sourceEntryIndex];
      if (src) {
        if (extraction.remainingBlock) {
          src.workout.blocks[dragPayload.blockIndex] = extraction.remainingBlock;
        } else {
          src.workout.blocks = src.workout.blocks.filter(
            (_, bIdx) => bIdx !== dragPayload.blockIndex,
          );
        }
      }
    }

    if (sourceWasEmptied) {
      nextDays = nextDays.filter((_, idx) => idx !== dragPayload.sourceEntryIndex);
    }

    commitDaysChange(nextDays, targetDayOffset);
    setDragPayload(null);
  };

  const progressWeek = (
    weekIdx: number,
    options: Parameters<typeof applyProgramProgression>[1],
  ) => {
    onChangeProgram({
      ...program,
      days: program.days.map((entry) =>
        Math.floor(entry.day / 7) === weekIdx
          ? { ...entry, workout: applyProgramProgression(entry.workout, options) }
          : entry,
      ),
    });
  };

  const progressSingleEntry = (
    entryIndex: number,
    options: Parameters<typeof applyProgramProgression>[1],
  ) => {
    onChangeProgram({
      ...program,
      days: program.days.map((entry, idx) =>
        idx === entryIndex
          ? { ...entry, workout: applyProgramProgression(entry.workout, options) }
          : entry,
      ),
    });
  };

  const weekDayColumns = useMemo(
    () =>
      Array.from({ length: 7 }, (_, daySlot) => {
        const entries = program.days
          .map((entry, index) => ({ ...entry, index }))
          .filter(
            (entry) => Math.floor(entry.day / 7) === selectedWeek && entry.day % 7 === daySlot,
          );
        const stress = entries.reduce(
          (acc, entry) => {
            const load = calculateWorkload(
              entry.workout,
              refAthlete,
              "planned",
              effectiveExercises,
            );
            return {
              mech: acc.mech + load.S_mech,
              neuro: acc.neuro + load.S_neuro,
              met: acc.met + load.S_met,
            };
          },
          { mech: 0, neuro: 0, met: 0 },
        );
        const durationSeconds = entries.reduce(
          (sum, entry) => sum + estimateWorkoutSeconds(entry.workout),
          0,
        );
        return { daySlot, hasWorkout: entries.length > 0, entries, stress, durationSeconds };
      }),
    [program.days, selectedWeek, refAthlete, effectiveExercises],
  );

  const weekGridTemplate = useMemo(
    () =>
      weekDayColumns
        .map((col) => (col.hasWorkout ? "minmax(255px, 1.55fr)" : "minmax(150px, 0.78fr)"))
        .join(" "),
    [weekDayColumns],
  );

  const progression = useMemo(
    () => compareProgramMesocycleDays(program, blockIndex),
    [program, blockIndex],
  );

  const stepProgressionBlock = (direction: "prev" | "next") => {
    const result = stepMesocycleBlock(
      program.weeks,
      program.blockLength,
      progression.window.blockIndex,
      direction,
    );
    setBlockIndex(result.blockIndex);
    setBoundaryMessage(result.boundaryMessage);
  };

  const activeDayRow =
    selectedProgDayFilter !== "all"
      ? (progression.rows.find((r) => r.daySlot === selectedProgDayFilter) ?? progression.rows[0])
      : null;

  const progressionWeekCount = progression.window.weekIndices.length;
  const progressionGridTemplate =
    progressionWeekCount <= 4
      ? `repeat(${progressionWeekCount}, minmax(190px, 1fr))`
      : `repeat(${progressionWeekCount}, minmax(235px, 1fr))`;

  const renderSessionBlocks = (
    entry: { day: number; workout: Workout; index: number },
    ctx: {
      scopePrefix: "week" | "prog";
      dragBlockPrefix: "drag-program-block" | "drag-prog-block";
      dragExPrefix: "drag-week-exercise" | "drag-prog-exercise";
      labelSuffix: string;
    },
  ) => {
    const displayWorkout = entry.workout;
    const isDraggingBlockOrEx =
      dragPayload?.kind === "program-block" || dragPayload?.kind === "program-exercise";

    const renderAdjacentDropSlot = (slotIdx: number) => {
      const adjKey = `${ctx.scopePrefix}-adj-${entry.index}-${slotIdx}`;
      const isHovered = dropTargetKey === adjKey;
      const adjLabel =
        dragPayload?.kind === "program-exercise"
          ? "Drop adjacent as standalone exercise"
          : "Drop block here";
      return (
        <div
          key={adjKey}
          data-testid={adjKey}
          data-drop-kind="adjacent"
          aria-label={`Adjacent drop slot ${slotIdx + 1} in ${ctx.labelSuffix}`}
          className={`coach-adj-drop-slot ${isDraggingBlockOrEx ? "armed" : ""} ${isHovered ? "active" : ""}`}
          onDragOver={(e) => {
            if (!isDraggingBlockOrEx) return;
            e.preventDefault();
            e.stopPropagation();
            setDropTargetKey(adjKey);
          }}
          onDragLeave={() => setDropTargetKey((prev) => (prev === adjKey ? null : prev))}
          onDrop={(e) => {
            if (!isDraggingBlockOrEx) return;
            handleDropBlockSlot(entry.day, entry.index, slotIdx, e);
          }}
        >
          {isHovered && <span>{adjLabel}</span>}
        </div>
      );
    };

    return (
      <>
        {renderAdjacentDropSlot(0)}
        {displayWorkout.blocks.map((block, bIdx) => {
          if (isRestBlock(block)) {
            const restSec = Math.max(5, block.restSeconds ?? 60);
            const restDropKey = `${ctx.scopePrefix}-block-drop-${entry.index}-${bIdx}`;
            const canDropBlockOnRest =
              dragPayload?.kind === "program-block" &&
              !(dragPayload.sourceEntryIndex === entry.index && dragPayload.blockIndex === bIdx);
            return (
              <div key={block.id || bIdx} className="contents">
                <div
                  className={`coach-prog-rest-block ${dropTargetKey === restDropKey ? "drop-target" : ""}`}
                  data-testid={`${ctx.scopePrefix}-block-${entry.index}-${bIdx}`}
                  onDragOver={(e) => {
                    if (!canDropBlockOnRest) return;
                    e.preventDefault();
                    e.stopPropagation();
                    setDropTargetKey(restDropKey);
                  }}
                  onDragLeave={() =>
                    setDropTargetKey((prev) => (prev === restDropKey ? null : prev))
                  }
                  onDrop={(e) => {
                    if (!canDropBlockOnRest || dragPayload?.kind !== "program-block") return;
                    const slot =
                      dragPayload.sourceEntryIndex === entry.index && dragPayload.blockIndex < bIdx
                        ? bIdx + 1
                        : bIdx;
                    handleDropBlockSlot(entry.day, entry.index, slot, e);
                  }}
                >
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      draggable
                      aria-label={`Drag block Rest ${ctx.labelSuffix}`}
                      data-testid={`${ctx.dragBlockPrefix}-${entry.index}-${bIdx}`}
                      className="builder-drag-handle h-5 w-4"
                      onDragStart={(e) => {
                        e.stopPropagation();
                        handleStartDrag(
                          {
                            kind: "program-block",
                            sourceEntryIndex: entry.index,
                            blockIndex: bIdx,
                          },
                          e,
                        );
                      }}
                      onDragEnd={() => {
                        setDragPayload(null);
                        setDropTargetKey(null);
                      }}
                    >
                      <GripVertical size={11} />
                    </button>
                    <Clock size={12} />
                    <span className="font-semibold">Rest</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <div className="inline-flex items-center gap-1">
                      <input
                        type="number"
                        inputMode="numeric"
                        enterKeyHint="done"
                        autoComplete="off"
                        min={5}
                        step={5}
                        aria-label={`Rest block ${bIdx + 1} seconds ${ctx.labelSuffix}`}
                        data-testid={`${ctx.scopePrefix}-rest-block-input-${entry.index}-${bIdx}`}
                        className="coach-prog-cell-input w-14 text-center tabular-nums"
                        value={restSec}
                        onChange={(e) => {
                          const nextSec = Math.max(5, Number(e.target.value) || 30);
                          updateBlockInEntry(entry.index, entry.day, bIdx, (b) => ({
                            ...b,
                            restSeconds: nextSec,
                          }));
                        }}
                      />
                      <span className="text-[10px] text-muted-foreground">s</span>
                    </div>
                    <button
                      type="button"
                      className="coach-icon-btn"
                      aria-label={`Remove rest block ${bIdx + 1}`}
                      onClick={() => removeBlockFromEntry(entry.index, bIdx)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>
                {renderAdjacentDropSlot(bIdx + 1)}
              </div>
            );
          }

          const defaultBlockTitle = `TIER ${bIdx + 1} ${entry.workout.category.toUpperCase()} BLOCK`;
          const blockTitle = block.title?.trim() || defaultBlockTitle;
          const rounds = Math.max(1, block.sets.length);
          const items = blockItems(block);
          const blockDurationSeconds = estimateBlockSeconds(block, {
            isLastBlock: bIdx === displayWorkout.blocks.length - 1,
          });
          const resolvedBlockTimer = resolveBlockTimer(block);
          const timerEnabled = block.timerEnabled !== false;
          const blockDropKey = `${ctx.scopePrefix}-block-drop-${entry.index}-${bIdx}`;
          const canDropExerciseIntoBlock =
            dragPayload?.kind === "program-exercise" &&
            !(dragPayload.sourceEntryIndex === entry.index && dragPayload.blockIndex === bIdx);
          const canDropBlockHere =
            dragPayload?.kind === "program-block" &&
            !(dragPayload.sourceEntryIndex === entry.index && dragPayload.blockIndex === bIdx);
          const blockDropActive = dropTargetKey === blockDropKey;

          return (
            <div key={block.id || bIdx} className="contents">
              <div
                className={`coach-prog-block-card ${blockDropActive && dragPayload?.kind === "program-exercise" ? "drop-in-block" : ""} ${blockDropActive && dragPayload?.kind === "program-block" ? "drop-block-reorder" : ""}`}
                data-testid={`${ctx.scopePrefix}-block-${entry.index}-${bIdx}`}
                data-drop-kind={
                  blockDropActive && dragPayload?.kind === "program-exercise"
                    ? "in-block"
                    : undefined
                }
                onDragOver={(e) => {
                  if (!canDropExerciseIntoBlock && !canDropBlockHere) return;
                  e.preventDefault();
                  e.stopPropagation();
                  setDropTargetKey(blockDropKey);
                }}
                onDragLeave={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    setDropTargetKey((prev) => (prev === blockDropKey ? null : prev));
                  }
                }}
                onDrop={(e) => {
                  if (canDropExerciseIntoBlock && dragPayload?.kind === "program-exercise") {
                    handleDropInsideBlock(entry.day, entry.index, bIdx, undefined, e);
                    return;
                  }
                  if (canDropBlockHere && dragPayload?.kind === "program-block") {
                    const slot =
                      dragPayload.sourceEntryIndex === entry.index && dragPayload.blockIndex < bIdx
                        ? bIdx + 1
                        : bIdx;
                    handleDropBlockSlot(entry.day, entry.index, slot, e);
                  }
                }}
              >
                <div className="coach-prog-block-head">
                  <div className="coach-prog-block-title-wrap">
                    <button
                      type="button"
                      draggable
                      aria-label={`Drag block ${block.title || block.exercise} ${ctx.labelSuffix}`}
                      data-testid={`${ctx.dragBlockPrefix}-${entry.index}-${bIdx}`}
                      className="builder-drag-handle h-5 w-3.5 shrink-0"
                      onDragStart={(e) => {
                        e.stopPropagation();
                        handleStartDrag(
                          {
                            kind: "program-block",
                            sourceEntryIndex: entry.index,
                            blockIndex: bIdx,
                          },
                          e,
                        );
                      }}
                      onDragEnd={() => {
                        setDragPayload(null);
                        setDropTargetKey(null);
                      }}
                    >
                      <GripVertical size={11} />
                    </button>
                    <input
                      type="text"
                      aria-label={`Block ${bIdx + 1} title ${ctx.labelSuffix}`}
                      data-testid={`${ctx.scopePrefix}-block-title-${entry.index}-${bIdx}`}
                      className="coach-prog-block-title-input"
                      value={block.title !== undefined ? block.title : defaultBlockTitle}
                      placeholder={defaultBlockTitle}
                      onChange={(e) =>
                        updateBlockInEntry(entry.index, entry.day, bIdx, (b) => ({
                          ...b,
                          title: e.target.value,
                        }))
                      }
                    />
                  </div>

                  <div className="coach-prog-block-controls-inline">
                    <div
                      className="coach-effort-select-wrap coach-block-type-select-wrap"
                      title="Circuit: shared rounds and optional round interval. List: sequential exercises without rounds or block interval."
                    >
                      <span className="coach-effort-select-label" aria-hidden="true">
                        {normalizeBlockType(block.blockType) === "list" ? "List" : "Circuit"}
                      </span>
                      <ChevronDown size={10} className="coach-effort-select-chevron" />
                      <select
                        aria-label={`Block ${bIdx + 1} type ${ctx.labelSuffix}`}
                        data-testid={`${ctx.scopePrefix}-block-type-${entry.index}-${bIdx}`}
                        className="coach-effort-select-native"
                        value={normalizeBlockType(block.blockType)}
                        onChange={(e) => {
                          const nextType = normalizeBlockType(e.target.value);
                          updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                            setBlockType(b, nextType),
                          );
                        }}
                      >
                        <option value="circuit">Circuit</option>
                        <option value="list">List</option>
                      </select>
                    </div>

                    {!isListBlock(block) && (
                      <>
                        <div className="coach-block-inline-control">
                          <span className="coach-block-control-label">Rnds</span>
                          <div className="coach-rounds-stepper">
                            <input
                              type="number"
                              inputMode="numeric"
                              enterKeyHint="done"
                              autoComplete="off"
                              min={1}
                              max={20}
                              aria-label={`Block ${bIdx + 1} rounds ${ctx.labelSuffix}`}
                              data-testid={`${ctx.scopePrefix}-block-rounds-${entry.index}-${bIdx}`}
                              className="coach-rounds-input tabular-nums"
                              value={rounds}
                              onChange={(e) => {
                                const n = Number(e.target.value);
                                if (Number.isFinite(n) && n >= 1) {
                                  updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                    resizeBlockRounds(b, n),
                                  );
                                }
                              }}
                            />
                            <div className="coach-rounds-arrows">
                              <button
                                type="button"
                                className="coach-step-arrow-btn"
                                aria-label={`Increase rounds for block ${bIdx + 1} ${ctx.labelSuffix}`}
                                data-testid={`${ctx.scopePrefix}-block-rounds-up-${entry.index}-${bIdx}`}
                                onClick={() =>
                                  updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                    resizeBlockRounds(b, rounds + 1),
                                  )
                                }
                              >
                                <ChevronUp size={8} />
                              </button>
                              <button
                                type="button"
                                className="coach-step-arrow-btn"
                                aria-label={`Decrease rounds for block ${bIdx + 1} ${ctx.labelSuffix}`}
                                data-testid={`${ctx.scopePrefix}-block-rounds-down-${entry.index}-${bIdx}`}
                                disabled={rounds <= 1}
                                onClick={() =>
                                  updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                    resizeBlockRounds(b, rounds - 1),
                                  )
                                }
                              >
                                <ChevronDown size={8} />
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="coach-block-inline-control">
                          <span className="coach-block-control-label">Int</span>
                          <BlockIntervalInput
                            valueSeconds={block.roundInterval}
                            ariaLabel={`Block ${bIdx + 1} interval ${ctx.labelSuffix}`}
                            testId={`${ctx.scopePrefix}-block-interval-${entry.index}-${bIdx}`}
                            onCommit={(sec) =>
                              updateBlockInEntry(entry.index, entry.day, bIdx, (b) => ({
                                ...b,
                                roundInterval: sec,
                              }))
                            }
                          />
                        </div>

                        <button
                          type="button"
                          aria-pressed={timerEnabled}
                          aria-label={`Toggle timer for block ${bIdx + 1} ${ctx.labelSuffix}`}
                          data-testid={`${ctx.scopePrefix}-block-timer-toggle-${entry.index}-${bIdx}`}
                          className={`coach-block-timer-toggle ${timerEnabled ? `is-${resolvedBlockTimer.mode}` : "is-off"}`}
                          title={
                            timerEnabled
                              ? `Block timer: ${
                                  resolvedBlockTimer.mode === "work_rest"
                                    ? "Work/Rest"
                                    : resolvedBlockTimer.mode === "interval"
                                      ? "Interval"
                                      : "Off (manual)"
                                }. Click to disable.`
                              : "Block timer disabled. Click to enable."
                          }
                          onClick={() =>
                            updateBlockInEntry(entry.index, entry.day, bIdx, (b) => ({
                              ...b,
                              timerEnabled: b.timerEnabled === false ? true : false,
                            }))
                          }
                        >
                          <Timer size={10} />
                          <span data-testid={`${ctx.scopePrefix}-block-timer-mode-${entry.index}-${bIdx}`}>
                            {!timerEnabled
                              ? "Off"
                              : resolvedBlockTimer.mode === "work_rest"
                                ? "W/R"
                                : resolvedBlockTimer.mode === "interval"
                                  ? "Int"
                                  : "Off"}
                          </span>
                        </button>
                      </>
                    )}
                  </div>

                  <div className="coach-prog-block-actions">
                    <span
                      className="coach-block-duration tabular-nums"
                      data-testid={`${ctx.scopePrefix}-block-duration-${entry.index}-${bIdx}`}
                      aria-label={`Block ${bIdx + 1} total duration ${sessionClock(blockDurationSeconds)}`}
                    >
                      <Clock size={10} />
                      {sessionClock(blockDurationSeconds)}
                    </span>
                    {(() => {
                      const flashKey = `${ctx.scopePrefix}-${entry.index}-${bIdx}-${block.id || bIdx}`;
                      const isJustSaved = savedBlockFlashKey === flashKey;
                      return (
                        <button
                          type="button"
                          className={`coach-icon-btn coach-block-save-btn shrink-0 ${isJustSaved ? "saved" : ""}`}
                          title={
                            isJustSaved ? `Saved ${blockTitle}` : `Save ${blockTitle} to library`
                          }
                          aria-label={`Save block ${blockTitle} ${ctx.labelSuffix}`}
                          data-testid={`${ctx.scopePrefix}-block-save-${entry.index}-${bIdx}`}
                          onClick={() =>
                            handleSaveBlockToLibrary(
                              block,
                              blockTitle,
                              entry.workout.category || program.category,
                              flashKey,
                            )
                          }
                        >
                          {isJustSaved ? <Check size={12} /> : <BookmarkPlus size={12} />}
                        </button>
                      );
                    })()}
                    <button
                      type="button"
                      className="coach-icon-btn shrink-0"
                      title={`Remove ${blockTitle}`}
                      aria-label={`Remove ${blockTitle} ${ctx.labelSuffix}`}
                      onClick={() => removeBlockFromEntry(entry.index, bIdx)}
                    >
                      <Trash2 size={12} />
                    </button>
                  </div>
                </div>

                {blockDropActive && dragPayload?.kind === "program-exercise" && (
                  <div className="coach-inblock-drop-banner" data-drop-indicator="in-block">
                    Drop inside {blockTitle}
                  </div>
                )}

                <div className="coach-prog-block-body">
                  {items.map((item, itemIdx) => {
                    if (isRestBlockItem(item)) {
                      const sec = Math.max(5, item.restSeconds ?? 30);
                      return (
                        <div
                          key={item.id}
                          className="coach-prog-inblock-rest"
                          data-testid={`${ctx.scopePrefix}-inblock-rest-${entry.index}-${bIdx}-${itemIdx}`}
                          data-item-kind="rest"
                        >
                          <span className="inline-flex items-center gap-1 font-semibold">
                            <Clock size={10} />
                            Rest
                          </span>
                          <div className="flex items-center gap-1.5">
                            <input
                              type="number"
                              inputMode="numeric"
                              enterKeyHint="done"
                              autoComplete="off"
                              min={5}
                              step={5}
                              aria-label={`Block ${bIdx + 1} rest item ${itemIdx + 1} seconds ${ctx.labelSuffix}`}
                              className="coach-prog-cell-input w-14 text-center tabular-nums"
                              value={sec}
                              onChange={(e) => {
                                const nextSec = Math.max(5, Number(e.target.value) || 15);
                                const subIdx = itemIdx - 1;
                                updateBlockInEntry(entry.index, entry.day, bIdx, (b) => ({
                                  ...b,
                                  subExercises: (b.subExercises ?? []).map((s, idx) =>
                                    idx === subIdx ? { ...s, restSeconds: nextSec } : s,
                                  ),
                                }));
                              }}
                            />
                            <span className="text-[10px] text-muted-foreground">s</span>
                            <button
                              type="button"
                              className="coach-icon-btn"
                              aria-label={`Remove rest item ${itemIdx + 1} from block ${bIdx + 1} ${ctx.labelSuffix}`}
                              onClick={() => removeExerciseFromEntry(entry.index, bIdx, itemIdx)}
                            >
                              <Trash2 size={11} />
                            </button>
                          </div>
                        </div>
                      );
                    }

                    const exDropKey = `${ctx.scopePrefix}-ex-drop-${entry.index}-${bIdx}-${itemIdx}`;
                    const canDropOnEx =
                      dragPayload?.kind === "program-exercise" &&
                      !(
                        dragPayload.sourceEntryIndex === entry.index &&
                        dragPayload.blockIndex === bIdx &&
                        dragPayload.itemIndex === itemIdx
                      );
                    const exDropActive = dropTargetKey === exDropKey;
                    const savedEx = findExerciseInLibrary(effectiveExercises, item.exercise);
                    const hasExplicitAttrs = Boolean(
                      item.attributes && item.attributes.length > 0,
                    );
                    const baseActiveAttrs = resolveActiveExerciseAttributes(item, {
                      savedExercise: savedEx,
                      coachOverride: savedEx ? coachExerciseDefaults[savedEx.id] : null,
                    });
                    const effortPreset = inferEffortPresetFromItem(item);
                    const isMpItem = effortPreset === "movement";
                    const needsWeightCol = !isMpItem && exerciseRequiresWeight(item, savedEx);
                    const implCount: 1 | 2 =
                      item.implementCount ??
                      savedEx?.implementCount ??
                      inferImplementCountFromName(item.exercise);
                    const activeAttrs =
                      !hasExplicitAttrs &&
                      needsWeightCol &&
                      !baseActiveAttrs.includes("percent") &&
                      !baseActiveAttrs.includes("weight")
                        ? (["weight", ...baseActiveAttrs] as typeof baseActiveAttrs)
                        : baseActiveAttrs;
                    const exAttrScopeKey = `${ctx.scopePrefix}-ex-attr-${entry.index}-${bIdx}-${itemIdx}`;
                    const attrMenuOpen = openAttrScopeKey === exAttrScopeKey;
                    const hasPercentAttr = activeAttrs.includes("percent");
                    const hasWeightAttr = activeAttrs.includes("weight");
                    const hasRepsAttr = activeAttrs.includes("reps");
                    const blockHasClockOverride = Boolean(
                      !isListBlock(block) &&
                        block.roundInterval !== undefined &&
                        block.roundInterval !== null &&
                        block.roundInterval > 0,
                    );
                    const colCountClass = `cols-${Math.min(7, Math.max(1, activeAttrs.length))}`;
                    const hideTestAndFinalRir =
                      effortPreset === "movement" ||
                      (!hasPercentAttr &&
                        !hasWeightAttr &&
                        !hasRepsAttr &&
                        activeAttrs.includes("time"));

                    return (
                      <div
                        key={item.id}
                        data-testid={`${ctx.scopePrefix}-ex-row-${entry.index}-${bIdx}-${itemIdx}`}
                        data-drop-kind={exDropActive ? "in-block" : undefined}
                        className={`coach-prog-ex-row ${exDropActive ? "drop-in-block" : ""}`}
                        onDragOver={(e) => {
                          if (!canDropOnEx) return;
                          e.preventDefault();
                          e.stopPropagation();
                          setDropTargetKey(exDropKey);
                        }}
                        onDragLeave={() =>
                          setDropTargetKey((prev) => (prev === exDropKey ? null : prev))
                        }
                        onDrop={(e) => {
                          if (!canDropOnEx || dragPayload?.kind !== "program-exercise") return;
                          const targetInsertIdx =
                            dragPayload.sourceEntryIndex === entry.index &&
                            dragPayload.blockIndex === bIdx &&
                            dragPayload.itemIndex < itemIdx
                              ? itemIdx + 1
                              : itemIdx;
                          handleDropInsideBlock(entry.day, entry.index, bIdx, targetInsertIdx, e);
                        }}
                      >
                        <div className="coach-prog-ex-name-row">
                          <button
                            type="button"
                            draggable
                            aria-label={`Drag exercise ${item.exercise} ${ctx.labelSuffix}`}
                            data-testid={`${ctx.dragExPrefix}-${entry.index}-${bIdx}-${itemIdx}`}
                            className="builder-drag-handle coach-prog-ex-drag"
                            onDragStart={(e) => {
                              e.stopPropagation();
                              handleStartDrag(
                                {
                                  kind: "program-exercise",
                                  sourceEntryIndex: entry.index,
                                  blockIndex: bIdx,
                                  itemIndex: itemIdx,
                                },
                                e,
                              );
                            }}
                            onDragEnd={() => {
                              setDragPayload(null);
                              setDropTargetKey(null);
                            }}
                          >
                            <GripVertical size={11} />
                          </button>
                          <div className="coach-prog-ex-name">{item.exercise}</div>
                          {isEligibleForBilateralSideToggle(item, savedEx) && (() => {
                            const activeSideMode = resolveSideMode(item, item.sets[0] ?? null, {
                              isIntervalTracking:
                                activeAttrs.includes("interval") ||
                                activeAttrs.includes("time") ||
                                activeAttrs.includes("restInterval"),
                              isUnilateralFallback: Boolean(
                                item.isUnilateral ?? savedEx?.isUnilateral,
                              ),
                            });
                            const isSplitOn =
                              activeSideMode === "per_side" ||
                              activeSideMode === "alternating_split";
                            return (
                              <button
                                type="button"
                                aria-pressed={isSplitOn}
                                aria-label={`Split L/R (2×) for ${item.exercise} ${ctx.labelSuffix}`}
                                title={
                                  isSplitOn
                                    ? "Runs Left then Right (2×). Click to run once."
                                    : "Click to run twice: 1× Left, 1× Right."
                                }
                                data-testid={`${ctx.scopePrefix}-ex-side-toggle-${entry.index}-${bIdx}-${itemIdx}`}
                                className={`coach-side-toggle-btn ${isSplitOn ? "active" : ""}`}
                                onClick={() =>
                                  updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                    toggleBlockItemSideSplit(b, itemIdx, !isSplitOn),
                                  )
                                }
                              >
                                L/R
                              </button>
                            );
                          })()}
                          <button
                            type="button"
                            className="coach-icon-btn coach-prog-ex-edit"
                            title={`Customize ${item.exercise} in Exercise Bank`}
                            aria-label={`Customize ${item.exercise} ${ctx.labelSuffix}`}
                            data-testid={`${ctx.scopePrefix}-ex-edit-${entry.index}-${bIdx}-${itemIdx}`}
                            onClick={() => openExerciseEditorForName(item.exercise)}
                          >
                            <Pencil size={11} />
                          </button>
                          <button
                            type="button"
                            className="coach-icon-btn coach-prog-ex-swap"
                            title={`Swap ${item.exercise}`}
                            aria-label={`Swap exercise ${item.exercise} ${ctx.labelSuffix}`}
                            data-testid={`${ctx.scopePrefix}-ex-swap-${entry.index}-${bIdx}-${itemIdx}`}
                            onClick={() =>
                              setInlineAdder((prev) =>
                                prev?.scopeKey ===
                                `${ctx.scopePrefix}-ex-swap-${entry.index}-${bIdx}-${itemIdx}`
                                  ? null
                                  : {
                                      mode: "swap",
                                      dayOffset: entry.day,
                                      entryIndex: entry.index,
                                      blockIndex: bIdx,
                                      itemIndex: itemIdx,
                                      scopeKey: `${ctx.scopePrefix}-ex-swap-${entry.index}-${bIdx}-${itemIdx}`,
                                    },
                              )
                            }
                          >
                            <ArrowLeftRight size={11} />
                          </button>
                          <button
                            type="button"
                            className="coach-icon-btn coach-prog-ex-del"
                            title={`Remove ${item.exercise}`}
                            aria-label={`Remove exercise ${item.exercise} ${ctx.labelSuffix}`}
                            data-testid={`${ctx.scopePrefix}-ex-remove-${entry.index}-${bIdx}-${itemIdx}`}
                            onClick={() => removeExerciseFromEntry(entry.index, bIdx, itemIdx)}
                          >
                            <Trash2 size={11} />
                          </button>
                        </div>

                        <div className="coach-prog-ex-controls-row">
                          <div className="coach-effort-select-wrap">
                            <span className="coach-effort-select-label" aria-hidden="true">
                              {EFFORT_PRESET_OPTIONS.find((opt) => opt.key === effortPreset)
                                ?.label ?? effortPreset}
                            </span>
                            <ChevronDown size={10} className="coach-effort-select-chevron" />
                            <select
                              aria-label={`Effort level for ${item.exercise} ${ctx.labelSuffix}`}
                              data-testid={`${ctx.scopePrefix}-ex-effort-${entry.index}-${bIdx}-${itemIdx}`}
                              className="coach-effort-select-native"
                              value={effortPreset}
                              onChange={(e) =>
                                updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                  applyEffortPresetToBlockItem(
                                    b,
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
                            aria-label={`Attributes for ${item.exercise} ${ctx.labelSuffix}`}
                            aria-expanded={attrMenuOpen}
                            data-testid={`${ctx.scopePrefix}-ex-attr-btn-${entry.index}-${bIdx}-${itemIdx}`}
                            className={`coach-attr-toggle-btn ${attrMenuOpen ? "active" : ""}`}
                            onClick={() =>
                              setOpenAttrScopeKey((prev) =>
                                prev === exAttrScopeKey ? null : exAttrScopeKey,
                              )
                            }
                          >
                            + Attr
                          </button>
                        </div>

                        {attrMenuOpen && (
                          <div
                            className="coach-attr-menu"
                            data-testid={`${ctx.scopePrefix}-ex-attr-menu-${entry.index}-${bIdx}-${itemIdx}`}
                            role="group"
                            aria-label={`Attributes options for ${item.exercise} ${ctx.labelSuffix}`}
                          >
                            {EXERCISE_ATTRIBUTE_OPTIONS.map((attrOpt) => {
                              const isActive = activeAttrs.includes(attrOpt.key);
                              const disableOff = isActive && activeAttrs.length <= 1;
                              return (
                                <button
                                  key={attrOpt.key}
                                  type="button"
                                  disabled={disableOff}
                                  aria-pressed={isActive}
                                  data-testid={`${ctx.scopePrefix}-ex-attr-opt-${entry.index}-${bIdx}-${itemIdx}-${attrOpt.key}`}
                                  className={`coach-attr-opt-btn ${isActive ? "active" : ""}`}
                                  onClick={() =>
                                    updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                      toggleExerciseAttributeInBlock(
                                        b,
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
                                isUnilateralFallback: Boolean(
                                  item.isUnilateral ?? savedEx?.isUnilateral,
                                ),
                              });
                              const isSplitOn =
                                activeSideMode === "per_side" ||
                                activeSideMode === "alternating_split";
                              return (
                                <button
                                  type="button"
                                  aria-pressed={isSplitOn}
                                  data-testid={`${ctx.scopePrefix}-ex-attr-side-toggle-${entry.index}-${bIdx}-${itemIdx}`}
                                  className={`coach-attr-opt-btn ${isSplitOn ? "active" : ""}`}
                                  onClick={() =>
                                    updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                      toggleBlockItemSideSplit(b, itemIdx, !isSplitOn),
                                    )
                                  }
                                >
                                  L/R (2×)
                                </button>
                              );
                            })()}
                          </div>
                        )}

                        {inlineAdder?.scopeKey ===
                          `${ctx.scopePrefix}-ex-swap-${entry.index}-${bIdx}-${itemIdx}` &&
                          inlineAdder.mode === "swap" && (
                            <div className="coach-ex-swap-picker">
                              <InlineExercisePicker
                                exercises={effectiveExercises}
                                ariaLabel={`Swap ${item.exercise} ${ctx.labelSuffix}`}
                                testId={`${ctx.scopePrefix}-ex-swap-picker-${entry.index}-${bIdx}-${itemIdx}`}
                                onSelectExercise={(name, created) =>
                                  swapExerciseInEntry(
                                    entry.index,
                                    entry.day,
                                    bIdx,
                                    itemIdx,
                                    name,
                                    created,
                                  )
                                }
                                onCreateExercise={handleCreateExercise}
                                onBack={() => setInlineAdder(null)}
                              />
                            </div>
                          )}

                        <div className="coach-prog-ex-body">
                          <div className="coach-prog-sets-table">
                            <div
                              className={`coach-prog-sets-head ${hideTestAndFinalRir ? "" : "with-flags"} ${colCountClass}`}
                            >
                              <span />
                              {activeAttrs.map((attrKey) => {
                                if (attrKey === "interval") {
                                  return (
                                    <span
                                      key={attrKey}
                                      className={
                                        blockHasClockOverride ? "coach-attr-overridden" : undefined
                                      }
                                      title={
                                        blockHasClockOverride
                                          ? "Block interval overrides exercise interval"
                                          : undefined
                                      }
                                    >
                                      Int
                                    </span>
                                  );
                                }
                                if (attrKey === "weight") {
                                  return (
                                    <span
                                      key={attrKey}
                                      title={
                                        implCount === 2
                                          ? "Per-implement weight (2× implement)"
                                          : undefined
                                      }
                                    >
                                      {implCount === 2 ? "Weight (ea)" : "Weight"}
                                    </span>
                                  );
                                }
                                const label =
                                  EXERCISE_ATTRIBUTE_OPTIONS.find((o) => o.key === attrKey)
                                    ?.shortLabel ?? attrKey;
                                return <span key={attrKey}>{label}</span>;
                              })}
                              {!hideTestAndFinalRir && (
                                <span
                                  className="coach-prog-head-flag"
                                  title="1RM / rep-max Test Set"
                                >
                                  Test
                                </span>
                              )}
                            </div>
                            {item.sets.map((set, sIdx) => {
                              const pct = set.percent !== undefined ? set.percent : item.percent;
                              const pctDisplay = pct !== null ? `${pct}%` : "Open";
                              const extDisplay =
                                set.weight !== null
                                  ? `${set.weight}${set.externalUnit ?? "lb"}`
                                  : "Open";
                              const intDisplay =
                                set.interval > 0
                                  ? set.interval < 60
                                    ? `${set.interval}s`
                                    : sessionClock(set.interval)
                                  : "0s";
                              const restIntSec = set.restIntervalSec ?? 0;
                              const restIntDisplay =
                                restIntSec > 0
                                  ? restIntSec < 60
                                    ? `${restIntSec}s`
                                    : sessionClock(restIntSec)
                                  : "0s";
                              const itemMax = exerciseMax(refAthlete.maxes, item.exercise) ?? null;
                              const rirVal = resolveFinalSetRir(
                                set,
                                item.effortMode ?? "RE",
                                item.percent,
                                sIdx,
                                itemMax,
                              );

                              return (
                                <div
                                  key={sIdx}
                                  className={`coach-prog-set-line ${hideTestAndFinalRir ? "" : "with-flags"} ${colCountClass}`}
                                >
                                  <span className="coach-prog-set-num">Set {sIdx + 1}</span>
                                  {activeAttrs.map((attrKey) => {
                                    if (attrKey === "percent") {
                                      const pctTestId = hasWeightAttr
                                        ? `${ctx.scopePrefix}-set-percent-${entry.index}-${bIdx}-${itemIdx}-${sIdx}`
                                        : `${ctx.scopePrefix}-set-weight-${entry.index}-${bIdx}-${itemIdx}-${sIdx}`;
                                      return (
                                        <SetCellInput
                                          key={attrKey}
                                          value={pctDisplay}
                                          ariaLabel={`${item.exercise} set ${sIdx + 1} %1RM ${ctx.labelSuffix}`}
                                          testId={pctTestId}
                                          inputMode="decimal"
                                          commitOnPattern={/^(?:\d+(?:\.\d+)?\s*%?|open|none|)$/i}
                                          onCommit={(raw) =>
                                            updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                              updateBlockItemSet(b, itemIdx, sIdx, {
                                                percentText: raw,
                                                athleteMax: itemMax,
                                              }),
                                            )
                                          }
                                        />
                                      );
                                    }
                                    if (attrKey === "weight") {
                                      return (
                                        <SetCellInput
                                          key={attrKey}
                                          value={extDisplay}
                                          ariaLabel={`${item.exercise} set ${sIdx + 1} weight ${ctx.labelSuffix}`}
                                          testId={`${ctx.scopePrefix}-set-weight-${entry.index}-${bIdx}-${itemIdx}-${sIdx}`}
                                          inputMode="decimal"
                                          commitOnPattern={
                                            /^(?:\d+(?:\.\d+)?\s*(?:lbs?|kg)?|open|none|)$/i
                                          }
                                          onCommit={(raw) =>
                                            updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                              updateBlockItemSet(b, itemIdx, sIdx, {
                                                externalWeightText: raw,
                                                athleteMax: itemMax,
                                              }),
                                            )
                                          }
                                        />
                                      );
                                    }
                                    if (attrKey === "reps") {
                                      return (
                                        <SetCellInput
                                          key={attrKey}
                                          value={`${set.reps}`}
                                          ariaLabel={`${item.exercise} set ${sIdx + 1} reps ${ctx.labelSuffix}`}
                                          testId={`${ctx.scopePrefix}-set-target-${entry.index}-${bIdx}-${itemIdx}-${sIdx}`}
                                          inputMode="numeric"
                                          commitOnPattern={/^\d+$/}
                                          onCommit={(raw) => {
                                            const num = parseInt(raw.replace(/[^\d]/g, ""), 10);
                                            if (!Number.isFinite(num)) return;
                                            updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                              updateBlockItemSet(b, itemIdx, sIdx, {
                                                reps: Math.max(1, num),
                                                athleteMax: itemMax,
                                              }),
                                            );
                                          }}
                                        />
                                      );
                                    }
                                    if (attrKey === "time") {
                                      const timeTestId = hasRepsAttr
                                        ? `${ctx.scopePrefix}-set-time-${entry.index}-${bIdx}-${itemIdx}-${sIdx}`
                                        : `${ctx.scopePrefix}-set-target-${entry.index}-${bIdx}-${itemIdx}-${sIdx}`;
                                      return (
                                        <SetCellInput
                                          key={attrKey}
                                          value={`${set.workSeconds}s`}
                                          ariaLabel={`${item.exercise} set ${sIdx + 1} time ${ctx.labelSuffix}`}
                                          testId={timeTestId}
                                          inputMode="numeric"
                                          commitOnPattern={/^(?:\d+\s*s?|\d{1,2}:\d{2})$/i}
                                          onCommit={(raw) => {
                                            const sec = parseClockSeconds(raw);
                                            if (sec === null) return;
                                            updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                              updateBlockItemSet(b, itemIdx, sIdx, {
                                                workSeconds: sec,
                                              }),
                                            );
                                          }}
                                        />
                                      );
                                    }
                                    if (attrKey === "interval") {
                                      return (
                                        <SetCellInput
                                          key={attrKey}
                                          value={intDisplay}
                                          ariaLabel={`${item.exercise} set ${sIdx + 1} interval ${ctx.labelSuffix}`}
                                          testId={`${ctx.scopePrefix}-set-interval-${entry.index}-${bIdx}-${itemIdx}-${sIdx}`}
                                          inputMode="numeric"
                                          commitOnPattern={/^(?:\d+\s*s?|\d{1,2}:\d{2})$/i}
                                          onCommit={(raw) => {
                                            const sec = parseClockSeconds(raw);
                                            if (sec === null) return;
                                            updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                              updateBlockItemSet(b, itemIdx, sIdx, {
                                                intervalSeconds: sec,
                                              }),
                                            );
                                          }}
                                        />
                                      );
                                    }
                                    if (attrKey === "restInterval") {
                                      return (
                                        <SetCellInput
                                          key={attrKey}
                                          value={restIntDisplay}
                                          ariaLabel={`${item.exercise} set ${sIdx + 1} rest interval ${ctx.labelSuffix}`}
                                          testId={`${ctx.scopePrefix}-set-rest-interval-${entry.index}-${bIdx}-${itemIdx}-${sIdx}`}
                                          inputMode="numeric"
                                          commitOnPattern={/^(?:\d+\s*s?|\d{1,2}:\d{2})$/i}
                                          onCommit={(raw) => {
                                            const sec = parseClockSeconds(raw);
                                            if (sec === null) return;
                                            updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                              updateBlockItemSet(b, itemIdx, sIdx, {
                                                restIntervalSeconds: sec,
                                              }),
                                            );
                                          }}
                                        />
                                      );
                                    }
                                    // rir
                                    return (
                                      <SetCellInput
                                        key={attrKey}
                                        value={`${rirVal}`}
                                        ariaLabel={`${item.exercise} set ${sIdx + 1} RIR ${ctx.labelSuffix}`}
                                        testId={`${ctx.scopePrefix}-set-rir-${entry.index}-${bIdx}-${itemIdx}-${sIdx}`}
                                        inputMode="numeric"
                                        commitOnPattern={/^(?:\d+(?:\.\d+)?|auto)$/i}
                                        onCommit={(raw) => {
                                          const trimmed = raw.trim();
                                          if (trimmed === "" || /^auto$/i.test(trimmed)) {
                                            updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                              updateBlockItemSet(b, itemIdx, sIdx, {
                                                clearRir: true,
                                              }),
                                            );
                                            return;
                                          }
                                          const num = Number(trimmed);
                                          if (!Number.isFinite(num)) return;
                                          updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                            updateBlockItemSet(b, itemIdx, sIdx, { rir: num }),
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
                                          aria-label={`${item.exercise} set ${sIdx + 1} test mode ${ctx.labelSuffix}`}
                                          data-testid={`${ctx.scopePrefix}-set-test-${entry.index}-${bIdx}-${itemIdx}-${sIdx}`}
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
                                            updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                              updateBlockItemSet(b, itemIdx, sIdx, {
                                                testMode: e.target.value as SetTestMode,
                                              }),
                                            )
                                          }
                                        >
                                          {SET_TEST_MODE_OPTIONS.map((opt) => (
                                            <option
                                              key={opt.value}
                                              value={opt.value}
                                              title={opt.title}
                                            >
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
                                      aria-label={`Remove ${item.exercise} set ${sIdx + 1} ${ctx.labelSuffix}`}
                                      title={`Remove set ${sIdx + 1}`}
                                      onClick={() =>
                                        updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                          removeBlockItemSet(b, itemIdx, sIdx),
                                        )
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
                                aria-label={`Add set to ${item.exercise} ${ctx.labelSuffix}`}
                                onClick={() =>
                                  updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                    appendBlockItemSet(b, itemIdx),
                                  )
                                }
                              >
                                + Set
                              </button>
                            </div>
                          )}
                          {!hideTestAndFinalRir &&
                            item.sets.length > 0 &&
                            (() => {
                              const finalIdx = item.sets.length - 1;
                              const finalSet = item.sets[finalIdx]!;
                              const effortModeVal = item.effortMode ?? "RE";
                              const itemMax = exerciseMax(refAthlete.maxes, item.exercise) ?? null;
                              const projectedFinal = resolveAutoProjectedRir(
                                finalSet,
                                effortModeVal,
                                item.percent,
                                finalIdx,
                                itemMax,
                              );
                              const resolvedFinal = resolveFinalSetRir(
                                finalSet,
                                effortModeVal,
                                item.percent,
                                finalIdx,
                                itemMax,
                              );
                              const isManualFinal = isSetRirManual(finalSet);
                              const finalScopeKey = `${ctx.scopePrefix}-final-rir-${entry.index}-${bIdx}-${itemIdx}`;
                              const isFinalEditorOpen =
                                openFinalRirScopes[finalScopeKey] ?? isManualFinal;
                              return (
                                <div className="coach-final-rir-row">
                                  <button
                                    type="button"
                                    aria-pressed={isFinalEditorOpen}
                                    data-testid={`${ctx.scopePrefix}-final-rir-toggle-${entry.index}-${bIdx}-${itemIdx}`}
                                    className={`coach-final-rir-chip ${isManualFinal ? "overridden" : ""}`}
                                    onClick={() =>
                                      setOpenFinalRirScopes((prev) => ({
                                        ...prev,
                                        [finalScopeKey]: !isFinalEditorOpen,
                                      }))
                                    }
                                  >
                                    <span>Final RIR:</span>
                                    <strong className="tabular-nums">{resolvedFinal}</strong>
                                    <span className="coach-final-rir-tag">
                                      {isManualFinal ? "custom" : "proj"}
                                    </span>
                                  </button>
                                  {isFinalEditorOpen && (
                                    <div
                                      className="coach-final-rir-editor"
                                      data-testid={`${ctx.scopePrefix}-final-rir-editor-${entry.index}-${bIdx}-${itemIdx}`}
                                    >
                                      <FinalRirInput
                                        value={resolvedFinal}
                                        isManual={isManualFinal}
                                        ariaLabel={`${item.exercise} final RIR ${ctx.labelSuffix}`}
                                        testId={`${ctx.scopePrefix}-final-rir-input-${entry.index}-${bIdx}-${itemIdx}`}
                                        onSetManual={(num) =>
                                          updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                            updateBlockItemSet(b, itemIdx, finalIdx, { rir: num }),
                                          )
                                        }
                                        onClearToAuto={() =>
                                          updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                            updateBlockItemSet(b, itemIdx, finalIdx, {
                                              clearRir: true,
                                            }),
                                          )
                                        }
                                      />
                                      <button
                                        type="button"
                                        aria-pressed={!isManualFinal}
                                        data-testid={`${ctx.scopePrefix}-final-rir-auto-${entry.index}-${bIdx}-${itemIdx}`}
                                        className={`coach-final-rir-reset ${!isManualFinal ? "active" : ""}`}
                                        title={`Use auto-estimated RIR (${projectedFinal})`}
                                        onClick={() => {
                                          setOpenFinalRirScopes((prev) => ({
                                            ...prev,
                                            [finalScopeKey]: true,
                                          }));
                                          updateBlockInEntry(entry.index, entry.day, bIdx, (b) =>
                                            updateBlockItemSet(b, itemIdx, finalIdx, {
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
                              );
                            })()}
                        </div>
                      </div>
                    );
                  })}

                  {block.restAfterSeconds && block.restAfterSeconds > 0 && (
                    <div className="coach-prog-inblock-rest">
                      <span>Rest</span>
                      <span className="tabular-nums font-semibold">
                        {block.restAfterSeconds < 60
                          ? `${block.restAfterSeconds}s`
                          : sessionClock(block.restAfterSeconds)}
                      </span>
                    </div>
                  )}

                  <div className="coach-prog-block-add-footer">
                    {inlineAdder?.scopeKey === `${ctx.scopePrefix}-block-${entry.index}-${bIdx}` &&
                    inlineAdder.mode === "exercise" ? (
                      <InlineExercisePicker
                        exercises={effectiveExercises}
                        ariaLabel={`Add exercise to ${blockTitle} ${ctx.labelSuffix}`}
                        testId={`${ctx.scopePrefix}-block-inline-exercise-${entry.index}-${bIdx}`}
                        onSelectExercise={(name, created) =>
                          addExerciseToDay(entry.day, entry.index, bIdx, name, created)
                        }
                        onCreateExercise={handleCreateExercise}
                        onBack={() => setInlineAdder(null)}
                      />
                    ) : (
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <button
                          type="button"
                          className="coach-action-btn"
                          onClick={() =>
                            setInlineAdder({
                              mode: "exercise",
                              dayOffset: entry.day,
                              entryIndex: entry.index,
                              blockIndex: bIdx,
                              scopeKey: `${ctx.scopePrefix}-block-${entry.index}-${bIdx}`,
                            })
                          }
                        >
                          + Exercise
                        </button>
                        <button
                          type="button"
                          className="coach-action-btn"
                          aria-label={`Add rest to ${blockTitle} ${ctx.labelSuffix}`}
                          data-testid={`${ctx.scopePrefix}-add-rest-${entry.index}-${bIdx}`}
                          onClick={() =>
                            updateBlockInEntry(entry.index, entry.day, bIdx, (b) => ({
                              ...b,
                              subExercises: [...(b.subExercises ?? []), newRestSubExercise(30)],
                            }))
                          }
                        >
                          + Rest
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
              {renderAdjacentDropSlot(bIdx + 1)}
              {bIdx < displayWorkout.blocks.length - 1 &&
                !isRestBlock(block) &&
                !isRestBlock(displayWorkout.blocks[bIdx + 1]!) && (
                  <div
                    className="builder-rest-divider"
                    data-testid={`${ctx.scopePrefix}-rest-divider-${entry.index}-${bIdx}`}
                  >
                    <button
                      type="button"
                      className="builder-rest-divider-btn"
                      aria-label={`Insert rest between block ${bIdx + 1} and block ${bIdx + 2} ${ctx.labelSuffix}`}
                      onClick={() =>
                        appendBlockToDay(entry.day, newRestBlock(60, "Rest"), entry.index, bIdx)
                      }
                    >
                      <Plus size={10} />
                      Rest
                    </button>
                  </div>
                )}
            </div>
          );
        })}

        <div className="coach-prog-workout-add-footer">
          {inlineAdder?.scopeKey === `${ctx.scopePrefix}-session-${entry.index}` &&
          inlineAdder.mode === "block" ? (
            <InlineBlockPicker
              savedBlocks={effectiveSavedBlocks}
              ariaLabel={`Add block to workout ${ctx.labelSuffix}`}
              testId={`${ctx.scopePrefix}-workout-inline-block-${entry.index}`}
              onCreateNew={(title) => createCustomBlockForDay(entry.day, title, entry.index)}
              onSelectSaved={(saved) => appendBlockToDay(entry.day, saved.block, entry.index)}
              onBack={() => setInlineAdder(null)}
            />
          ) : inlineAdder?.scopeKey === `${ctx.scopePrefix}-session-${entry.index}` &&
            inlineAdder.mode === "exercise" ? (
            <InlineExercisePicker
              exercises={effectiveExercises}
              ariaLabel={`Add exercise to workout ${ctx.labelSuffix}`}
              testId={`${ctx.scopePrefix}-workout-inline-exercise-${entry.index}`}
              onSelectExercise={(name, created) =>
                addExerciseToDay(entry.day, entry.index, "last", name, created)
              }
              onCreateExercise={handleCreateExercise}
              onBack={() => setInlineAdder(null)}
            />
          ) : (
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                className="coach-action-btn"
                onClick={() =>
                  setInlineAdder({
                    mode: "block",
                    dayOffset: entry.day,
                    entryIndex: entry.index,
                    scopeKey: `${ctx.scopePrefix}-session-${entry.index}`,
                  })
                }
              >
                + Block
              </button>
              <button
                type="button"
                className="coach-action-btn"
                onClick={() =>
                  setInlineAdder({
                    mode: "exercise",
                    dayOffset: entry.day,
                    entryIndex: entry.index,
                    blockIndex: "last",
                    scopeKey: `${ctx.scopePrefix}-session-${entry.index}`,
                  })
                }
              >
                + Exercise
              </button>
              <button
                type="button"
                className="coach-action-btn"
                data-testid={`${ctx.scopePrefix}-add-block-rest-${entry.index}`}
                aria-label={`Add block rest ${ctx.labelSuffix}`}
                onClick={() =>
                  appendBlockToDay(entry.day, newRestBlock(60, "Rest"), entry.index)
                }
              >
                + Block Rest
              </button>
            </div>
          )}
        </div>
      </>
    );
  };

  return (
    <div className="program-builder-shell coach-builder-canvas">
      {/* Minimal Top Builder Header & Mode Toggle */}
      <header className="coach-shell-topbar" data-testid="coach-shell-topbar">
        <div
          className="coach-shell-segmented"
          role="tablist"
          aria-label="Program builder view mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "week"}
            className={`coach-shell-tab ${activeTab === "week" ? "active" : ""}`}
            onClick={() => setTab("week")}
          >
            WEEK VIEW
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === "progression"}
            className={`coach-shell-tab ${activeTab === "progression" ? "active" : ""}`}
            onClick={() => setTab("progression")}
          >
            LOAD PROGRESSION VIEW
          </button>
        </div>
      </header>

      {activeTab === "week" && (
        <section className="week-view-panel" aria-label="Program week view">
          <div className="week-view-bar">
            <div className="coach-compact-selector-row" role="group" aria-label="Week selector">
              <span className="coach-selector-label">Week:</span>
              {Array.from({ length: program.weeks }, (_, i) => (
                <button
                  key={i}
                  type="button"
                  title={`Week ${i + 1}`}
                  aria-pressed={selectedWeek === i}
                  className={`coach-selector-btn compact ${selectedWeek === i ? "active" : ""}`}
                  onClick={() => setSelectedWeek(i)}
                >
                  {i + 1}
                </button>
              ))}
            </div>
            <button
              type="button"
              aria-pressed={activeCopyToAllWeeks}
              className={`coach-sync-toggle ${activeCopyToAllWeeks ? "active" : ""}`}
              onClick={handleToggleCopyToAllWeeks}
            >
              <Copy size={13} />
              <span>Copy workout to all weeks</span>
            </button>
          </div>

          {/* Mobile Single-Day Switcher (shown at <=768px) */}
          <div className="week-mobile-nav" data-testid="week-mobile-nav">
            <button
              type="button"
              className="coach-nav-arrow-btn"
              aria-label="Previous day"
              disabled={activeMobileDay === 0}
              onClick={() => setActiveMobileDay((d) => Math.max(0, d - 1))}
            >
              <ChevronLeft size={16} />
            </button>
            <div className="week-mobile-day-pill">
              <strong>{DAY_LABELS[activeMobileDay]}</strong>
              <small>Swipe left or right to switch days ({activeMobileDay + 1}/7)</small>
            </div>
            <button
              type="button"
              className="coach-nav-arrow-btn"
              aria-label="Next day"
              disabled={activeMobileDay === 6}
              onClick={() => setActiveMobileDay((d) => Math.min(6, d + 1))}
            >
              <ChevronRight size={16} />
            </button>
          </div>

          <div
            className="week-grid-scroll"
            onTouchStart={(e) => {
              const t = e.changedTouches[0];
              if (t) touchStartRef.current = { x: t.clientX, y: t.clientY };
            }}
            onTouchEnd={(e) => {
              const start = touchStartRef.current;
              touchStartRef.current = null;
              const t = e.changedTouches[0];
              if (!start || !t) return;
              const dx = t.clientX - start.x;
              const dy = t.clientY - start.y;
              if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
                if (dx < 0) setActiveMobileDay((d) => Math.min(6, d + 1));
                else setActiveMobileDay((d) => Math.max(0, d - 1));
              }
            }}
          >
            <div
              className="week-day-grid"
              data-testid="week-day-grid"
              style={{ gridTemplateColumns: weekGridTemplate }}
            >
              {weekDayColumns.map((col) => {
                const dayOffset = selectedWeek * 7 + col.daySlot;
                const colDropKey = `week-day-${dayOffset}`;
                const isMobileActive = activeMobileDay === col.daySlot;
                const primaryEntry = col.entries[0];
                const hasCustomName =
                  primaryEntry && !isGenericDayWorkoutName(primaryEntry.workout.name);

                return (
                  <div
                    key={col.daySlot}
                    data-day-slot={col.daySlot}
                    data-has-workout={col.hasWorkout ? "true" : "false"}
                    data-mobile-active-day={isMobileActive ? "true" : "false"}
                    className={`week-day-col ${col.hasWorkout ? "has-workout" : "empty-day"} ${isMobileActive ? "mobile-active-day" : ""} ${dropTargetKey === colDropKey ? "drop-target" : ""}`}
                    onClick={() => setActiveMobileDay(col.daySlot)}
                    onDragOver={(e) => {
                      if (!dragPayload) return;
                      e.preventDefault();
                      setDropTargetKey(colDropKey);
                    }}
                    onDragLeave={() =>
                      setDropTargetKey((prev) => (prev === colDropKey ? null : prev))
                    }
                    onDrop={(e) => {
                      if (!dragPayload) return;
                      handleDropOnTarget(dayOffset, col.entries[0]?.index ?? null, e);
                    }}
                  >
                    <div className="week-day-col-head week-day-col-head-wrap">
                      <div className="coach-prog-col-head-row">
                        <div className="coach-col-head-meta">
                          <strong>{DAY_LABELS[col.daySlot]}</strong>
                          <small className="coach-col-mech tabular-nums">
                            Mech {col.stress.mech.toFixed(1)}
                          </small>
                        </div>
                        <span
                          className={`coach-col-duration tabular-nums ${col.hasWorkout ? "active" : ""}`}
                          data-testid={`week-day-duration-${col.daySlot}`}
                          aria-label={`${DAY_LABELS[col.daySlot]} total duration ${sessionClock(col.durationSeconds)}`}
                        >
                          <Clock size={10} />
                          {sessionClock(col.durationSeconds)}
                        </span>
                      </div>
                      {hasCustomName && (
                        <small className="week-day-subname">{primaryEntry.workout.name}</small>
                      )}
                    </div>

                    {col.hasWorkout ? (
                      <div className="week-day-cards coach-prog-blocks-stack">
                        {col.entries.map((entry) => {
                          const cardDropKey = `week-card-${entry.index}`;
                          return (
                            <div
                              key={`${entry.day}-${entry.index}`}
                              data-testid={`week-workout-card-${entry.index}`}
                              className={`coach-prog-session ${dropTargetKey === cardDropKey ? "drop-target" : ""}`}
                              onDragOver={(e) => {
                                if (!dragPayload) return;
                                e.preventDefault();
                                e.stopPropagation();
                                setDropTargetKey(cardDropKey);
                              }}
                              onDragLeave={() =>
                                setDropTargetKey((prev) => (prev === cardDropKey ? null : prev))
                              }
                              onDrop={(e) => {
                                if (!dragPayload) return;
                                handleDropOnTarget(entry.day, entry.index, e);
                              }}
                            >
                              {renderSessionBlocks(entry, {
                                scopePrefix: "week",
                                dragBlockPrefix: "drag-program-block",
                                dragExPrefix: "drag-week-exercise",
                                labelSuffix: `day ${col.daySlot + 1}`,
                              })}
                            </div>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="week-day-empty-actions">
                        {inlineAdder?.scopeKey === `week-empty-${dayOffset}` &&
                        inlineAdder.mode === "block" ? (
                          <InlineBlockPicker
                            savedBlocks={effectiveSavedBlocks}
                            ariaLabel={`Add block to ${DAY_LABELS[col.daySlot]}`}
                            testId={`week-empty-inline-block-${col.daySlot}`}
                            onCreateNew={(title) => createCustomBlockForDay(dayOffset, title, null)}
                            onSelectSaved={(saved) =>
                              appendBlockToDay(dayOffset, saved.block, null)
                            }
                            onBack={() => setInlineAdder(null)}
                          />
                        ) : inlineAdder?.scopeKey === `week-empty-${dayOffset}` &&
                          inlineAdder.mode === "exercise" ? (
                          <InlineExercisePicker
                            exercises={effectiveExercises}
                            ariaLabel={`Add exercise to ${DAY_LABELS[col.daySlot]}`}
                            testId={`week-empty-inline-exercise-${col.daySlot}`}
                            onSelectExercise={(name, created) =>
                              addExerciseToDay(dayOffset, null, "last", name, created)
                            }
                            onCreateExercise={handleCreateExercise}
                            onBack={() => setInlineAdder(null)}
                          />
                        ) : (
                          <>
                            <button
                              type="button"
                              className="coach-action-btn justify-center"
                              onClick={() =>
                                setInlineAdder({
                                  mode: "block",
                                  dayOffset,
                                  entryIndex: null,
                                  scopeKey: `week-empty-${dayOffset}`,
                                })
                              }
                            >
                              + Block
                            </button>
                            <button
                              type="button"
                              className="coach-action-btn justify-center"
                              onClick={() =>
                                setInlineAdder({
                                  mode: "exercise",
                                  dayOffset,
                                  entryIndex: null,
                                  blockIndex: "last",
                                  scopeKey: `week-empty-${dayOffset}`,
                                })
                              }
                            >
                              + Exercise
                            </button>
                          </>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            {(() => {
              const mechScale = Math.max(100, ...weekDayColumns.map((c) => c.stress.mech));
              const neuroScale = Math.max(20, ...weekDayColumns.map((c) => c.stress.neuro));
              const metScale = Math.max(180, ...weekDayColumns.map((c) => c.stress.met));
              return (
                <div
                  className="coach-stress-bars-grid week-stress-bars-grid"
                  data-testid="week-stress-bars"
                  style={{ gridTemplateColumns: weekGridTemplate }}
                >
                  {weekDayColumns.map((col) => (
                    <ColumnStressBarGraph
                      key={col.daySlot}
                      label={DAY_LABELS[col.daySlot] ?? `Day ${col.daySlot + 1}`}
                      mech={col.stress.mech}
                      neuro={col.stress.neuro}
                      met={col.stress.met}
                      mechScale={mechScale}
                      neuroScale={neuroScale}
                      metScale={metScale}
                      className={
                        activeMobileDay === col.daySlot
                          ? "mobile-active-day"
                          : "week-stress-col-hidden"
                      }
                      testId={`week-stress-bar-${col.daySlot}`}
                    />
                  ))}
                </div>
              );
            })()}
          </div>
        </section>
      )}

      {activeTab === "progression" && (
        <section className="mesocycle-panel coach-prog-panel" aria-label="Program progression view">
          <div className="week-view-bar progression-single-bar" data-testid="progression-toolbar">
            <div className="progression-single-bar-left">
              <div className="coach-compact-selector-row" role="group" aria-label="Day selector">
                <span className="coach-selector-label">Day:</span>
                {DAY_LABELS.map((label, slot) => (
                  <button
                    key={label}
                    type="button"
                    title={label}
                    aria-pressed={selectedProgDayFilter === slot}
                    className={`coach-selector-btn compact ${selectedProgDayFilter === slot ? "active" : ""}`}
                    onClick={() => setSelectedProgDayFilter(slot)}
                  >
                    {slot + 1}
                  </button>
                ))}
              </div>
              {program.weeks > program.blockLength && (
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    className="coach-action-btn"
                    onClick={() => stepProgressionBlock("prev")}
                    aria-label="Previous weeks"
                  >
                    <ChevronLeft size={14} />
                    Prev {progression.window.blockLength}w
                  </button>
                  <button
                    type="button"
                    className="coach-action-btn"
                    onClick={() => stepProgressionBlock("next")}
                    aria-label="Next weeks"
                  >
                    Next {progression.window.blockLength}w
                    <ChevronRight size={14} />
                  </button>
                </div>
              )}
            </div>

            <div className="progression-single-bar-right">
              <button
                type="button"
                aria-pressed={activeCopyToAllWeeks}
                className={`coach-sync-toggle ${activeCopyToAllWeeks ? "active" : ""}`}
                onClick={handleToggleCopyToAllWeeks}
              >
                <Copy size={13} />
                <span>Copy workout to all weeks</span>
              </button>
              <div className="progression-toolbar-chips">
                <button
                  type="button"
                  className="coach-action-btn"
                  onClick={() => progressWeek(activeProgWeek, { percentDelta: 2.5 })}
                >
                  +2.5% load
                </button>
                <button
                  type="button"
                  className="coach-action-btn"
                  onClick={() => progressWeek(activeProgWeek, { percentDelta: 5 })}
                >
                  +5% load
                </button>
                <button
                  type="button"
                  className="coach-action-btn"
                  onClick={() => progressWeek(activeProgWeek, { repsDelta: 1 })}
                >
                  +1 rep
                </button>
                <button
                  type="button"
                  className="coach-action-btn"
                  onClick={() => progressWeek(activeProgWeek, { repsDelta: -1 })}
                >
                  -1 rep
                </button>
                <button
                  type="button"
                  className="coach-action-btn"
                  onClick={() => progressWeek(activeProgWeek, { workSecondsDelta: 5 })}
                >
                  +5s hold
                </button>
                <button
                  type="button"
                  className="coach-action-btn"
                  onClick={() => progressWeek(activeProgWeek, { setsDelta: 1 })}
                >
                  +1 set
                </button>
                <button
                  type="button"
                  className="coach-action-btn"
                  onClick={() => progressWeek(activeProgWeek, { roundIntervalDelta: -15 })}
                >
                  -15s rest
                </button>
                <button
                  type="button"
                  aria-pressed={selectedProgDayFilter === "all"}
                  className={`coach-action-btn ${selectedProgDayFilter === "all" ? "active" : ""}`}
                  onClick={() => setSelectedProgDayFilter((prev) => (prev === "all" ? 0 : "all"))}
                >
                  All Days
                </button>
              </div>
            </div>
          </div>

          {program.weeks > program.blockLength &&
            (boundaryMessage || !progression.window.hasPrevious || !progression.window.hasNext) && (
              <div className="mesocycle-boundary" role="status">
                <span>
                  {boundaryMessage ??
                    (!progression.window.hasPrevious
                      ? MESOCYCLE_BOUNDARY_PREV
                      : MESOCYCLE_BOUNDARY_NEXT)}
                </span>
                {!boundaryMessage &&
                  !progression.window.hasPrevious &&
                  !progression.window.hasNext && (
                    <span className="text-muted-foreground">{MESOCYCLE_BOUNDARY_NEXT}</span>
                  )}
              </div>
            )}

          {/* Mobile Week-to-Week Switcher (shown at <=768px) */}
          {selectedProgDayFilter !== "all" && (
            <div className="prog-mobile-nav" data-testid="prog-mobile-nav">
              <button
                type="button"
                className="coach-nav-arrow-btn"
                aria-label="Previous week"
                disabled={activeProgWeek === 0}
                onClick={() => setActiveProgWeek((w) => Math.max(0, w - 1))}
              >
                <ChevronLeft size={16} />
              </button>
              <div className="week-mobile-day-pill">
                <strong>Week {activeProgWeek + 1}</strong>
                <small>
                  Swipe left or right to switch weeks ({activeProgWeek + 1}/{program.weeks})
                </small>
              </div>
              <button
                type="button"
                className="coach-nav-arrow-btn"
                aria-label="Next week"
                disabled={activeProgWeek >= program.weeks - 1}
                onClick={() => setActiveProgWeek((w) => Math.min(program.weeks - 1, w + 1))}
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}

          {/* Day-Focused Uniform 3-6 Column Progression Grid */}
          {selectedProgDayFilter !== "all" && activeDayRow ? (
            <div
              className="coach-prog-scroll"
              onTouchStart={(e) => {
                const t = e.changedTouches[0];
                if (t) progTouchStartRef.current = { x: t.clientX, y: t.clientY };
              }}
              onTouchEnd={(e) => {
                const start = progTouchStartRef.current;
                progTouchStartRef.current = null;
                const t = e.changedTouches[0];
                if (!start || !t) return;
                const dx = t.clientX - start.x;
                const dy = t.clientY - start.y;
                if (Math.abs(dx) >= 40 && Math.abs(dx) > Math.abs(dy)) {
                  if (dx < 0) setActiveProgWeek((w) => Math.min(program.weeks - 1, w + 1));
                  else setActiveProgWeek((w) => Math.max(0, w - 1));
                }
              }}
            >
              <div
                className="coach-prog-columns"
                data-testid="progression-grid"
                data-block-length={progression.window.blockLength}
                style={{
                  gridTemplateColumns: progressionGridTemplate,
                }}
              >
                {activeDayRow.cells.map((cell) => {
                  const dayOffset = cell.weekIndex * 7 + activeDayRow.daySlot;
                  const cellDropKey = `prog-cell-${dayOffset}`;
                  const primaryEntry = cell.workouts[0];
                  const cellStress =
                    cell.workouts.length > 0
                      ? cell.workouts.reduce(
                          (acc, entry) => {
                            const load = calculateWorkload(
                              entry.workout,
                              refAthlete,
                              "planned",
                              effectiveExercises,
                            );
                            return {
                              S_mech: acc.S_mech + load.S_mech,
                              S_neuro: acc.S_neuro + load.S_neuro,
                              S_met: acc.S_met + load.S_met,
                            };
                          },
                          { S_mech: 0, S_neuro: 0, S_met: 0 },
                        )
                      : null;
                  const totalWorkoutSeconds = cell.workouts.reduce(
                    (sum, entry) => sum + estimateWorkoutSeconds(entry.workout),
                    0,
                  );
                  const isMobileActiveWeek = activeProgWeek === cell.weekIndex;
                  const hasCustomName =
                    primaryEntry && !isGenericDayWorkoutName(primaryEntry.workout.name);

                  return (
                    <article
                      key={cell.weekIndex}
                      data-testid={cellDropKey}
                      data-week-index={cell.weekIndex}
                      data-mobile-active-week={isMobileActiveWeek ? "true" : "false"}
                      className={`coach-prog-week-col ${!cell.created ? "uncreated" : ""} ${isMobileActiveWeek ? "mobile-active-week" : ""} ${dropTargetKey === cellDropKey ? "drop-target" : ""}`}
                      onClick={() => setActiveProgWeek(cell.weekIndex)}
                      onDragOver={(e) => {
                        if (!cell.created || !dragPayload) return;
                        e.preventDefault();
                        setDropTargetKey(cellDropKey);
                      }}
                      onDragLeave={() =>
                        setDropTargetKey((prev) => (prev === cellDropKey ? null : prev))
                      }
                      onDrop={(e) => {
                        if (!cell.created || !dragPayload) return;
                        handleDropOnTarget(dayOffset, primaryEntry?.index ?? null, e);
                      }}
                    >
                      <div className="coach-prog-col-head">
                        <div className="coach-prog-col-head-row">
                          <div className="coach-col-head-meta">
                            <h3>Week {cell.weekIndex + 1}</h3>
                            <span className="coach-col-mech tabular-nums">
                              {!cell.created
                                ? "Not created yet"
                                : `Mech ${(cellStress?.S_mech ?? 0).toFixed(1)}`}
                            </span>
                          </div>
                          {cell.created && (
                            <span
                              className={`coach-col-duration tabular-nums ${cell.workouts.length > 0 ? "active" : ""}`}
                              data-testid={`prog-cell-duration-${dayOffset}`}
                              aria-label={`Week ${cell.weekIndex + 1} total duration ${sessionClock(totalWorkoutSeconds)}`}
                            >
                              <Clock size={10} />
                              {sessionClock(totalWorkoutSeconds)}
                            </span>
                          )}
                        </div>
                        {cell.created && hasCustomName && (
                          <small>{primaryEntry.workout.name}</small>
                        )}
                      </div>

                      {!cell.created ? (
                        <div className="coach-prog-empty">Not created yet</div>
                      ) : cell.workouts.length === 0 ? (
                        <div className="coach-prog-empty">
                          {inlineAdder?.scopeKey === `prog-empty-${dayOffset}` &&
                          inlineAdder.mode === "block" ? (
                            <InlineBlockPicker
                              savedBlocks={effectiveSavedBlocks}
                              ariaLabel={`Add block to Week ${cell.weekIndex + 1}`}
                              testId={`prog-empty-inline-block-${dayOffset}`}
                              onCreateNew={(title) =>
                                createCustomBlockForDay(dayOffset, title, null)
                              }
                              onSelectSaved={(saved) =>
                                appendBlockToDay(dayOffset, saved.block, null)
                              }
                              onBack={() => setInlineAdder(null)}
                            />
                          ) : inlineAdder?.scopeKey === `prog-empty-${dayOffset}` &&
                            inlineAdder.mode === "exercise" ? (
                            <InlineExercisePicker
                              exercises={effectiveExercises}
                              ariaLabel={`Add exercise to Week ${cell.weekIndex + 1}`}
                              testId={`prog-empty-inline-exercise-${dayOffset}`}
                              onSelectExercise={(name, created) =>
                                addExerciseToDay(dayOffset, null, "last", name, created)
                              }
                              onCreateExercise={handleCreateExercise}
                              onBack={() => setInlineAdder(null)}
                            />
                          ) : (
                            <div className="flex items-center gap-1.5 flex-wrap justify-center">
                              <button
                                type="button"
                                className="coach-action-btn"
                                onClick={() =>
                                  setInlineAdder({
                                    mode: "block",
                                    dayOffset,
                                    entryIndex: null,
                                    scopeKey: `prog-empty-${dayOffset}`,
                                  })
                                }
                              >
                                + Block
                              </button>
                              <button
                                type="button"
                                className="coach-action-btn"
                                onClick={() =>
                                  setInlineAdder({
                                    mode: "exercise",
                                    dayOffset,
                                    entryIndex: null,
                                    blockIndex: "last",
                                    scopeKey: `prog-empty-${dayOffset}`,
                                  })
                                }
                              >
                                + Exercise
                              </button>
                            </div>
                          )}
                        </div>
                      ) : (
                        <div className="coach-prog-blocks-stack">
                          {cell.workouts.map((entry) => (
                            <div key={`${entry.day}-${entry.index}`} className="coach-prog-session">
                              {renderSessionBlocks(entry, {
                                scopePrefix: "prog",
                                dragBlockPrefix: "drag-prog-block",
                                dragExPrefix: "drag-prog-exercise",
                                labelSuffix: `week ${cell.weekIndex + 1}`,
                              })}
                            </div>
                          ))}
                        </div>
                      )}
                    </article>
                  );
                })}
              </div>

              {(() => {
                const cellStresses = activeDayRow.cells.map((cell) => {
                  const stress = cell.workouts.reduce(
                    (acc, entry) => {
                      const load = calculateWorkload(
                        entry.workout,
                        refAthlete,
                        "planned",
                        effectiveExercises,
                      );
                      return {
                        mech: acc.mech + load.S_mech,
                        neuro: acc.neuro + load.S_neuro,
                        met: acc.met + load.S_met,
                      };
                    },
                    { mech: 0, neuro: 0, met: 0 },
                  );
                  return { weekIndex: cell.weekIndex, created: cell.created, stress };
                });
                const mechScale = Math.max(100, ...cellStresses.map((c) => c.stress.mech));
                const neuroScale = Math.max(20, ...cellStresses.map((c) => c.stress.neuro));
                const metScale = Math.max(180, ...cellStresses.map((c) => c.stress.met));
                return (
                  <div
                    className="coach-stress-bars-grid prog-stress-bars-grid"
                    data-testid="progression-stress-bars"
                    style={{ gridTemplateColumns: progressionGridTemplate }}
                  >
                    {cellStresses.map((item) => (
                      <ColumnStressBarGraph
                        key={item.weekIndex}
                        label={`Week ${item.weekIndex + 1}`}
                        mech={item.stress.mech}
                        neuro={item.stress.neuro}
                        met={item.stress.met}
                        mechScale={mechScale}
                        neuroScale={neuroScale}
                        metScale={metScale}
                        className={
                          activeProgWeek === item.weekIndex
                            ? "mobile-active-week"
                            : "prog-stress-col-hidden"
                        }
                        testId={`prog-stress-bar-${item.weekIndex}`}
                      />
                    ))}
                  </div>
                );
              })()}
            </div>
          ) : (
            /* All Days Matrix View (7-day cross-day drag/drop matrix) */
            <div className="mesocycle-scroll">
              <div
                className="mesocycle-grid"
                data-testid="progression-grid"
                data-block-length={progression.window.blockLength}
                style={{
                  gridTemplateColumns: `88px repeat(${progression.window.blockLength}, minmax(185px, 1fr))`,
                }}
              >
                <div className="mesocycle-cell mesocycle-head">Day</div>
                {progression.window.weekIndices.map((w) => {
                  const weekEntries = program.days.filter((d) => Math.floor(d.day / 7) === w);
                  const weekSets = weekEntries.reduce(
                    (sum, e) =>
                      sum + e.workout.blocks.reduce((bSum, b) => bSum + blockAllSets(b).length, 0),
                    0,
                  );
                  const weekStress = weekEntries.reduce(
                    (acc, e) => {
                      const load = calculateWorkload(
                        e.workout,
                        refAthlete,
                        "planned",
                        effectiveExercises,
                      );
                      return {
                        mech: acc.mech + load.S_mech,
                        neuro: acc.neuro + load.S_neuro,
                        met: acc.met + load.S_met,
                      };
                    },
                    { mech: 0, neuro: 0, met: 0 },
                  );
                  return (
                    <div className="mesocycle-cell mesocycle-head" key={w}>
                      <div className="flex items-center justify-between gap-1">
                        <span>Week {w + 1}</span>
                        {w < program.weeks && (
                          <span className="text-[10px] font-normal tabular-nums">
                            {weekSets} sets
                          </span>
                        )}
                      </div>
                      {w >= program.weeks ? (
                        <small>Not created</small>
                      ) : (
                        <small className="tabular-nums">
                          Mech {weekStress.mech.toFixed(1)} · Neuro {weekStress.neuro.toFixed(1)} ·
                          Met {weekStress.met.toFixed(1)}
                        </small>
                      )}
                    </div>
                  );
                })}

                {progression.rows.map((row) => (
                  <div className="contents" key={row.daySlot}>
                    <div className="mesocycle-cell mesocycle-slot">{DAY_LABELS[row.daySlot]}</div>
                    {row.cells.map((cell) => {
                      const dayOffset = cell.weekIndex * 7 + row.daySlot;
                      const cellDropKey = `prog-cell-${dayOffset}`;
                      return (
                        <div
                          data-testid={cellDropKey}
                          className={`mesocycle-cell ${cell.created ? "" : "mesocycle-uncreated"} ${dropTargetKey === cellDropKey ? "drop-target" : ""}`}
                          key={`${row.daySlot}-${cell.weekIndex}`}
                          onDragOver={(e) => {
                            if (!cell.created || !dragPayload) return;
                            e.preventDefault();
                            setDropTargetKey(cellDropKey);
                          }}
                          onDragLeave={() =>
                            setDropTargetKey((prev) => (prev === cellDropKey ? null : prev))
                          }
                          onDrop={(e) => {
                            if (!cell.created || !dragPayload) return;
                            handleDropOnTarget(dayOffset, cell.workouts[0]?.index ?? null, e);
                          }}
                        >
                          {!cell.created ? (
                            <span className="text-[10px] text-muted-foreground">
                              Not created yet
                            </span>
                          ) : cell.workouts.length ? (
                            cell.workouts.map((entry) => {
                              const blockSummaries = summarizeWorkoutBlocks(entry.workout);
                              const load = calculateWorkload(
                                entry.workout,
                                refAthlete,
                                "planned",
                                effectiveExercises,
                              );
                              return (
                                <div className="mesocycle-card" key={`${entry.day}-${entry.index}`}>
                                  <div className="flex items-start justify-between gap-1">
                                    <div className="flex items-start gap-1 min-w-0 flex-1">
                                      <button
                                        type="button"
                                        draggable
                                        aria-label={`Drag workout ${entry.workout.name} week ${cell.weekIndex + 1}`}
                                        data-testid={`drag-prog-workout-${entry.index}`}
                                        className="builder-drag-handle h-5 w-4 shrink-0"
                                        onDragStart={(e) =>
                                          handleStartDrag(
                                            { kind: "program-workout", sourceIndex: entry.index },
                                            e,
                                          )
                                        }
                                        onDragEnd={() => {
                                          setDragPayload(null);
                                          setDropTargetKey(null);
                                        }}
                                      >
                                        <GripVertical size={11} />
                                      </button>
                                      <button
                                        type="button"
                                        className="text-left min-w-0 flex-1"
                                        onClick={() =>
                                          onEditWorkout({
                                            value: entry.workout,
                                            index: entry.index,
                                            dayOffset: entry.day,
                                          })
                                        }
                                      >
                                        <strong>Week {cell.weekIndex + 1}</strong>
                                      </button>
                                    </div>
                                    <div className="flex items-center gap-0.5">
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="h-6 w-6"
                                        title={`Edit ${entry.workout.name}`}
                                        onClick={() =>
                                          onEditWorkout({
                                            value: entry.workout,
                                            index: entry.index,
                                            dayOffset: entry.day,
                                          })
                                        }
                                      >
                                        <Pencil size={11} />
                                      </Button>
                                      <Button
                                        type="button"
                                        variant="ghost"
                                        size="icon"
                                        className="h-6 w-6"
                                        title={`Remove ${entry.workout.name}`}
                                        onClick={() => removeDayEntry(entry.index)}
                                      >
                                        <Trash2 size={11} />
                                      </Button>
                                    </div>
                                  </div>
                                  <ul className="mesocycle-exercises">
                                    {blockSummaries.map(({ block, blockIndex: bIdx, summary }) => (
                                      <li key={block.id || bIdx} className="flex items-start gap-1">
                                        <button
                                          type="button"
                                          draggable
                                          aria-label={`Drag block ${block.title || block.exercise} week ${cell.weekIndex + 1}`}
                                          data-testid={`drag-prog-block-${entry.index}-${bIdx}`}
                                          className="builder-drag-handle h-4 w-3.5 shrink-0"
                                          onDragStart={(e) => {
                                            e.stopPropagation();
                                            handleStartDrag(
                                              {
                                                kind: "program-block",
                                                sourceEntryIndex: entry.index,
                                                blockIndex: bIdx,
                                              },
                                              e,
                                            );
                                          }}
                                          onDragEnd={() => {
                                            setDragPayload(null);
                                            setDropTargetKey(null);
                                          }}
                                        >
                                          <GripVertical size={10} />
                                        </button>
                                        <span>{summary}</span>
                                      </li>
                                    ))}
                                  </ul>
                                  <div className="progression-cell-footer tabular-nums">
                                    <span>
                                      S_mech {load.S_mech.toFixed(1)} · S_met{" "}
                                      {load.S_met.toFixed(1)}
                                    </span>
                                    <button
                                      type="button"
                                      className="progression-deload-link"
                                      onClick={() =>
                                        progressSingleEntry(entry.index, { deload: true })
                                      }
                                    >
                                      Taper -10%
                                    </button>
                                  </div>
                                </div>
                              );
                            })
                          ) : (
                            <div className="flex flex-col gap-1 items-start">
                              {inlineAdder?.scopeKey === `matrix-empty-${dayOffset}` &&
                              inlineAdder.mode === "block" ? (
                                <InlineBlockPicker
                                  savedBlocks={savedBlocks}
                                  ariaLabel={`Add block to Week ${cell.weekIndex + 1} Day ${row.daySlot + 1}`}
                                  onCreateNew={(title) =>
                                    createCustomBlockForDay(dayOffset, title, null)
                                  }
                                  onSelectSaved={(saved) =>
                                    appendBlockToDay(dayOffset, saved.block, null)
                                  }
                                  onBack={() => setInlineAdder(null)}
                                />
                              ) : inlineAdder?.scopeKey === `matrix-empty-${dayOffset}` &&
                                inlineAdder.mode === "exercise" ? (
                                <InlineExercisePicker
                                  exercises={effectiveExercises}
                                  ariaLabel={`Add exercise to Week ${cell.weekIndex + 1} Day ${row.daySlot + 1}`}
                                  onSelectExercise={(name, created) =>
                                    addExerciseToDay(dayOffset, null, "last", name, created)
                                  }
                                  onCreateExercise={handleCreateExercise}
                                  onBack={() => setInlineAdder(null)}
                                />
                              ) : (
                                <div className="flex gap-1 flex-wrap">
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 px-2 text-[10px]"
                                    onClick={() =>
                                      setInlineAdder({
                                        mode: "block",
                                        dayOffset,
                                        entryIndex: null,
                                        scopeKey: `matrix-empty-${dayOffset}`,
                                      })
                                    }
                                  >
                                    + Block
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="sm"
                                    className="h-6 px-2 text-[10px]"
                                    onClick={() =>
                                      setInlineAdder({
                                        mode: "exercise",
                                        dayOffset,
                                        entryIndex: null,
                                        blockIndex: "last",
                                        scopeKey: `matrix-empty-${dayOffset}`,
                                      })
                                    }
                                  >
                                    + Exercise
                                  </Button>
                                </div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                ))}

                {(() => {
                  const matrixWeekTotals = progression.window.weekIndices.map((w) => {
                    const weekEntries = program.days.filter((d) => Math.floor(d.day / 7) === w);
                    const stress = weekEntries.reduce(
                      (acc, e) => {
                        const load = calculateWorkload(
                          e.workout,
                          refAthlete,
                          "planned",
                          effectiveExercises,
                        );
                        return {
                          mech: acc.mech + load.S_mech,
                          neuro: acc.neuro + load.S_neuro,
                          met: acc.met + load.S_met,
                        };
                      },
                      { mech: 0, neuro: 0, met: 0 },
                    );
                    return { weekIndex: w, stress };
                  });
                  const mechScale = Math.max(100, ...matrixWeekTotals.map((t) => t.stress.mech));
                  const neuroScale = Math.max(20, ...matrixWeekTotals.map((t) => t.stress.neuro));
                  const metScale = Math.max(180, ...matrixWeekTotals.map((t) => t.stress.met));
                  return (
                    <div className="contents" data-testid="matrix-stress-bars">
                      <div className="mesocycle-cell mesocycle-slot">Stress</div>
                      {matrixWeekTotals.map((item) => (
                        <div className="mesocycle-cell" key={`stress-${item.weekIndex}`}>
                          <ColumnStressBarGraph
                            label={`Week ${item.weekIndex + 1}`}
                            mech={item.stress.mech}
                            neuro={item.stress.neuro}
                            met={item.stress.met}
                            mechScale={mechScale}
                            neuroScale={neuroScale}
                            metScale={metScale}
                            testId={`prog-stress-bar-${item.weekIndex}`}
                          />
                        </div>
                      ))}
                    </div>
                  );
                })()}
              </div>
            </div>
          )}
        </section>
      )}
      {editingExercise && (
        <ExerciseEditorModal
          value={editingExercise}
          coachOverride={coachExerciseDefaults[editingExercise.id] ?? null}
          onClose={() => setEditingExercise(null)}
          onSaveCoachDefaults={async (exerciseId, tokens) => {
            const res = await onSaveCoachDefaults?.(exerciseId, tokens);
            if (res && !res.ok) return res;
            setEditingExercise(null);
            return { ok: true, error: null };
          }}
          onResetCoachDefaults={onResetCoachDefaults}
        />
      )}
      {localUndoNotice && (
        <div
          role="status"
          data-testid="program-builder-undo-toast"
          className="fixed bottom-6 right-6 left-6 sm:left-auto sm:max-w-sm z-[60] border border-border bg-card rounded-md p-3 shadow-lg text-xs flex items-center gap-3"
        >
          <span className="flex-1 min-w-0">{localUndoNotice.text}</span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-7 px-2.5 text-xs"
            onClick={localUndoNotice.onUndo}
          >
            Undo
          </Button>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-7 w-7"
            aria-label="Dismiss undo notice"
            onClick={() => setLocalUndoNotice(null)}
          >
            <X size={13} />
          </Button>
        </div>
      )}
    </div>
  );
}
