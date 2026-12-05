import { blockDisplayName, blockItems, exerciseMax, workingWeight, type Athlete, type Workout } from './training';
export type TimerSegment = { label: string; phase: 'Work' | 'Rest'; seconds: number };
export type IntervalKind = 'block' | 'exercise' | 'rest' | 'none';
export type SessionStep = {
  index: number;
  blockIndex: number;
  blockId: string;
  roundIndex: number;
  label: string;
  intervalKind: IntervalKind;
  baseSeconds: number;
  workSeconds: number;
};
export type StepRestRecord = {
  step: SessionStep;
  baseSeconds: number;
  pausedSeconds: number;
  addedSeconds: number;
  actualRestSeconds: number;
};
const DEFAULT_UNTIMED_SET_SECONDS = 90;
export function sessionClock(seconds: number): string {
  const whole = Math.max(0, Math.floor(seconds));
  const hours = Math.floor(whole / 3600);
  const mins = Math.floor((whole % 3600) / 60);
  const secs = whole % 60;
  if (hours > 0) return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}
export function estimateWorkoutSeconds(workout: Workout): number {
  return sessionSteps(workout).reduce((total, step) => {
    if (step.intervalKind === 'block' || step.intervalKind === 'rest') return total + Math.max(0, step.baseSeconds);
    if (step.intervalKind === 'exercise') return total + Math.max(0, step.workSeconds) + Math.max(0, step.baseSeconds);
    return total + (step.workSeconds > 0 ? step.workSeconds : DEFAULT_UNTIMED_SET_SECONDS);
  }, 0);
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
  cursor: number;
  endedAt: number | null;
};
export function sessionSteps(workout: Workout): SessionStep[] {
  const steps: SessionStep[] = [];
  workout.blocks.forEach((block, blockIndex) => {
    const hasBlockInterval = block.roundInterval !== undefined && block.roundInterval !== null && block.roundInterval > 0;
    const isCircuit = (block.subExercises?.length ?? 0) > 0;
    const displayName = blockDisplayName(block);
    block.sets.forEach((set, roundIndex) => {
      const intervalKind: IntervalKind = hasBlockInterval
        ? 'block'
        : (!isCircuit && set.interval > 0 ? 'exercise' : 'none');
      const baseSeconds = hasBlockInterval
        ? (block.roundInterval ?? 0)
        : (!isCircuit && set.interval > 0 ? set.interval : 0);
      const label = isCircuit || hasBlockInterval
        ? `${displayName} · Round ${roundIndex + 1}`
        : `${block.exercise} · Set ${roundIndex + 1}`;
      steps.push({
        index: steps.length,
        blockIndex,
        blockId: block.id,
        roundIndex,
        label,
        intervalKind,
        baseSeconds,
        workSeconds: Math.max(0, set.workSeconds),
      });
    });
    if (block.restAfterSeconds !== undefined && block.restAfterSeconds !== null && block.restAfterSeconds > 0 && blockIndex < workout.blocks.length - 1) {
      steps.push({
        index: steps.length,
        blockIndex,
        blockId: block.id,
        roundIndex: -1,
        label: 'Rest',
        intervalKind: 'rest',
        baseSeconds: block.restAfterSeconds,
        workSeconds: 0,
      });
    }
  });
  return steps;
}
export function firstIncompleteStepIndex(workout: Workout): number {
  const steps = sessionSteps(workout);
  const found = steps.findIndex(step => {
    if (step.intervalKind === 'rest' || step.roundIndex < 0) return false;
    const block = workout.blocks[step.blockIndex];
    if (!block) return false;
    return blockItems(block).some(item => {
      const set = item.sets[step.roundIndex];
      return set ? !set.done : false;
    });
  });
  return found === -1 ? steps.length : found;
}
export function timerSegments(workout: Workout): TimerSegment[] {
  return workout.blocks.flatMap(block => block.sets.flatMap((set, i) => [
    { label: `${block.exercise} · Set ${i + 1}`, phase: 'Work' as const, seconds: Math.max(0, set.workSeconds) },
    ...(set.interval > 0 ? [{ label: `${block.exercise} · Set ${i + 1}`, phase: 'Rest' as const, seconds: set.interval }] : []),
  ]));
}
export function startTimer(now: number, initialCursor = 0): SessionTimerState {
  return { startedAt: now, phaseStartedAt: now, pausedAt: null, phasePausedMs: 0, addedSeconds: 0, cursor: initialCursor, endedAt: null };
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
export function addIntervalSeconds(state: SessionTimerState, seconds = 30): SessionTimerState {
  if (state.endedAt !== null || !Number.isFinite(seconds) || seconds <= 0) return state;
  return { ...state, addedSeconds: state.addedSeconds + seconds };
}
export function stepTargetSeconds(step: SessionStep | undefined, state: SessionTimerState): number {
  if (!step || step.intervalKind === 'none') return 0;
  return Math.max(0, step.baseSeconds + state.addedSeconds);
}
export function buildStepRestRecord(step: SessionStep, state: SessionTimerState, now: number): StepRestRecord {
  const pausedSeconds = Math.round(timerPausedSeconds(state, now) * 10) / 10;
  const addedSeconds = step.intervalKind === 'none' ? 0 : Math.max(0, state.addedSeconds);
  const actualRestSeconds = Math.round((step.baseSeconds + pausedSeconds + addedSeconds) * 10) / 10;
  return { step, baseSeconds: step.baseSeconds, pausedSeconds, addedSeconds, actualRestSeconds };
}
export function nextTimerSegment(state: SessionTimerState, now: number): SessionTimerState {
  return { ...state, cursor: state.cursor + 1, phaseStartedAt: now, phasePausedMs: 0, addedSeconds: 0, pausedAt: state.pausedAt === null ? null : now };
}
export function advanceSessionStep(state: SessionTimerState, steps: SessionStep[], now: number): { state: SessionTimerState; completedStep: StepRestRecord | null } {
  if (state.endedAt !== null) return { state, completedStep: null };
  const step = steps[state.cursor];
  if (!step) return { state, completedStep: null };
  const completedStep = buildStepRestRecord(step, state, now);
  const nextState: SessionTimerState = {
    ...state,
    cursor: state.cursor + 1,
    phaseStartedAt: now,
    phasePausedMs: 0,
    addedSeconds: 0,
    pausedAt: null,
  };
  return { state: nextState, completedStep };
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
    if (!step || step.intervalKind === 'none') break;
    const target = stepTargetSeconds(step, next);
    if (target <= 0 || timerElapsed(next, now).phase < target) break;
    const boundary = next.phaseStartedAt + next.phasePausedMs + target * 1000;
    expired.push(buildStepRestRecord(step, next, boundary));
    next = {
      ...next,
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
  if (!block) return next;
  blockItems(block).forEach(item => {
    const set = item.sets[record.step.roundIndex];
    if (!set) return;
    if (!set.done) {
      set.done = true;
      if (set.weight === null && item.percent !== null && athlete) {
        const computed = workingWeight(item.percent, exerciseMax(athlete.maxes, item.exercise), athlete.roundingIncrement);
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