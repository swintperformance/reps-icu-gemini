import { format } from 'date-fns';
import {
  blockDisplayName,
  blockInBlockRestSeconds,
  blockItems,
  blockWorkItems,
  exerciseMax,
  isListBlock,
  isRestBlock,
  isRestBlockItem,
  resolveSideLabels,
  resolveSideMode,
  resolveSideWorkSeconds,
  workingWeight,
  type Athlete,
  type Block,
  type BlockItem,
  type SavedTimerSnapshot,
  type Scheduled,
  type SideMode,
  type TrainingSet,
  type Workout,
} from './training';
export type TimerSegment = {
  label: string;
  phase: 'Work' | 'Rest';
  seconds: number;
  sideLabel?: string;
  exerciseId?: string;
  exerciseName?: string;
  setIndex?: number;
};
export type IntervalKind = 'block' | 'exercise' | 'rest' | 'none';
export type ResolvedBlockTimerMode = 'work_rest' | 'interval' | 'off';
export type ResolvedBlockTimer = {
  mode: ResolvedBlockTimerMode;
  workIntervalSec?: number;
  restIntervalSec?: number;
  intervalSec?: number;
  reason: 'disabled' | 'rest_block' | 'empty' | 'block_interval' | 'all_work_rest' | 'all_interval' | 'manual';
};
export type SessionStep = {
  index: number;
  blockIndex: number;
  blockId: string;
  roundIndex: number;
  exerciseId?: string;
  exerciseName?: string;
  restItemId?: string;
  setIndex?: number;
  label: string;
  intervalKind: IntervalKind;
  timerMode?: ResolvedBlockTimerMode;
  baseSeconds: number;
  workSeconds: number;
  restIntervalSec?: number;
  workIncludedInBase?: boolean;
  sideSegments?: TimerSegment[];
};
export type StepRestRecord = {
  step: SessionStep;
  baseSeconds: number;
  pausedSeconds: number;
  addedSeconds: number;
  actualRestSeconds: number;
};
const DEFAULT_UNTIMED_SET_SECONDS = 90;
export const DEFAULT_MP_WORK_SECONDS = 30;
export const DEFAULT_MP_REST_SECONDS = 15;

export function normalizeWorkRestInterval(
  workSeconds: number,
  restSeconds: number,
): {
  workSeconds: number;
  workIntervalSec: number;
  restIntervalSec: number;
  intervalSec: number;
  interval: number;
} {
  const safeWork =
    Number.isFinite(workSeconds) && workSeconds > 0
      ? Math.round(workSeconds)
      : DEFAULT_MP_WORK_SECONDS;
  const safeRest =
    Number.isFinite(restSeconds) && restSeconds > 0
      ? Math.round(restSeconds)
      : DEFAULT_MP_REST_SECONDS;
  const intervalSec = safeWork + safeRest;
  return {
    workSeconds: safeWork,
    workIntervalSec: safeWork,
    restIntervalSec: safeRest,
    intervalSec,
    interval: intervalSec,
  };
}

export function resolveBlockTimer(block: Block): ResolvedBlockTimer {
  if (block.timerEnabled === false) {
    return { mode: 'off', reason: 'disabled' };
  }
  if (isRestBlock(block)) {
    return { mode: 'off', reason: 'rest_block' };
  }
  const workItems = blockWorkItems(block);
  if (workItems.length === 0) {
    return { mode: 'off', reason: 'empty' };
  }
  // Priority 1 (Exercise-level): ONLY IF every exercise in the block defines both work & rest (or a valid interval).
  const allWorkRest = workItems.every(
    item =>
      item.sets.length > 0 &&
      item.sets.every(
        set =>
          Math.max(0, set.workIntervalSec ?? set.workSeconds ?? 0) > 0 &&
          Math.max(0, set.restIntervalSec ?? 0) > 0,
      ),
  );
  if (allWorkRest) {
    const workIntervalSec = Math.max(
      0,
      ...workItems.flatMap(item =>
        item.sets.map(set => Math.max(0, set.workIntervalSec ?? set.workSeconds ?? 0)),
      ),
    );
    const restIntervalSec = Math.max(
      0,
      ...workItems.flatMap(item => item.sets.map(set => Math.max(0, set.restIntervalSec ?? 0))),
    );
    return {
      mode: 'work_rest',
      workIntervalSec,
      restIntervalSec,
      reason: 'all_work_rest',
    };
  }
  const allInterval = workItems.every(
    item =>
      item.sets.length > 0 &&
      item.sets.every(set => Math.max(0, set.intervalSec ?? set.interval ?? 0) > 0),
  );
  if (allInterval) {
    const intervalSec = Math.max(
      0,
      ...workItems.flatMap(item => item.sets.map(set => Math.max(0, set.intervalSec ?? set.interval ?? 0))),
    );
    return {
      mode: 'interval',
      intervalSec,
      reason: 'all_interval',
    };
  }
  // Priority 2 (Block-level): Fall back to the block's overall timer/interval if configured (circuit blocks only).
  if (!isListBlock(block) && block.roundInterval !== undefined && block.roundInterval !== null && block.roundInterval > 0) {
    return {
      mode: 'interval',
      intervalSec: Math.round(block.roundInterval),
      reason: 'block_interval',
    };
  }
  // Priority 3 (Count-up fallback): Manual count-up stopwatch starting at 0:00.
  return { mode: 'off', reason: 'manual' };
}

