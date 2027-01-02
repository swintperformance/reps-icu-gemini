import { Fragment, useEffect, useRef, useState } from "react";
import { Check, Lock, Pencil, Timer, Video } from "lucide-react";
import { Button } from "@/components/ui/button";
import { shortClock } from "@/components/session-timer";
import { resolveAutoScrollTarget, resolveBlockTimer, type SessionStep } from "@/lib/session-timer";
import { ExerciseVideoModal } from "@/components/exercise-video-modal";
import {
  ONE_RM_APPROVAL_THRESHOLD_PCT,
  SET_TEST_MODE_OPTIONS,
  blockBannerTitle,
  blockItems,
  detectOneRmAnomalies,
  effortLabelToMode,
  estimateSession1RMFromRir,
  exerciseMaxEntry,
  findExerciseInLibrary,
  inferImplementCountFromName,
  isFinalWorkingSet,
  isRestBlock,
  isRestBlockItem,
  isSafeMediaUrl,
  isSetRirManual,
  normalizeBlockType,
  resolveAthleteDisplayColumns,
  resolveAutoProjectedRir,
  resolveFinalSetRir,
  resolveSetTestMode,
  resolveSideLabels,
  resolveSideMode,
  type Athlete,
  type BlockItem,
  type CoachExerciseAttributeToken,
  type Exercise,
  type Scheduled,
  type TrainingSet,
} from "@/lib/training";

function PlayerRirInput({
  value,
  isManual,
  ariaLabel,
  placeholder,
  readOnly,
  disabled,
  tabIndex,
  onSetManual,
  onClearToAuto,
}: {
  value: number;
  isManual: boolean;
  ariaLabel: string;
  placeholder?: string;
  readOnly?: boolean;
  disabled?: boolean;
  tabIndex?: number;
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
      min={0}
      max={6}
      step={0.5}
      aria-label={ariaLabel}
      className="player-final-rir-input tabular-nums"
      placeholder={placeholder}
      readOnly={readOnly}
      disabled={disabled}
      tabIndex={tabIndex}
      value={displayed}
      onChange={(e) => {
        if (readOnly) return;
        const next = e.target.value;
        const trimmed = next.trim();
        if (trimmed === "") {
          setDraft("");
          return;
        }
        const num = Number(trimmed);
        if (Number.isFinite(num)) {
          setDraft(next);
          onSetManual(Math.max(0, Math.min(6, num)));
        }
      }}
      onBlur={() => {
        if (readOnly) return;
        if (draft !== null && draft.trim() === "") {
          onClearToAuto();
        }
        setDraft(null);
      }}
    />
  );
}

type SessionBlocksProps = {
  workout: Scheduled;
  athlete: Athlete | undefined;
  exercises?: Exercise[];
  coachExerciseDefaults?: Record<string, CoachExerciseAttributeToken[]>;
  steps: SessionStep[];
  activeStepIndex: number;
  onChangeWorkout: (next: Scheduled) => void;
  onSetCheckOff?: () => void;
  onToggleBlockTimer?: (blockIndex: number) => void;
  mode?: "active" | "overview";
  paused?: boolean;
  earlyScrollExerciseId?: string | null;
};

export function SessionBlocks({
  workout,
  athlete,
  exercises = [],
  coachExerciseDefaults = {},
  steps,
  activeStepIndex,
  onChangeWorkout,
  onSetCheckOff,
  onToggleBlockTimer,
  mode = "active",
  paused = false,
  earlyScrollExerciseId = null,
}: SessionBlocksProps) {
  const [editingStep, setEditingStep] = useState<number | null>(null);
  const [openRirKey, setOpenRirKey] = useState<string | null>(null);
  const [videoModal, setVideoModal] = useState<{ name: string; url: string } | null>(null);
  const [brokenGifs, setBrokenGifs] = useState<Record<string, boolean>>({});
  const containerRef = useRef<HTMLDivElement | null>(null);
  const userScrollPauseUntilRef = useRef(0);
  const isOverview = mode === "overview";
  const activeStep = steps[activeStepIndex];
  const unit = athlete?.unit ?? "lb";
  const findStepForSet = (blockSteps: SessionStep[], itemId: string, roundIndex: number) =>
    blockSteps.find((s) =>
      s.exerciseId
        ? s.exerciseId === itemId && (s.setIndex ?? s.roundIndex) === roundIndex
        : s.roundIndex === roundIndex,
    );

  useEffect(() => {
    if (isOverview || workout.completed) return;
    const root = containerRef.current;
    if (!root) return;
    const scrollSurface = root.closest(".workout-player-scroll") ?? root;
    const markManualScroll = () => {
      userScrollPauseUntilRef.current = Date.now() + 8000;
    };
    scrollSurface.addEventListener("wheel", markManualScroll, { passive: true });
    scrollSurface.addEventListener("touchmove", markManualScroll, { passive: true });
    scrollSurface.addEventListener("pointerdown", markManualScroll, { passive: true });
    return () => {
      scrollSurface.removeEventListener("wheel", markManualScroll);
      scrollSurface.removeEventListener("touchmove", markManualScroll);
      scrollSurface.removeEventListener("pointerdown", markManualScroll);
    };
  }, [isOverview, workout.completed]);

  useEffect(() => {
    if (isOverview || workout.completed) return;
    if (Date.now() < userScrollPauseUntilRef.current) return;
    const root = containerRef.current;
    if (!root) return;
    const target = resolveAutoScrollTarget(workout, steps, activeStepIndex);
    let activeTarget: HTMLElement | null = null;
    if (target?.kind === "exercise") {
      const escapedId = target.exerciseId.replace(/"/g, '\\"');
      activeTarget =
        root.querySelector<HTMLElement>(
          `[data-block-index="${target.blockIndex}"] [data-exercise-id="${escapedId}"]`,
        ) ?? root.querySelector<HTMLElement>(`[data-exercise-id="${escapedId}"]`);
    } else if (target?.kind === "rest-item") {
      activeTarget = root.querySelector<HTMLElement>(
        `[data-block-index="${target.blockIndex}"] [data-item-kind="rest"][data-step-index="${activeStepIndex}"]`,
      );
    } else if (target?.kind === "rest-banner") {
      activeTarget = root.querySelector<HTMLElement>(
        `.player-rest-banner[data-step-index="${target.stepIndex}"]`,
      );
    }
    if (!activeTarget) {
      activeTarget =
        root.querySelector<HTMLElement>('[data-exercise-active="true"]') ??
        root.querySelector<HTMLElement>('[data-step-state="active"]');
    }
    if (activeTarget && typeof activeTarget.scrollIntoView === "function") {
      activeTarget.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [isOverview, workout, steps, activeStepIndex, activeStep?.exerciseId, activeStep?.setIndex]);

  useEffect(() => {
    if (isOverview || workout.completed || paused || !earlyScrollExerciseId) return;
    if (Date.now() < userScrollPauseUntilRef.current) return;
    const root = containerRef.current;
    if (!root) return;
    const selector = `[data-exercise-id="${earlyScrollExerciseId.replace(/"/g, '\\"')}"]`;
    const nextTarget = root.querySelector<HTMLElement>(selector);
    if (nextTarget && typeof nextTarget.scrollIntoView === "function") {
      nextTarget.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [isOverview, workout.completed, paused, earlyScrollExerciseId]);

  const updateSet = (
    blockIndex: number,
    item: BlockItem,
    roundIndex: number,
    patch: Partial<TrainingSet>,
    clearRir = false,
  ) => {
    if (isOverview || paused) return;
    const blockSteps = steps.filter(
      (s) => s.blockIndex === blockIndex && s.intervalKind !== "rest",
    );
    const step = findStepForSet(blockSteps, item.id, roundIndex);
    if (!step || (!workout.completed && step.index > activeStepIndex)) return;
    const next = structuredClone(workout);
    const block = next.blocks[blockIndex];
    if (!block) return;
    const sets = item.isPrimary ? block.sets : block.subExercises?.[item.subIndex ?? -1]?.sets;
    const current = sets?.[roundIndex];
    if (!sets || !current) return;
    const updatedSet: TrainingSet = { ...current, ...patch };
    if (clearRir) {
      delete updatedSet.rir;
      delete updatedSet.rirManual;
    } else if (patch.rir !== undefined && Number.isFinite(patch.rir)) {
      updatedSet.rirManual = true;
    }
    sets[roundIndex] = updatedSet;
    onChangeWorkout(next);
  };

  return (
    <div ref={containerRef} className={paused ? "player-blocks-paused" : undefined}>
      {workout.blocks.map((block, blockIndex) => {
        const restStep = steps.find(
          (s) => s.blockIndex === blockIndex && s.intervalKind === "rest" && !s.restItemId,
        );
        const restActive =
          !isOverview &&
          !workout.completed &&
          restStep !== undefined &&
          activeStep?.index === restStep.index;
        const restDone =
          !isOverview &&
          (workout.completed || (restStep !== undefined && restStep.index < activeStepIndex));

        if (isRestBlock(block)) {
          const restDuration = restStep?.baseSeconds ?? Math.max(5, block.restSeconds ?? 60);
          return (
            <div
              key={block.id}
              data-block-index={blockIndex}
              data-step-index={restStep?.index}
              data-step-state={
                isOverview
                  ? "overview"
                  : restActive
                    ? "active"
                    : restDone
                      ? "completed"
                      : "upcoming"
              }
              className={`player-rest-banner ${restActive ? "player-rest-banner-active" : restDone ? "player-rest-banner-done" : ""}`}
            >
              <span>{block.title?.trim() || "Rest"}</span>
              <span>{restDuration < 60 ? `${restDuration}s` : shortClock(restDuration)}</span>
            </div>
          );
        }

        const items = blockItems(block);
        const blockSteps = steps.filter(
          (s) => s.blockIndex === blockIndex && s.intervalKind !== "rest",
        );
        const active =
          isOverview ||
          (!workout.completed &&
            activeStep?.blockIndex === blockIndex &&
            (activeStep.intervalKind !== "rest" || Boolean(activeStep.restItemId)));
        const upcoming =
          !isOverview &&
          !workout.completed &&
          activeStep !== undefined &&
          blockIndex > activeStep.blockIndex;
        const done = !isOverview && !active && !upcoming;
        const blockState = isOverview
          ? "overview"
          : active
            ? "active"
            : upcoming
              ? "upcoming"
              : "completed";
        const resolvedTimer = resolveBlockTimer(block);
        const timerEnabled = block.timerEnabled !== false;
        const activeRoundIdx = active && activeStep ? activeStep.roundIndex : -1;
        const activeExerciseId =
          !isOverview && !workout.completed && active && activeStep
            ? activeStep.exerciseId
              ? activeStep.exerciseId
              : activeRoundIdx >= 0
                ? (items.find(
                    (it) =>
                      !isRestBlockItem(it) &&
                      it.sets[activeRoundIdx] &&
                      !it.sets[activeRoundIdx]!.done,
                  )?.id ??
                  items.find((it) => !isRestBlockItem(it))?.id ??
                  null)
                : null
            : null;
        return (
          <Fragment key={block.id}>
            <section
              data-block-index={blockIndex}
              data-block-state={blockState}
              className={`player-block-section ${upcoming ? "player-block-upcoming" : done ? "player-block-completed" : ""}`}
            >
              <div
                className={`player-block-banner ${active ? "player-block-banner-active" : upcoming ? "player-block-banner-upcoming" : "player-block-banner-done"}`}
              >
                {done && <Check size={15} />}
                {upcoming && <Lock size={13} />}
                <h2>{blockBannerTitle(block, blockIndex, workout.category)}</h2>
                <span
                  className="ml-1.5 rounded bg-white/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide"
                  data-testid={`player-block-type-${blockIndex}`}
                >
                  {normalizeBlockType(block.blockType) === "list" ? "List" : "Circuit"}
                </span>
                {!isOverview && normalizeBlockType(block.blockType) !== "list" && (
                  <div className="player-block-timer-controls">
                    <span
                      className={`player-block-timer-mode mode-${resolvedTimer.mode}`}
                      data-testid={`player-block-timer-mode-${blockIndex}`}
                    >
                      {resolvedTimer.mode === "work_rest"
                        ? "Work/Rest"
                        : resolvedTimer.mode === "interval"
                          ? "Interval"
                          : "Off"}
                    </span>
                    {onToggleBlockTimer && !workout.completed && (
                      <button
                        type="button"
                        aria-pressed={timerEnabled}
                        aria-label={`${timerEnabled ? "Disable" : "Enable"} timer for block ${blockIndex + 1}`}
                        data-testid={`player-block-timer-toggle-${blockIndex}`}
                        className={`player-block-timer-btn ${timerEnabled ? "is-on" : "is-off"}`}
                        onClick={() => onToggleBlockTimer(blockIndex)}
                      >
                        <Timer size={11} />
                        <span>{timerEnabled ? "Timer On" : "Timer Off"}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
              <div className="player-block-body">
                {items.map((item) => {
                  if (isRestBlockItem(item)) {
                    const sec = Math.max(5, item.restSeconds ?? 30);
                    const inBlockRestStep = steps.find(
                      (s) =>
                        s.blockIndex === blockIndex &&
                        s.intervalKind === "rest" &&
                        s.restItemId === item.id,
                    );
                    const itemRestActive =
                      !isOverview &&
                      !workout.completed &&
                      inBlockRestStep !== undefined &&
                      activeStep?.index === inBlockRestStep.index;
                    const itemRestDone =
                      !isOverview &&
                      (workout.completed ||
                        (inBlockRestStep !== undefined &&
                          inBlockRestStep.index < activeStepIndex));
                    return (
                      <div
                        className={`player-inblock-rest ${itemRestActive ? "player-inblock-rest-active" : itemRestDone ? "player-inblock-rest-done" : ""}`}
                        data-step-index={inBlockRestStep?.index}
                        data-item-kind="rest"
                        data-step-state={
                          isOverview
                            ? "overview"
                            : itemRestActive
                              ? "active"
                              : itemRestDone
                                ? "completed"
                                : "upcoming"
                        }
                        key={item.id}
                      >
                        <span>Rest</span>
                        <span className="tabular-nums">
                          {sec < 60 ? `${sec}s` : shortClock(sec)}
                        </span>
                      </div>
                    );
                  }
                  const savedExercise = findExerciseInLibrary(exercises, item.exercise);
                  const coachOverride = savedExercise
                    ? (coachExerciseDefaults[savedExercise.id] ?? null)
                    : null;
                  const { inputMode, showWeightColumn, primaryLabel, primaryUnit } =
                    resolveAthleteDisplayColumns(item, savedExercise, coachOverride);
                  const isTimedMode = inputMode === "time" || inputMode === "interval";
                  const setPercents = item.sets.map((s) =>
                    s.percent !== undefined ? s.percent : item.percent,
                  );
                  const hasAnyPercent = setPercents.some((p) => p !== null);
                  const varyingPercents = hasAnyPercent && new Set(setPercents).size > 1;
                  const percentSummary = varyingPercents
                    ? setPercents.map((p) => (p !== null ? `${p}%` : "Open")).join("/")
                    : `${item.percent}%`;
                  const matched =
                    athlete && hasAnyPercent
                      ? exerciseMaxEntry(athlete.maxes, item.exercise)
                      : undefined;
                  const isUnilateralResolved =
                    item.isUnilateral ?? savedExercise?.isUnilateral ?? false;
                  const resolvedSideMode = resolveSideMode(item, item.sets[0] ?? null, {
                    isIntervalTracking: isTimedMode,
                    isUnilateralFallback: isUnilateralResolved,
                  });
                  const showSideBadge =
                    resolvedSideMode === "per_side" || resolvedSideMode === "alternating_split";
                  const sideLabels = showSideBadge ? resolveSideLabels(item) : null;
                  const previewGif = isSafeMediaUrl(
                    savedExercise?.gifUrl ?? savedExercise?.previewGifUrl,
                  );
                  const safeVideoUrl = isSafeMediaUrl(
                    savedExercise?.youtubeUrl ?? savedExercise?.videoUrl,
                  );
                  const showGif = Boolean(previewGif && !brokenGifs[previewGif]);
                  const implCount =
                    item.implementCount ??
                    savedExercise?.implementCount ??
                    inferImplementCountFromName(item.exercise);
                  const hasExplicitSide = /(?:^|\s|\()(R|L|Right|Left)\)?$/i.test(
                    item.exercise.trim(),
                  );
                  const baseNote = hasAnyPercent
                    ? matched && athlete
                      ? `${percentSummary} of saved 1RM: ${matched.value} ${unit} · rounded to ${athlete.roundingIncrement} ${unit}`
                      : `${percentSummary} 1RM · No saved max (Open)`
                    : item.effort;
                  const suffixParts = [
                    implCount === 2 ? "2× implement (per-implement weight/1RM)" : null,
                    isUnilateralResolved && !hasExplicitSide ? "ea (2× vol)" : null,
                  ].filter(Boolean);
                  const sourceNote =
                    suffixParts.length > 0 ? `${baseNote} · ${suffixParts.join(" · ")}` : baseNote;
                  const isExerciseActive = activeExerciseId !== null && item.id === activeExerciseId;
                  return (
                    <div
                      className={`player-exercise-row ${isExerciseActive ? "player-exercise-row-active" : ""}`}
                      data-exercise-id={item.id}
                      data-exercise-active={isExerciseActive ? "true" : undefined}
                      key={item.id}
                    >
                      <div className="player-exercise-left min-w-0">
                        <div className="flex min-w-0 items-center gap-1.5 flex-wrap">
                          <h3 className="player-exercise-title min-w-0">{item.exercise}</h3>
                          {showSideBadge && sideLabels && (
                            <span
                              className="player-side-badge shrink-0"
                              data-testid={`player-side-badge-${blockIndex}-${item.id}`}
                              title={`Runs ${sideLabels[0]} then ${sideLabels[1]} (2×)`}
                            >
                              R/L
                            </span>
                          )}
                        </div>
                        {showGif && previewGif && (
                          <img
                            src={previewGif}
                            alt={`${item.exercise} preview`}
                            className="h-20 w-full max-w-[140px] rounded-md border border-border object-cover my-1"
                            loading="lazy"
                            onError={() =>
                              setBrokenGifs((prev) => ({ ...prev, [previewGif]: true }))
                            }
                          />
                        )}
                        {safeVideoUrl && (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="justify-start gap-1.5 px-2 h-7 text-xs w-fit"
                            aria-label={`Watch ${item.exercise} video`}
                            onClick={() => setVideoModal({ name: item.exercise, url: safeVideoUrl })}
                          >
                            <Video size={14} />
                            Watch video
                          </Button>
                        )}
                        <small className="player-exercise-prescription" title={sourceNote}>
                          {sourceNote}
                        </small>
                      </div>
                      <div className="player-sets-col">
                        <div
                          className={`player-sets-head ${showWeightColumn ? "player-sets-head-wr" : "player-sets-head-single"}`}
                        >
                          <span />
                          {showWeightColumn && (
                            <span
                              title={
                                implCount === 2
                                  ? "Per-implement weight (2× implement)"
                                  : undefined
                              }
                            >
                              {implCount === 2 ? "Weight (ea)" : "Weight"}
                            </span>
                          )}
                          <span>{primaryLabel}</span>
                          <span />
                        </div>
                        {item.sets.map((set, roundIndex) => {
                          const step = findStepForSet(blockSteps, item.id, roundIndex);
                          if (!step) return null;
                          const completed =
                            !isOverview && (workout.completed || step.index < activeStepIndex);
                          const isActive =
                            !isOverview && !workout.completed && step.index === activeStepIndex;
                          const locked =
                            !isOverview && !workout.completed && step.index > activeStepIndex;
                          const revisit = completed && editingStep === step.index;
                          const editable = !isOverview && (isActive || revisit);
                          const extra = (set.pausedSeconds ?? 0) + (set.addedSeconds ?? 0);
                          const state = isOverview
                            ? "overview"
                            : isActive
                              ? "active"
                              : locked
                                ? "locked"
                                : "completed";
                          const name = `${item.exercise} set ${roundIndex + 1}`;
                          const isFinal = isFinalWorkingSet(item.sets, roundIndex);
                          const effortModeVal =
                            item.effortMode ??
                            (savedExercise
                              ? effortLabelToMode(savedExercise.defaultEffort).effortMode
                              : "RE");
                          const savedMax = athlete
                            ? exerciseMaxEntry(athlete.maxes, item.exercise)
                            : undefined;
                          const projectedFinalRir = resolveAutoProjectedRir(
                            {
                              ...(set.percent !== undefined ? { percent: set.percent } : {}),
                              reps: set.reps,
                              weight: set.weight,
                            },
                            effortModeVal,
                            item.percent,
                            roundIndex,
                            savedMax?.value ?? null,
                          );
                          const isManualFinalRir = isSetRirManual(set);
                          const testMode = resolveSetTestMode(set);
                          const isTestSet = testMode !== "none";
                          const testEffectiveRir =
                            isManualFinalRir
                              ? Math.max(0, Math.min(6, set.rir!))
                              : set.rir !== undefined && Number.isFinite(set.rir)
                                ? Math.max(0, Math.min(6, set.rir))
                                : 0;
                          const effectiveRir = isTestSet
                            ? testEffectiveRir
                            : isManualFinalRir
                              ? set.rir!
                              : projectedFinalRir;
                          const setRirKey = `${blockIndex}-${item.id}-${roundIndex}`;
                          const isSetRirEditorOpen = openRirKey === setRirKey;
                          const testMeta = SET_TEST_MODE_OPTIONS.find(
                            (opt) => opt.value === testMode,
                          );
                          const showRirField = !isTimedMode && (isFinal || isTestSet);
                          const rawEst1Rm =
                            inputMode === "weight-reps" &&
                            set.weight !== null &&
                            set.weight > 0 &&
                            set.reps >= 1
                              ? estimateSession1RMFromRir(
                                  set.weight,
                                  set.reps,
                                  testEffectiveRir,
                                  athlete?.roundingIncrement,
                                )
                              : null;
                          const estOneRm =
                            rawEst1Rm !== null ? Math.round(rawEst1Rm * 10) / 10 : null;
                          const testDeltaPct =
                            isTestSet &&
                            estOneRm !== null &&
                            savedMax &&
                            savedMax.value > 0
                              ? Math.round(((estOneRm - savedMax.value) / savedMax.value) * 1000) / 10
                              : null;
                          const meetsApprovalThreshold =
                            testDeltaPct === null ||
                            Math.abs(testDeltaPct) >= ONE_RM_APPROVAL_THRESHOLD_PCT;
                          const rawSession1Rm =
                            inputMode === "weight-reps" &&
                            set.weight !== null &&
                            set.weight > 0 &&
                            set.reps >= 1 &&
                            (isManualFinalRir || (!savedMax && isFinal))
                              ? estimateSession1RMFromRir(
                                  set.weight,
                                  set.reps,
                                  effectiveRir,
                                  athlete?.roundingIncrement,
                                )
                              : null;
                          const sessionEst1Rm =
                            rawSession1Rm !== null ? Math.round(rawSession1Rm * 10) / 10 : null;
                          const anomalies =
                            isTestSet && estOneRm !== null && set.weight !== null
                              ? detectOneRmAnomalies({
                                  loggedWeight: set.weight,
                                  loggedReps: set.reps + testEffectiveRir,
                                  proposedOneRM: estOneRm,
                                  previousOneRM: savedMax?.value ?? null,
                                  unit,
                                })
                              : [];

                          return (
                            <Fragment key={roundIndex}>
                              <div
                                data-step-index={step.index}
                                data-set-index={roundIndex}
                                data-step-state={state}
                                className={`player-set-row ${showWeightColumn ? "player-set-row-wr" : "player-set-row-single"} ${isOverview ? "player-set-row-overview" : isActive || revisit ? "player-set-row-active" : locked ? "player-set-row-locked" : "player-set-row-completed"}`}
                              >
                                <div className="player-set-label-wrap">
                                  {completed ? (
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      className="player-set-label player-set-label-clickable"
                                      title={revisit ? "Finish editing" : "Edit completed set"}
                                      aria-label={
                                        revisit
                                          ? `Finish editing ${name}`
                                          : `Edit completed ${name}`
                                      }
                                      onClick={() => setEditingStep(revisit ? null : step.index)}
                                    >
                                      Set {roundIndex + 1}
                                    </Button>
                                  ) : (
                                    <span className="player-set-label">Set {roundIndex + 1}</span>
                                  )}
                                  {!isTimedMode && !isFinal && !isTestSet && (
                                    <button
                                      type="button"
                                      disabled={isOverview || locked}
                                      aria-expanded={isSetRirEditorOpen}
                                      aria-label={`${name} RIR (${isManualFinalRir ? "manual" : "estimated"})`}
                                      data-testid={`player-set-rir-btn-${setRirKey}`}
                                      className={`player-set-rir-chip ${isManualFinalRir ? "is-manual" : ""}`}
                                      title={
                                        isOverview || locked
                                          ? `Auto RIR ${effectiveRir}`
                                          : "Tap to override RIR for this set"
                                      }
                                      onClick={() =>
                                        setOpenRirKey((prev) =>
                                          prev === setRirKey ? null : setRirKey,
                                        )
                                      }
                                    >
                                      RIR {effectiveRir}
                                    </button>
                                  )}
                                  {isTestSet && (
                                    <span
                                      className={`player-test-badge ${
                                        testMode === "rep_out" ? "rep-out" : "rep-max"
                                      }`}
                                      data-testid={`player-test-badge-${blockIndex}-${item.id}-${roundIndex}`}
                                      title={testMeta?.title}
                                    >
                                      {testMeta?.athleteLabel ?? "Test Set"}
                                    </span>
                                  )}
                                </div>
                                {showWeightColumn && (
                                  <label
                                    className={`set-input-box ${
                                      testMode === "rep_max" ? "player-test-target" : ""
                                    }`}
                                    title={
                                      testMode === "rep_max"
                                        ? "Load Test: enter max load for prescribed reps"
                                        : set.weightSource === "1rm"
                                          ? "From saved 1RM"
                                          : set.weight !== null
                                            ? "Manually entered weight"
                                            : "Open weight"
                                    }
                                  >
                                    <input
                                      aria-label={`${name} weight`}
                                      className="set-input"
                                      type="number"
                                      inputMode="decimal"
                                      enterKeyHint="done"
                                      autoComplete="off"
                                      min="0"
                                      step="0.5"
                                      placeholder="Open"
                                      readOnly={isOverview}
                                      disabled={!isOverview && !editable}
                                      tabIndex={isOverview ? -1 : undefined}
                                      value={set.weight ?? ""}
                                      onChange={(e) => {
                                        if (isOverview) return;
                                        const rawVal = e.target.value.trim();
                                        const parsed = rawVal === "" ? null : Number(rawVal);
                                        const weight =
                                          parsed === null || !Number.isFinite(parsed)
                                            ? null
                                            : Math.max(0, parsed);
                                        updateSet(blockIndex, item, roundIndex, {
                                          weight,
                                          weightSource: weight === null ? null : "manual",
                                        });
                                      }}
                                    />
                                    {set.weight !== null && (
                                      <span className="set-unit">{unit}</span>
                                    )}
                                    <SourceBadge set={set} />
                                  </label>
                                )}
                                <label
                                  className={`set-input-box ${
                                    testMode === "rep_out" ? "player-test-target" : ""
                                  }`}
                                  title={
                                    testMode === "rep_out"
                                      ? "Reps Test: log max reps completed at prescribed load"
                                      : undefined
                                  }
                                >
                                  <input
                                    aria-label={`${name} ${inputMode === "interval" ? "interval" : inputMode === "time" ? "time" : "reps"}`}
                                    className="set-input"
                                    type="number"
                                    inputMode="numeric"
                                    enterKeyHint="done"
                                    autoComplete="off"
                                    min={isTimedMode ? 0 : 1}
                                    step={isTimedMode ? 5 : 1}
                                    readOnly={isOverview}
                                    disabled={!isOverview && !editable}
                                    tabIndex={isOverview ? -1 : undefined}
                                    value={
                                      inputMode === "interval"
                                        ? (set.intervalSec ?? set.interval) || ""
                                        : inputMode === "time"
                                          ? set.workSeconds || ""
                                          : set.reps
                                    }
                                    placeholder={isTimedMode ? "—" : ""}
                                    onChange={(e) => {
                                      if (isOverview) return;
                                      const parsed = Number(e.target.value);
                                      const safeVal = Number.isFinite(parsed) ? parsed : 0;
                                      updateSet(
                                        blockIndex,
                                        item,
                                        roundIndex,
                                        inputMode === "interval"
                                          ? {
                                              interval: Math.max(0, safeVal),
                                              intervalSec: Math.max(0, safeVal),
                                            }
                                          : inputMode === "time"
                                            ? { workSeconds: Math.max(0, safeVal) }
                                            : { reps: Math.max(1, safeVal) },
                                      );
                                    }}
                                  />
                                  <span className="set-unit">{primaryUnit}</span>
                                </label>
                                {isOverview ? (
                                  <span
                                    className={`set-check-btn set-check-preview ${set.done ? "done" : ""}`}
                                    aria-hidden="true"
                                  >
                                    <Check size={13} />
                                  </span>
                                ) : (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className={`set-check-btn ${set.done ? "done" : ""}`}
                                    disabled={locked}
                                    aria-label={
                                      completed && !revisit ? `Revisit ${name}` : `Complete ${name}`
                                    }
                                    title={
                                      completed && !revisit ? `Edit ${name}` : `Complete ${name}`
                                    }
                                    aria-pressed={set.done}
                                    onClick={() => {
                                      if (completed && !revisit) {
                                        setEditingStep(step.index);
                                        return;
                                      }
                                      const nextDone = !set.done;
                                      updateSet(blockIndex, item, roundIndex, { done: nextDone });
                                      if (nextDone && onSetCheckOff) {
                                        onSetCheckOff();
                                      }
                                    }}
                                  >
                                    {locked ? (
                                      <Lock size={12} />
                                    ) : revisit ? (
                                      <Pencil size={12} />
                                    ) : (
                                      <Check size={13} />
                                    )}
                                  </Button>
                                )}
                              </div>
                              {!showRirField &&
                                !isOverview &&
                                !isTimedMode &&
                                isSetRirEditorOpen && (
                                  <div
                                    className="player-final-rir-row"
                                    data-testid={`player-set-rir-editor-${setRirKey}`}
                                  >
                                    <label className="player-final-rir-label">
                                      <span>Set {roundIndex + 1} RIR</span>
                                      <PlayerRirInput
                                        value={effectiveRir}
                                        isManual={isManualFinalRir}
                                        ariaLabel={`${name} RIR override`}
                                        placeholder={`Est ${projectedFinalRir}`}
                                        disabled={!editable}
                                        onSetManual={(rir) =>
                                          updateSet(blockIndex, item, roundIndex, { rir })
                                        }
                                        onClearToAuto={() =>
                                          updateSet(blockIndex, item, roundIndex, {}, true)
                                        }
                                      />
                                      <button
                                        type="button"
                                        disabled={!editable}
                                        aria-pressed={!isManualFinalRir}
                                        data-testid={`player-set-rir-auto-${setRirKey}`}
                                        className={`player-final-rir-auto ${!isManualFinalRir ? "active" : ""}`}
                                        title={`Use auto-estimated RIR (${projectedFinalRir})`}
                                        onClick={() =>
                                          updateSet(blockIndex, item, roundIndex, {}, true)
                                        }
                                      >
                                        Auto
                                      </button>
                                    </label>
                                    {sessionEst1Rm !== null && !savedMax && (
                                      <span className="player-est-1rm tabular-nums">
                                        Session e1RM: {sessionEst1Rm} {unit} (session-only)
                                      </span>
                                    )}
                                  </div>
                                )}
                              {showRirField && (!isOverview || isTestSet || isManualFinalRir) && (
                                <div
                                  className="player-final-rir-row"
                                  data-testid={`player-final-rir-${blockIndex}-${item.id}-${roundIndex}`}
                                >
                                  <label className="player-final-rir-label">
                                    <span>
                                      {testMode === "rep_out"
                                        ? "AMRAP RIR"
                                        : testMode === "rep_max"
                                          ? "Rep-Max RIR"
                                          : isFinal
                                            ? "Final RIR"
                                            : "Test RIR"}
                                    </span>
                                    <PlayerRirInput
                                      value={effectiveRir}
                                      isManual={isManualFinalRir}
                                      ariaLabel={`${name} final RIR`}
                                      placeholder={`Proj ${projectedFinalRir}`}
                                      readOnly={isOverview}
                                      disabled={!isOverview && !editable}
                                      {...(isOverview ? { tabIndex: -1 } : {})}
                                      onSetManual={(rir) =>
                                        updateSet(blockIndex, item, roundIndex, { rir })
                                      }
                                      onClearToAuto={() =>
                                        updateSet(blockIndex, item, roundIndex, {}, true)
                                      }
                                    />
                                    {!isOverview && (
                                      <button
                                        type="button"
                                        disabled={!editable}
                                        aria-pressed={!isManualFinalRir}
                                        data-testid={`player-final-rir-auto-${blockIndex}-${item.id}-${roundIndex}`}
                                        className={`player-final-rir-auto ${!isManualFinalRir ? "active" : ""}`}
                                        title={`Use auto-estimated RIR (${projectedFinalRir})`}
                                        onClick={() =>
                                          updateSet(blockIndex, item, roundIndex, {}, true)
                                        }
                                      >
                                        Auto
                                      </button>
                                    )}
                                  </label>
                                  {estOneRm !== null && isTestSet && (
                                    <div className="player-test-proposal-wrap">
                                      <span className="player-est-1rm tabular-nums">
                                        {meetsApprovalThreshold
                                          ? `Proposed e1RM: ${estOneRm} ${unit}${
                                              testDeltaPct !== null
                                                ? ` (${testDeltaPct >= 0 ? "+" : ""}${testDeltaPct}%)`
                                                : ""
                                            } · Coach review`
                                          : `Suggested e1RM: ${estOneRm} ${unit} (${testDeltaPct! >= 0 ? "+" : ""}${testDeltaPct}% · under ${ONE_RM_APPROVAL_THRESHOLD_PCT}% threshold)`}
                                      </span>
                                      {anomalies.map((w) => (
                                        <span
                                          key={w.code}
                                          className={`player-test-warning ${
                                            w.severity === "high" ? "severity-high" : ""
                                          }`}
                                        >
                                          {w.message}
                                        </span>
                                      ))}
                                    </div>
                                  )}
                                  {sessionEst1Rm !== null &&
                                    !isTestSet &&
                                    (isFinal || isManualFinalRir) && (
                                      <span className="player-est-1rm tabular-nums">
                                        {savedMax
                                          ? `Est. 1RM: ${sessionEst1Rm} ${unit}`
                                          : `Session e1RM: ${sessionEst1Rm} ${unit} (session-only)`}
                                      </span>
                                    )}
                                </div>
                              )}
                              {!isOverview &&
                                completed &&
                                extra > 0 &&
                                set.actualRestSeconds !== undefined && (
                                  <small
                                    className="player-rest-record"
                                    data-testid={`step-rest-${step.index}`}
                                  >
                                    Actual rest {shortClock(set.actualRestSeconds)} (+
                                    {Math.round(extra)}s)
                                  </small>
                                )}
                            </Fragment>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
            {restStep && (
              <div
                data-step-index={restStep.index}
                data-step-state={
                  isOverview
                    ? "overview"
                    : restActive
                      ? "active"
                      : restDone
                        ? "completed"
                        : "upcoming"
                }
                className={`player-rest-banner ${restActive ? "player-rest-banner-active" : restDone ? "player-rest-banner-done" : ""}`}
              >
                <span>Rest</span>
                <span>
                  {restStep.baseSeconds < 60
                    ? `${restStep.baseSeconds}s`
                    : shortClock(restStep.baseSeconds)}
                </span>
              </div>
            )}
          </Fragment>
        );
      })}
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

function ExerciseSilhouette({ name }: { name: string }) {
  const lower = name.toLowerCase();
  const hinge = /rdl|deadlift|row/.test(lower);
  const mobility = /stretch|windmill|mobility/.test(lower);
  return (
    <svg viewBox="0 0 100 76" className="exercise-thumb-bg" aria-hidden="true" fill="currentColor">
      {hinge ? (
        <>
          <circle cx="70" cy="19" r="6" />
          <path d="M63 25 41 31 38 61 45 61 48 38 70 34 74 28Z" />
          <path d="m44 36-19 20 5 5 19-18ZM67 33l-2 18 5 2 4-23Z" />
          <rect x="57" y="50" width="21" height="6" rx="2" />
        </>
      ) : mobility ? (
        <>
          <circle cx="48" cy="15" r="6" />
          <path d="M44 24h9v22l19 9v10h-7v-7L45 51 29 65l-5-5 17-18ZM44 26 28 40l-4-4 20-19Z" />
        </>
      ) : (
        <>
          <rect x="13" y="23" width="74" height="4" rx="2" />
          <rect x="11" y="15" width="8" height="20" rx="3" />
          <rect x="81" y="15" width="8" height="20" rx="3" />
          <circle cx="50" cy="16" r="6" />
          <path d="M44 27h12l4 21 6 17h-8l-6-15h-4l-6 15h-8l6-17Z" />
        </>
      )}
    </svg>
  );
}

function SourceBadge({ set }: { set: TrainingSet }) {
  const is1rm = set.weight !== null && set.weightSource === "1rm";
  const manual = set.weight !== null && !is1rm;
  return (
    <span
      className={`player-weight-source ${is1rm ? "player-source-1rm" : ""}`}
      title={
        is1rm
          ? "Auto-populated from saved 1RM"
          : manual
            ? "Manually entered weight"
            : "No working weight"
      }
    >
      {is1rm ? "1RM" : manual ? "Manual" : "Open"}
    </span>
  );
}