export function sessionClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  if (hours > 0) return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}
export function formatCountUpClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}
export function getActiveSideSegment(
  sideSegments: TimerSegment[] | undefined,
  phaseElapsedSec: number,
  addedSeconds = 0,
  segmentAddedSeconds?: Record<number, number>,
): { index: number; segment: TimerSegment; offsetSec: number; remainingSec: number; effectiveSeconds: number } | null {
  if (!sideSegments || sideSegments.length === 0) return null;
  const hasSegMap = Boolean(segmentAddedSeconds && Object.keys(segmentAddedSeconds).length > 0);
  const safeAdded = Number.isFinite(addedSeconds) && addedSeconds > 0 ? addedSeconds : 0;
  let offset = 0;
  for (let i = 0; i < sideSegments.length; i++) {
    const seg = sideSegments[i]!;
    const segAdded = hasSegMap
      ? Math.max(0, segmentAddedSeconds?.[i] ?? 0)
      : i === sideSegments.length - 1
        ? safeAdded
        : 0;
    const effectiveSeconds = Math.max(0, seg.seconds + segAdded);
    if (phaseElapsedSec < offset + effectiveSeconds) {
      return {
        index: i,
        segment: seg,
        offsetSec: offset,
        remainingSec: Math.max(0, offset + effectiveSeconds - phaseElapsedSec),
        effectiveSeconds,
      };
    }
    offset += effectiveSeconds;
  }
  const lastIdx = sideSegments.length - 1;
  const lastSeg = sideSegments[lastIdx]!;
  const lastAdded = hasSegMap
    ? Math.max(0, segmentAddedSeconds?.[lastIdx] ?? 0)
    : safeAdded;
  const lastEffective = Math.max(0, lastSeg.seconds + lastAdded);
  return {
    index: lastIdx,
    segment: lastSeg,
    offsetSec: Math.max(0, offset - lastEffective),
    remainingSec: 0,
    effectiveSeconds: lastEffective,
  };
}

export function resolveEarlyScrollTargetId(
  steps: readonly SessionStep[],
  activeStepIndex: number,
  activeSideInfo: { index: number; segment: TimerSegment } | null,
): string | null {
  const activeStep = steps[activeStepIndex];
  if (!activeStep || activeStep.intervalKind === 'none' || activeStep.timerMode === 'off') {
    return null;
  }
  const currentExerciseId =
    activeSideInfo?.segment.exerciseId ?? activeStep.exerciseId ?? null;
  const sideSegments = activeStep.sideSegments;
  if (sideSegments && activeSideInfo && activeSideInfo.index < sideSegments.length - 1) {
    const nextSeg = sideSegments[activeSideInfo.index + 1];
    const nextSegExId = nextSeg?.exerciseId ?? activeStep.exerciseId ?? null;
    if (!nextSegExId || (currentExerciseId && nextSegExId === currentExerciseId)) {
      return null;
    }
    return nextSegExId;
  }
  const nextStep = steps[activeStepIndex + 1];
  if (!nextStep) return null;
  const nextExerciseId = nextStep.exerciseId ?? nextStep.sideSegments?.[0]?.exerciseId ?? null;
  if (!nextExerciseId) return null;
  if (currentExerciseId && nextExerciseId === currentExerciseId) {
    return null;
  }
  return nextExerciseId;
}

export type AutoScrollTarget =
  | { kind: 'exercise'; blockIndex: number; exerciseId: string }
  | { kind: 'rest-item'; blockIndex: number; restItemId: string }
  | { kind: 'rest-banner'; blockIndex: number; stepIndex: number }
  | null;

export function resolveAutoScrollTarget(
  workout: Workout,
  steps: readonly SessionStep[],
  activeStepIndex: number,
): AutoScrollTarget {
  const activeStep = steps[activeStepIndex];
  if (!activeStep) return null;
  const block = workout.blocks[activeStep.blockIndex];
  if (!block) return null;
  if (activeStep.intervalKind === 'rest') {
    if (activeStep.restItemId) {
      return {
        kind: 'rest-item',
        blockIndex: activeStep.blockIndex,
        restItemId: activeStep.restItemId,
      };
    }
    return {
      kind: 'rest-banner',
      blockIndex: activeStep.blockIndex,
      stepIndex: activeStep.index,
    };
  }
  const workItems = blockWorkItems(block);
  const firstWorkItem = workItems[0];
  const resolved = resolveBlockTimer(block);
  // Tier 2 (block-scoped, e.g. Circuit roundInterval): scroll to first exercise in that block.
  if (resolved.reason === 'block_interval' || activeStep.intervalKind === 'block') {
    return firstWorkItem
      ? { kind: 'exercise', blockIndex: activeStep.blockIndex, exerciseId: firstWorkItem.id }
      : null;
  }
  // Tier 1 (exercise-scoped) or Tier 3 (count-up fallback): scroll to active exercise card.
  const targetId = activeStep.exerciseId ?? firstWorkItem?.id;
  return targetId
    ? { kind: 'exercise', blockIndex: activeStep.blockIndex, exerciseId: targetId }
    : null;
}

function stepDurationSeconds(step: Pick<SessionStep, 'intervalKind' | 'timerMode' | 'baseSeconds' | 'workSeconds' | 'workIncludedInBase'>): number {
  if (step.intervalKind === 'block' || step.intervalKind === 'rest' || step.timerMode === 'work_rest' || step.workIncludedInBase) {
    return Math.max(0, step.baseSeconds);
  }
  if (step.intervalKind === 'exercise') return Math.max(0, step.workSeconds) + Math.max(0, step.baseSeconds);
  if (step.baseSeconds > 0) return Math.max(0, step.workSeconds) + Math.max(0, step.baseSeconds);
  return step.workSeconds > 0 ? step.workSeconds : DEFAULT_UNTIMED_SET_SECONDS;
}
function buildBlockSteps(block: Block, blockIndex: number, totalBlocks: number): Omit<SessionStep, 'index'>[] {
  const steps: Omit<SessionStep, 'index'>[] = [];
  if (isRestBlock(block)) {
    const restSec = Math.max(5, block.restSeconds ?? 60);
    steps.push({
      blockIndex,
      blockId: block.id,
      roundIndex: -1,
      label: block.title?.trim() || 'Rest',
      intervalKind: 'rest',
      baseSeconds: restSec,
      workSeconds: 0,
    });
    return steps;
  }

  const timerDisabled = block.timerEnabled === false;
  const resolved = resolveBlockTimer(block);
  const isList = isListBlock(block);
  const hasBlockInterval =
    !timerDisabled && !isList && block.roundInterval !== undefined && block.roundInterval !== null && block.roundInterval > 0;
  const usesBlockInterval = resolved.reason === 'block_interval';
  const workItems = blockWorkItems(block);
  const workSubCount = (block.subExercises ?? []).filter(s => s.kind !== 'rest').length;
  const isCircuit = !isList && workSubCount > 0;
  const inBlockRest = timerDisabled ? 0 : blockInBlockRestSeconds(block);
  const displayName = blockDisplayName(block);
  if (isList) {
    for (const item of blockItems(block)) {
      if (isRestBlockItem(item)) {
        if (!timerDisabled) {
          const restSec = Math.max(0, item.restSeconds ?? 30);
          if (restSec > 0) {
            steps.push({
              blockIndex,
              blockId: block.id,
              roundIndex: -1,
              restItemId: item.id,
              label: 'Rest',
              intervalKind: 'rest',
              baseSeconds: restSec,
              workSeconds: 0,
            });
          }
        }
        continue;
      }
      item.sets.forEach((set, setIndex) => {
        const activeWorkSeconds = Math.max(0, set.workIntervalSec ?? set.workSeconds ?? 0);
        const setRestSec = Math.max(0, set.restIntervalSec ?? 0);
        const setIntervalSec = Math.max(0, set.intervalSec ?? set.interval ?? 0);
        const itemSideMode = resolveSideMode(item, set);
        const isItemSplit =
          itemSideMode === 'per_side' || itemSideMode === 'alternating_split';

        let intervalKind: IntervalKind = 'none';
        let baseSeconds = 0;
        let restIntervalSec = 0;
        let sideSegments: TimerSegment[] | undefined;
        let workIncludedInBase = false;

        if (!timerDisabled && resolved.mode !== 'off') {
          const built = buildSetSideSegments(item, set, { setIndex });
          if (built.segments.length > 0) {
            intervalKind = 'exercise';
            baseSeconds = built.totalSec;
            workIncludedInBase = true;
            if (resolved.mode === 'work_rest') {
              restIntervalSec = setRestSec;
            }
            if (isItemSplit) {
              sideSegments = built.segments;
            }
          } else if (resolved.mode === 'work_rest') {
            intervalKind = 'exercise';
            restIntervalSec = setRestSec;
            baseSeconds = activeWorkSeconds + restIntervalSec;
          } else if (resolved.mode === 'interval') {
            intervalKind = 'exercise';
            baseSeconds = setIntervalSec;
          }
        } else if (!timerDisabled) {
          // Priority 3 count-up stopwatch; keep explicit interval for duration estimate only.
          baseSeconds = setIntervalSec;
        }

        const label =
          sideSegments && sideSegments[0]
            ? sideSegments[0].label
            : `${item.exercise} · Set ${setIndex + 1}`;
        steps.push({
          blockIndex,
          blockId: block.id,
          roundIndex: setIndex,
          exerciseId: item.id,
          exerciseName: item.exercise,
          setIndex,
          label,
          intervalKind: sideSegments && sideSegments.length > 0 ? 'exercise' : intervalKind,
          timerMode: resolved.mode,
          baseSeconds,
          workSeconds: activeWorkSeconds,
          ...(restIntervalSec > 0 ? { restIntervalSec } : {}),
          ...(workIncludedInBase ? { workIncludedInBase: true } : {}),
          ...(sideSegments && sideSegments.length > 0 ? { sideSegments } : {}),
        });
      });
    }
    const transitionRest =
      block.restAfterSeconds !== undefined && block.restAfterSeconds !== null && block.restAfterSeconds > 0 && blockIndex < totalBlocks - 1
        ? block.restAfterSeconds
        : 0;
    if (transitionRest > 0) {
      steps.push({
        blockIndex,
        blockId: block.id,
        roundIndex: -1,
        label: 'Rest',
        intervalKind: 'rest',
        baseSeconds: transitionRest,
        workSeconds: 0,
      });
    }
    return steps;
  }
  block.sets.forEach((set, roundIndex) => {
    const activeWorkSeconds = usesBlockInterval
      ? Math.max(0, set.workIntervalSec ?? set.workSeconds ?? 0)
      : isCircuit
        ? Math.max(0, ...workItems.map(item => Math.max(0, item.sets[roundIndex]?.workIntervalSec ?? item.sets[roundIndex]?.workSeconds ?? 0)))
        : Math.max(0, set.workIntervalSec ?? set.workSeconds ?? 0);

    let intervalKind: IntervalKind = 'none';
    let baseSeconds = 0;
    let restIntervalSec = 0;

    if (usesBlockInterval) {
      intervalKind = 'block';
      baseSeconds = block.roundInterval ?? 0;
    } else if (resolved.mode === 'work_rest') {
      const roundRest = isCircuit
        ? Math.max(0, ...workItems.map(item => Math.max(0, item.sets[roundIndex]?.restIntervalSec ?? 0)))
        : Math.max(0, set.restIntervalSec ?? 0);
      restIntervalSec = roundRest + inBlockRest;
      intervalKind = 'exercise';
      baseSeconds = activeWorkSeconds + restIntervalSec;
    } else if (resolved.mode === 'interval') {
      const roundInterval = isCircuit
        ? Math.max(0, ...workItems.map(item => Math.max(0, item.sets[roundIndex]?.intervalSec ?? item.sets[roundIndex]?.interval ?? 0)))
        : Math.max(0, set.intervalSec ?? set.interval ?? 0);
      intervalKind = 'exercise';
      baseSeconds = roundInterval + inBlockRest;
    } else if (!timerDisabled) {
      // Partial exercise intervals or in-block rest: header block timer stays 'off' (manual count-up),
      // while explicit intervalSec/interval (never lone restIntervalSec) still informs duration estimation.
      const fallbackExInterval = isCircuit
        ? Math.max(0, ...workItems.map(item => Math.max(0, item.sets[roundIndex]?.intervalSec ?? item.sets[roundIndex]?.interval ?? 0)))
        : Math.max(0, set.intervalSec ?? set.interval ?? 0);
      baseSeconds = fallbackExInterval + inBlockRest;
    }

    // Strict per-exercise L/R expansion (never bleeds across neighboring exercises or untimed items)
    let sideSegments: TimerSegment[] | undefined;
    let summedPriority1 = false;
    if (!timerDisabled && resolved.mode !== 'off') {
      const roundSideSegs: TimerSegment[] = [];
      let roundTimedTotal = 0;
      let extraSideDelta = 0;
      let hasAnySideSplit = false;
      for (const item of workItems) {
        const itemSet = item.sets[roundIndex];
        if (!itemSet) continue;
        const itemSideMode = resolveSideMode(item, itemSet);
        const isItemSplit =
          itemSideMode === 'per_side' || itemSideMode === 'alternating_split';
        const built = buildSetSideSegments(item, itemSet);
        if (built.segments.length === 0) continue;

        if (isItemSplit) {
          hasAnySideSplit = true;
          if (usesBlockInterval) {
            const singleBuilt = buildSetSideSegments(
              { ...item, side_mode: 'none' },
              { ...itemSet, side_mode: 'none' },
            );
            if (singleBuilt.segments.length > 0) {
              extraSideDelta += Math.max(0, built.totalSec - singleBuilt.totalSec);
            }
          }
        }
        roundSideSegs.push(...built.segments);
        roundTimedTotal += built.totalSec;
      }
      if (!usesBlockInterval && roundSideSegs.length > 0) {
        baseSeconds = roundTimedTotal + inBlockRest;
        summedPriority1 = true;
        if (hasAnySideSplit) {
          sideSegments = roundSideSegs;
        }
      } else if (hasAnySideSplit && roundSideSegs.length > 0) {
        sideSegments = roundSideSegs;
        baseSeconds = (block.roundInterval ?? 0) + extraSideDelta;
      }
    }

    const workIncludedInBase =
      summedPriority1 ||
      Boolean(sideSegments && sideSegments.length > 0) ||
      (resolved.mode === 'interval' &&
        !usesBlockInterval &&
        !isCircuit &&
        workItems.length === 1 &&
        activeWorkSeconds > 0 &&
        baseSeconds >= activeWorkSeconds &&
        (workItems[0]!.effortMode === 'MP' ||
          /\bmovement\s*prep\b/i.test(workItems[0]!.effort) ||
          (set.restIntervalSec ?? 0) > 0));
    const label =
      sideSegments && sideSegments.length > 0 && sideSegments[0]
        ? sideSegments[0].label
        : isCircuit || hasBlockInterval
          ? `${displayName} · Round ${roundIndex + 1}`
          : `${block.exercise} · Set ${roundIndex + 1}`;
    steps.push({
      blockIndex,
      blockId: block.id,
      roundIndex,
      label,
      intervalKind: sideSegments && sideSegments.length > 0 ? 'exercise' : intervalKind,
      timerMode: resolved.mode,
      baseSeconds,
      workSeconds: activeWorkSeconds,
      ...(restIntervalSec > 0 ? { restIntervalSec } : {}),
      ...(workIncludedInBase ? { workIncludedInBase: true } : {}),
      ...(sideSegments && sideSegments.length > 0 ? { sideSegments } : {}),
    });
  });

  const transitionRest =
    (block.restAfterSeconds !== undefined && block.restAfterSeconds !== null && block.restAfterSeconds > 0 && blockIndex < totalBlocks - 1
      ? block.restAfterSeconds
      : 0) + (hasBlockInterval && inBlockRest > 0 ? inBlockRest : 0);

  if (transitionRest > 0) {
    steps.push({
      blockIndex,
      blockId: block.id,
      roundIndex: -1,
      label: 'Rest',
      intervalKind: 'rest',
      baseSeconds: transitionRest,
      workSeconds: 0,
    });
  }
  return steps;
}
export function buildSetSideSegments(
  item: Pick<
    BlockItem,
    'exercise' | 'side_mode' | 'side_labels' | 'per_side_work_sec' | 'isUnilateral' | 'effortMode' | 'attributes'
  > & { id?: string },
  set: TrainingSet,
  options?: { roundLabel?: string; setIndex?: number; isIntervalTracking?: boolean; isUnilateralFallback?: boolean },
): { sideMode: SideMode; segments: TimerSegment[]; totalWorkSec: number; totalRestSec: number; totalSec: number } {
  const baseWork = Math.max(0, set.workIntervalSec ?? set.workSeconds ?? 0);
  const rest = Math.max(0, set.restIntervalSec ?? 0);
  const interval = Math.max(0, set.intervalSec ?? set.interval ?? 0);
  const sideMode = resolveSideMode(item, set, {
    ...(options?.isIntervalTracking !== undefined ? { isIntervalTracking: options.isIntervalTracking } : {}),
    ...(options?.isUnilateralFallback !== undefined ? { isUnilateralFallback: options.isUnilateralFallback } : {}),
  });
  const perSideWork = set.per_side_work_sec ?? item.per_side_work_sec ?? null;
  const sideWorkList = resolveSideWorkSeconds(baseWork, sideMode, perSideWork);
  const sideIntervalList = resolveSideWorkSeconds(interval > 0 ? interval : baseWork, sideMode, perSideWork);
  const labels = resolveSideLabels(item, set);
  const meta = {
    ...(item.id ? { exerciseId: item.id } : {}),
    exerciseName: item.exercise,
    ...(options?.setIndex !== undefined ? { setIndex: options.setIndex } : {}),
  };
  const segments: TimerSegment[] = [];
  let totalWorkSec = 0;
  let totalRestSec = 0;

  if (sideMode === 'none') {
    const w = sideWorkList[0] ?? 0;
    const prefix = options?.roundLabel ? `${item.exercise} · ${options.roundLabel}` : item.exercise;
    if (w > 0 && rest > 0) {
      // Work/rest mode (split OFF): Work [workSec] -> Rest [restSec]
      segments.push({ label: prefix, phase: 'Work', seconds: w, ...meta });
      segments.push({ label: prefix, phase: 'Rest', seconds: rest, ...meta });
      totalWorkSec = w;
      totalRestSec = rest;
    } else if (interval > 0) {
      // Interval-only mode (split OFF): 1 segment of [duration]
      const dur = sideIntervalList[0] ?? interval;
      segments.push({ label: prefix, phase: 'Work', seconds: dur, ...meta });
      totalWorkSec = dur;
    } else if (w > 0) {
      segments.push({ label: prefix, phase: 'Work', seconds: w, ...meta });
      totalWorkSec = w;
    } else {
      return {
        sideMode,
        segments: [],
        totalWorkSec: 0,
        totalRestSec: 0,
        totalSec: DEFAULT_UNTIMED_SET_SECONDS,
      };
    }
    return { sideMode, segments, totalWorkSec, totalRestSec, totalSec: totalWorkSec + totalRestSec };
  }

  for (let i = 0; i < 2; i++) {
    const sideLabel = labels[i] ?? (i === 0 ? 'R' : 'L');
    const w = sideWorkList[i] ?? baseWork;
    const segLabel = `${item.exercise} — ${sideLabel}`;
    if (w > 0 && rest > 0) {
      // Work/rest mode (split ON): Side0 Work -> Rest -> Side1 Work -> Rest
      segments.push({ label: segLabel, phase: 'Work', seconds: w, sideLabel, ...meta });
      segments.push({ label: segLabel, phase: 'Rest', seconds: rest, sideLabel, ...meta });
      totalWorkSec += w;
      totalRestSec += rest;
    } else if (interval > 0) {
      // Interval-only mode (split ON): 2 segments (Side0 [dur], Side1 [dur])
      const dur = sideIntervalList[i] ?? interval;
      segments.push({ label: segLabel, phase: 'Work', seconds: dur, sideLabel, ...meta });
      totalWorkSec += dur;
    } else if (w > 0) {
      segments.push({ label: segLabel, phase: 'Work', seconds: w, sideLabel, ...meta });
      totalWorkSec += w;
    } else {
      segments.push({ label: segLabel, phase: 'Work', seconds: DEFAULT_UNTIMED_SET_SECONDS, sideLabel, ...meta });
      totalWorkSec += DEFAULT_UNTIMED_SET_SECONDS;
    }
  }
  return { sideMode, segments, totalWorkSec, totalRestSec, totalSec: totalWorkSec + totalRestSec };
}

export function computeExerciseDurationSec(
  item: Pick<BlockItem, 'exercise' | 'side_mode' | 'side_labels' | 'per_side_work_sec' | 'isUnilateral' | 'effortMode' | 'attributes' | 'sets'>,
  setOrIndex?: TrainingSet | number,
): number {
  if (typeof setOrIndex === 'object' && setOrIndex !== null) {
    return buildSetSideSegments(item, setOrIndex).totalSec;
  }
  if (typeof setOrIndex === 'number') {
    const set = item.sets[setOrIndex];
    return set ? buildSetSideSegments(item, set).totalSec : 0;
  }
  return item.sets.reduce((sum, set) => sum + buildSetSideSegments(item, set).totalSec, 0);
}

export type BlockDurationOptions = {
  isLastBlock?: boolean;
  excludeFinalRoundRest?: boolean;
};

function computeListBlockDurationSec(block: Block, options?: BlockDurationOptions): number {
  const isLastBlock = options?.isLastBlock !== false;
  const workItems = blockWorkItems(block);
  let total = 0;
  for (const item of workItems) {
    total += computeExerciseDurationSec(item);
  }
  if (block.timerEnabled !== false) {
    total += blockInBlockRestSeconds(block);
  }
  if (
    block.restAfterSeconds !== undefined &&
    block.restAfterSeconds !== null &&
    block.restAfterSeconds > 0 &&
    !isLastBlock &&
    !options?.excludeFinalRoundRest
  ) {
    total += block.restAfterSeconds;
  }
  return total;
}

export function computeBlockDurationSec(block: Block, options?: BlockDurationOptions): number {
  const isLastBlock = options?.isLastBlock !== false;
  if (isRestBlock(block)) {
    return Math.max(5, block.restSeconds ?? 60);
  }
  if (isListBlock(block)) {
    return computeListBlockDurationSec(block, options);
  }
  const totalBlocks = isLastBlock ? 1 : 2;
  const steps = buildBlockSteps(block, 0, totalBlocks);
  const effectiveSteps = options?.excludeFinalRoundRest
    ? steps.filter((s, idx) => !(idx === steps.length - 1 && s.intervalKind === 'rest'))
    : steps;
  return effectiveSteps.reduce((total, step) => total + stepDurationSeconds(step), 0);
}

export function computeWorkoutDurationSec(
  workout: Workout,
  options?: { excludeFinalRoundRest?: boolean },
): number {
  return workout.blocks.reduce(
    (total, block, idx) =>
      total +
      computeBlockDurationSec(block, {
        isLastBlock: idx === workout.blocks.length - 1,
        ...(options?.excludeFinalRoundRest !== undefined
          ? { excludeFinalRoundRest: options.excludeFinalRoundRest }
          : {}),
      }),
    0,
  );
}

export function computeOutsideBlockRestSec(workout: Workout): number {
  return workout.blocks.reduce((total, block, idx) => {
    if (isRestBlock(block)) {
      return total + Math.max(5, block.restSeconds ?? 60);
    }
    const isLast = idx === workout.blocks.length - 1;
    const transition =
      !isLast && block.restAfterSeconds && block.restAfterSeconds > 0
        ? block.restAfterSeconds
        : 0;
    return total + transition;
  }, 0);
}

export function estimateBlockSeconds(block: Block, options?: BlockDurationOptions): number {
  return computeBlockDurationSec(block, options);
}
export function estimateWorkoutSeconds(workout: Workout): number {
  return computeWorkoutDurationSec(workout);
}
export function formatProjectedDuration(seconds: number): string {
  return `Est. ${sessionClock(seconds)}`;
}
export type SessionTimerState = {
  startedAt: number;
  phaseStartedAt: number;
  pausedAt: number | null;
  phasePausedMs: number;
  addedSeconds: number;
  sessionAddedSeconds?: number;
  segmentAddedSeconds?: Record<number, number>;
  workAddedSeconds?: number;
  cursor: number;
  endedAt: number | null;
};

export function computeSessionCountdown(
  plannedSeconds: number,
  state: Pick<SessionTimerState, 'sessionAddedSeconds'> | undefined,
  elapsedTotalSec: number,
): {
  targetSeconds: number;
  remainingSeconds: number;
  overtimeSeconds: number;
  isOvertime: boolean;
} {
  const safePlanned = Number.isFinite(plannedSeconds) && plannedSeconds > 0 ? plannedSeconds : 0;
  const sessionAdded = Math.max(0, state?.sessionAddedSeconds ?? 0);
  const targetSeconds = safePlanned + sessionAdded;
  const rawDiff = targetSeconds - Math.max(0, elapsedTotalSec);
  const remainingSeconds = Math.max(0, rawDiff);
  const overtimeSeconds = Math.max(0, -rawDiff);
  const isOvertime = targetSeconds > 0 && overtimeSeconds > 0;
  return { targetSeconds, remainingSeconds, overtimeSeconds, isOvertime };
}
export function sessionSteps(workout: Workout): SessionStep[] {
  const steps: SessionStep[] = [];
  workout.blocks.forEach((block, blockIndex) => {
    buildBlockSteps(block, blockIndex, workout.blocks.length).forEach(step => {
      steps.push({ index: steps.length, ...step });
    });
  });
  return steps;
}
export function firstIncompleteStepIndex(workout: Workout): number {
  const steps = sessionSteps(workout);
  const found = steps.findIndex(step => {
    if (step.intervalKind === 'rest' || step.roundIndex < 0) return false;
    const block = workout.blocks[step.blockIndex];
    if (!block || isRestBlock(block)) return false;
    if (step.exerciseId) {
      const targetItem = blockWorkItems(block).find(item => item.id === step.exerciseId);
      const targetSet = targetItem?.sets[step.setIndex ?? step.roundIndex];
      return targetSet ? !targetSet.done : false;
    }
    return blockWorkItems(block).some(item => {
      const set = item.sets[step.roundIndex];
      return set ? !set.done : false;
    });
  });
  return found === -1 ? steps.length : found;
}
export function buildIntervalQueue(workout: Workout): TimerSegment[] {
  const queue: TimerSegment[] = [];
  workout.blocks.forEach((block, blockIdx) => {
    if (isRestBlock(block)) {
      queue.push({
        label: block.title?.trim() || 'Rest',
        phase: 'Rest',
        seconds: Math.max(5, block.restSeconds ?? 60),
      });
      return;
    }
    const workItems = blockWorkItems(block);
    const isList = isListBlock(block);
    const inBlockRest = block.timerEnabled === false ? 0 : blockInBlockRestSeconds(block);

    if (isList) {
      for (const item of blockItems(block)) {
        if (isRestBlockItem(item)) {
          if (block.timerEnabled !== false) {
            const restSec = Math.max(0, item.restSeconds ?? 30);
            if (restSec > 0) {
              queue.push({ label: 'Rest', phase: 'Rest', seconds: restSec });
            }
          }
          continue;
        }
        item.sets.forEach((set, sIdx) => {
          const built = buildSetSideSegments(item, set, { roundLabel: `Set ${sIdx + 1}`, setIndex: sIdx });
          if (built.segments.length > 0) queue.push(...built.segments);
        });
      }
    } else {
      const roundCount = Math.max(0, ...workItems.map((it) => it.sets.length));
      for (let r = 0; r < roundCount; r++) {
        for (const item of workItems) {
          const set = item.sets[r];
          if (!set) continue;
          const built = buildSetSideSegments(item, set, { roundLabel: `Round ${r + 1}`, setIndex: r });
          if (built.segments.length > 0) queue.push(...built.segments);
        }
        if (inBlockRest > 0) {
          queue.push({ label: 'Rest', phase: 'Rest', seconds: inBlockRest });
        }
      }
    }

    if (
      block.restAfterSeconds &&
      block.restAfterSeconds > 0 &&
      blockIdx < workout.blocks.length - 1
    ) {
      queue.push({ label: 'Rest', phase: 'Rest', seconds: block.restAfterSeconds });
    }
  });
  return queue;
}
export function timerSegments(workout: Workout): TimerSegment[] {
  return buildIntervalQueue(workout);
}
export function startTimer(now: number, initialCursor = 0): SessionTimerState {
  return {
    startedAt: now,
    phaseStartedAt: now,
    pausedAt: null,
    phasePausedMs: 0,
    addedSeconds: 0,
    sessionAddedSeconds: 0,
    cursor: initialCursor,
    endedAt: null,
  };
}
export function timerElapsed(state: SessionTimerState, now: number) {
  return { total: Math.max(0, ((state.endedAt ?? now) - state.startedAt) / 1000), phase: Math.max(0, ((state.pausedAt ?? state.endedAt ?? now) - state.phaseStartedAt - state.phasePausedMs) / 1000) };
}
export function timerPausedSeconds(state: SessionTimerState, now: number): number {
  const activePauseMs = state.pausedAt !== null ? Math.max(0, (state.endedAt ?? now) - state.pausedAt) : 0;
  return Math.max(0, (state.phasePausedMs + activePauseMs) / 1000);
}
export function toggleTimerPause(state: SessionTimerState, now: number): SessionTimerState {
  if (state.endedAt !== null) return state;
  return state.pausedAt === null ? { ...state, pausedAt: now } : { ...state, phasePausedMs: state.phasePausedMs + now - state.pausedAt, pausedAt: null };
}
export function snapshotSessionTimer(state: SessionTimerState, now: number): SavedTimerSnapshot {
  const effectiveEnd = state.endedAt ?? now;
  const totalElapsedMs = Math.max(0, effectiveEnd - state.startedAt);
  const phaseEnd = state.pausedAt ?? effectiveEnd;
  const phaseElapsedMs = Math.max(0, phaseEnd - state.phaseStartedAt - state.phasePausedMs);
  const activePauseMs = state.pausedAt !== null ? Math.max(0, effectiveEnd - state.pausedAt) : 0;
  const sessionAddedSeconds = Math.max(0, state.sessionAddedSeconds ?? 0);
  const workAddedSeconds = Math.max(0, state.workAddedSeconds ?? 0);
  return {
    totalElapsedMs,
    phaseElapsedMs,
    phasePausedMs: Math.max(0, state.phasePausedMs + activePauseMs),
    addedSeconds: Math.max(0, state.addedSeconds),
    ...(sessionAddedSeconds > 0 ? { sessionAddedSeconds } : {}),
    ...(state.segmentAddedSeconds && Object.keys(state.segmentAddedSeconds).length > 0
      ? { segmentAddedSeconds: { ...state.segmentAddedSeconds } }
      : {}),
    ...(workAddedSeconds > 0 ? { workAddedSeconds } : {}),
    cursor: state.cursor,
  };
}
export function restoreSessionTimer(snapshot: SavedTimerSnapshot, now: number, paused = false): SessionTimerState {
  const totalElapsedMs = Math.max(0, snapshot.totalElapsedMs);
  const phaseElapsedMs = Math.max(0, snapshot.phaseElapsedMs);
  const phasePausedMs = Math.max(0, snapshot.phasePausedMs);
  const sessionAddedSeconds = Math.max(0, snapshot.sessionAddedSeconds ?? 0);
  const workAddedSeconds = Math.max(0, snapshot.workAddedSeconds ?? 0);
  return {
    startedAt: now - totalElapsedMs,
    phaseStartedAt: now - phaseElapsedMs - phasePausedMs,
    pausedAt: paused ? now : null,
    phasePausedMs,
    addedSeconds: Math.max(0, snapshot.addedSeconds),
    sessionAddedSeconds,
    ...(snapshot.segmentAddedSeconds && Object.keys(snapshot.segmentAddedSeconds).length > 0
      ? { segmentAddedSeconds: { ...snapshot.segmentAddedSeconds } }
      : {}),
    ...(workAddedSeconds > 0 ? { workAddedSeconds } : {}),
    cursor: snapshot.cursor,
    endedAt: null,
  };
}
export function addIntervalSeconds(
  state: SessionTimerState,
  seconds = 30,
  options?: { step?: SessionStep | undefined; now?: number | undefined },
): SessionTimerState {
  if (state.endedAt !== null || !Number.isFinite(seconds) || seconds <= 0) return state;
  const nextAdded = state.addedSeconds + seconds;
  const nextSessionAdded = (state.sessionAddedSeconds ?? 0) + seconds;
  const step = options?.step;
  const now = options?.now;
  let nextSegmentAdded = state.segmentAddedSeconds;
  let nextWorkAdded = state.workAddedSeconds;

  if (step && now !== undefined) {
    const phaseElapsed = timerElapsed(state, now).phase;
    if (step.sideSegments && step.sideSegments.length > 0) {
      const active = getActiveSideSegment(
        step.sideSegments,
        phaseElapsed,
        state.addedSeconds,
        state.segmentAddedSeconds,
      );
      if (active) {
        nextSegmentAdded = {
          ...(state.segmentAddedSeconds ?? {}),
          [active.index]: (state.segmentAddedSeconds?.[active.index] ?? 0) + seconds,
        };
      }
    } else if (step.timerMode === 'work_rest' && step.workSeconds > 0) {
      const effectiveWork = step.workSeconds + (state.workAddedSeconds ?? 0);
      if (phaseElapsed < effectiveWork) {
        nextWorkAdded = (state.workAddedSeconds ?? 0) + seconds;
      }
    }
  }

  return {
    ...state,
    addedSeconds: nextAdded,
    sessionAddedSeconds: nextSessionAdded,
    ...(nextSegmentAdded !== undefined ? { segmentAddedSeconds: nextSegmentAdded } : {}),
    ...(nextWorkAdded !== undefined ? { workAddedSeconds: nextWorkAdded } : {}),
  };
}
export function stepTargetSeconds(step: SessionStep | undefined, state: SessionTimerState): number {
  if (!step || step.intervalKind === 'none' || step.timerMode === 'off') return 0;
  return Math.max(0, step.baseSeconds + state.addedSeconds);
}
export function buildStepRestRecord(step: SessionStep, state: SessionTimerState, now: number): StepRestRecord {
  const pausedSeconds = Math.round(timerPausedSeconds(state, now) * 10) / 10;
  const isManual = step.intervalKind === 'none' || step.timerMode === 'off';
  const addedSeconds = isManual ? 0 : Math.max(0, state.addedSeconds);
  const baseRest = isManual
    ? 0
    : step.timerMode === 'work_rest'
      ? (step.restIntervalSec ?? Math.max(0, step.baseSeconds - step.workSeconds))
      : step.baseSeconds;
  const actualRestSeconds = Math.round((baseRest + pausedSeconds + addedSeconds) * 10) / 10;
  return { step, baseSeconds: baseRest, pausedSeconds, addedSeconds, actualRestSeconds };
}
export function nextTimerSegment(state: SessionTimerState, now: number): SessionTimerState {
  const { segmentAddedSeconds: _seg, workAddedSeconds: _work, ...rest } = state;
  return { ...rest, cursor: state.cursor + 1, phaseStartedAt: now, phasePausedMs: 0, addedSeconds: 0, pausedAt: state.pausedAt === null ? null : now };
}
export function resetTimerPhase(state: SessionTimerState, now: number): SessionTimerState {
  if (state.endedAt !== null) return state;
  const { segmentAddedSeconds: _seg, workAddedSeconds: _work, ...rest } = state;
  return {
    ...rest,
    phaseStartedAt: now,
    phasePausedMs: 0,
    addedSeconds: 0,
    pausedAt: state.pausedAt === null ? null : now,
  };
}
export function advanceSessionStep(state: SessionTimerState, steps: SessionStep[], now: number): { state: SessionTimerState; completedStep: StepRestRecord | null } {
  if (state.endedAt !== null) return { state, completedStep: null };
  const step = steps[state.cursor];
  if (!step) return { state, completedStep: null };
  const completedStep = buildStepRestRecord(step, state, now);
  const { segmentAddedSeconds: _seg, workAddedSeconds: _work, ...rest } = state;
  const nextState: SessionTimerState = {
    ...rest,
    cursor: state.cursor + 1,
    phaseStartedAt: now,
    phasePausedMs: 0,
    addedSeconds: 0,
    pausedAt: null,
  };
  return { state: nextState, completedStep };
}
export function advanceSideSubStepOrStep(
  state: SessionTimerState,
  steps: SessionStep[],
  now: number,
): { state: SessionTimerState; completedStep: StepRestRecord | null; advancedSubStep: boolean } {
  if (state.endedAt !== null) return { state, completedStep: null, advancedSubStep: false };
  const step = steps[state.cursor];
  if (!step) return { state, completedStep: null, advancedSubStep: false };
  const sideSegments = step.sideSegments;
  if (
    sideSegments &&
    sideSegments.length > 1 &&
    step.intervalKind !== 'none' &&
    step.timerMode !== 'off'
  ) {
    const active = getActiveSideSegment(
      sideSegments,
      timerElapsed(state, now).phase,
      state.addedSeconds,
      state.segmentAddedSeconds,
    );
    if (active && active.index < sideSegments.length - 1) {
      const nextOffsetMs = (active.offsetSec + active.effectiveSeconds) * 1000;
      const nextState: SessionTimerState = {
        ...state,
        phaseStartedAt: now - nextOffsetMs - state.phasePausedMs,
        pausedAt: null,
      };
      return { state: nextState, completedStep: null, advancedSubStep: true };
    }
  }
  const res = advanceSessionStep(state, steps, now);
  return { ...res, advancedSubStep: false };
}
export function tickTimer(state: SessionTimerState, segments: TimerSegment[], now: number): SessionTimerState {
  if (state.pausedAt !== null || state.endedAt !== null) return state;
  let next = state;
  for (let i = 0; i < segments.length; i++) {
    const segment = segments[next.cursor];
    if (!segment || segment.seconds === 0 || timerElapsed(next, now).phase < segment.seconds) break;
    const boundary = next.phaseStartedAt + next.phasePausedMs + segment.seconds * 1000;
    next = nextTimerSegment(next, boundary);
  }
  return next;
}
export function tickSessionTimer(state: SessionTimerState, steps: SessionStep[], now: number): { state: SessionTimerState; expired: StepRestRecord[] } {
  if (state.pausedAt !== null || state.endedAt !== null) return { state, expired: [] };
  let next = state;
  const expired: StepRestRecord[] = [];
  for (let i = 0; i < steps.length; i++) {
    const step = steps[next.cursor];
    if (!step || step.intervalKind === 'none' || step.timerMode === 'off') break;
    const target = stepTargetSeconds(step, next);
    if (target <= 0 || timerElapsed(next, now).phase < target) break;
    const boundary = next.phaseStartedAt + next.phasePausedMs + target * 1000;
    expired.push(buildStepRestRecord(step, next, boundary));
    const { segmentAddedSeconds: _seg, workAddedSeconds: _work, ...rest } = next;
    next = {
      ...rest,
      cursor: next.cursor + 1,
      phaseStartedAt: boundary,
      phasePausedMs: 0,
      addedSeconds: 0,
      pausedAt: null,
    };
  }
  return { state: next, expired };
}
export function applyCompletedStepToWorkout<T extends Workout>(workout: T, record: StepRestRecord, athlete: Athlete | undefined): T {
  if (record.step.intervalKind === 'rest' || record.step.roundIndex < 0) return workout;
  const next = structuredClone(workout);
  const block = next.blocks[record.step.blockIndex];
  if (!block || isRestBlock(block)) return next;
  const targetExerciseId = record.step.exerciseId;
  const targetSetIndex = record.step.setIndex ?? record.step.roundIndex;
  blockWorkItems(block).forEach(item => {
    if (targetExerciseId && item.id !== targetExerciseId) return;
    const set = item.sets[targetSetIndex];
    if (!set) return;
    if (!set.done) {
      set.done = true;
      const effectivePercent = set.percent !== undefined ? set.percent : item.percent;
      if (set.weight === null && effectivePercent !== null && athlete) {
        const computed = workingWeight(effectivePercent, exerciseMax(athlete.maxes, item.exercise), athlete.roundingIncrement);
        set.weight = computed;
        set.weightSource = computed !== null ? '1rm' : null;
      }
    }
    set.pausedSeconds = record.pausedSeconds;
    set.addedSeconds = record.addedSeconds;
    set.actualRestSeconds = record.actualRestSeconds;
  });
  return next;
}
export function endWorkoutSession<T extends Scheduled>(workout: T, timer: SessionTimerState | undefined, now: number): { workout: T; timer: SessionTimerState | undefined } {
  const next = structuredClone(workout);
  const endedTimer = timer ? { ...timer, endedAt: timer.endedAt ?? now } : undefined;
  const totalSeconds = endedTimer ? Math.floor(timerElapsed(endedTimer, now).total) : (next.sessionSeconds ?? 0);
  next.completed = true;
  next.completedAt = workout.completed && workout.completedAt ? workout.completedAt : format(new Date(now), "yyyy-MM-dd'T'HH:mm:ssXXX");
  next.status = 'completed';
  next.sessionSeconds = totalSeconds;
  next.savedTimer = null;
  return { workout: next, timer: endedTimer };
}
export function discardWorkoutSession<T extends Scheduled>(workout: T, timer: SessionTimerState | undefined, now: number): T {
  const next = structuredClone(workout);
  const savedTimer = timer ? snapshotSessionTimer(timer, now) : (next.savedTimer ?? null);
  const totalSeconds = timer ? Math.floor(timerElapsed(timer, now).total) : (next.sessionSeconds ?? 0);
  next.completed = false;
  next.completedAt = null;
  next.status = 'in_progress';
  next.sessionSeconds = totalSeconds;
  next.savedTimer = savedTimer;
  return next;
}
export function resetWorkoutProgress<T extends Scheduled>(workout: T): T {
  const next = structuredClone(workout);
  next.completed = false;
  next.completedAt = null;
  next.status = 'not_started';
  delete next.sessionSeconds;
  next.savedTimer = null;
  next.blocks.forEach(block => {
    blockWorkItems(block).forEach(item => {
      item.sets.forEach(set => {
        set.done = false;
        delete set.actualRestSeconds;
        delete set.pausedSeconds;
        delete set.addedSeconds;
      });
    });
  });
  return next;
}