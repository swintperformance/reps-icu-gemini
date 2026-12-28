import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, CheckCheck, Pause, Play, RotateCcw } from 'lucide-react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { useTraining } from './training-context';
import {
  addIntervalSeconds,
  advanceSideSubStepOrStep,
  computeSessionCountdown,
  computeWorkoutDurationSec,
  firstIncompleteStepIndex,
  formatCountUpClock,
  getActiveSideSegment,
  resolveEarlyScrollTargetId,
  sessionClock,
  startTimer,
  stepTargetSeconds,
  tickSessionTimer,
  timerElapsed,
  timerPausedSeconds,
  toggleTimerPause,
  type SessionStep,
  type StepRestRecord,
} from '@/lib/session-timer';
import { isListBlock, type Scheduled } from '@/lib/training';

export { sessionClock };

export function clock(seconds: number) {
  const whole = Math.max(0, Math.floor(seconds));
  return `${Math.floor(whole / 3600).toString().padStart(2, '0')}:${Math.floor(whole / 60 % 60).toString().padStart(2, '0')}:${(whole % 60).toString().padStart(2, '0')}`;
}

export function shortClock(seconds: number) {
  const whole = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function paddedShortClock(seconds: number) {
  const whole = Math.max(0, Math.ceil(seconds));
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
}

type SessionTimerProps = {
  workout: Scheduled;
  steps: SessionStep[];
  activeStep: SessionStep | undefined;
  onCompleteSteps: (records: StepRestRecord[]) => void;
  onEndWorkout?: () => void;
  onDiscardWorkout?: () => void;
  onEarlyScrollTarget?: (exerciseId: string | null) => void;
};

export function SessionTimer({
  workout,
  steps,
  activeStep,
  onCompleteSteps,
  onEndWorkout,
  onDiscardWorkout,
  onEarlyScrollTarget,
}: SessionTimerProps) {
  const t = useTraining();
  const [now, setNow] = useState<number | null>(null);
  const [confirmAction, setConfirmAction] = useState<'end' | 'discard' | null>(null);
  const state = t.timers[workout.id];
  const stepsRef = useRef(steps);
  const stateRef = useRef(state);
  const onCompleteRef = useRef(onCompleteSteps);
  const onEarlyScrollRef = useRef(onEarlyScrollTarget);
  const lastEarlyScrollKeyRef = useRef<string | null>(null);
  stepsRef.current = steps;
  stateRef.current = state;
  onCompleteRef.current = onCompleteSteps;
  onEarlyScrollRef.current = onEarlyScrollTarget;

  // Auto-start the continuous session clock when an uncompleted workout opens.
  useEffect(() => {
    if (workout.completed || state || !steps.length) return;
    const initialCursor = firstIncompleteStepIndex(workout);
    t.setTimers(prev => (prev[workout.id] ? prev : { ...prev, [workout.id]: startTimer(Date.now(), initialCursor) }));
  }, [workout, state, steps.length, t.setTimers]);

  useEffect(() => {
    const update = () => {
      const time = Date.now();
      setNow(time);
      const current = stateRef.current;
      if (!current) return;
      const { state: next, expired } = tickSessionTimer(current, stepsRef.current, time);
      if (next !== current) {
        stateRef.current = next;
        t.setTimers(prev => ({ ...prev, [workout.id]: next }));
      }
      if (expired.length > 0) {
        onCompleteRef.current(expired);
      }
    };
    update();
    const interval = setInterval(update, 250);
    return () => clearInterval(interval);
  }, [workout.id, t.setTimers]);

  const plannedWorkoutSec = useMemo(() => computeWorkoutDurationSec(workout), [workout]);
  const elapsed = state && now !== null ? timerElapsed(state, now) : { total: workout.sessionSeconds ?? 0, phase: 0 };
  const sessionCountdown = computeSessionCountdown(plannedWorkoutSec, state, elapsed.total);
  const pausedSec = state && now !== null ? timerPausedSeconds(state, now) : 0;
  const addedSec = state?.addedSeconds ?? 0;
  const workAddedSec = state?.workAddedSeconds ?? 0;
  const isFinished = workout.completed || (state !== undefined && state.endedAt !== null);
  const activeBlock = activeStep ? workout.blocks[activeStep.blockIndex] : undefined;
  const isListActive = Boolean(activeBlock && isListBlock(activeBlock));
  const hasInterval = !isFinished && activeStep !== undefined && activeStep.intervalKind !== 'none' && activeStep.timerMode !== 'off';
  const isCountUp = !isFinished && activeStep !== undefined && !hasInterval;
  const isPaused = !isFinished && state !== undefined && state.pausedAt !== null;
  const targetSec = state ? stepTargetSeconds(activeStep, state) : (activeStep?.baseSeconds ?? 0);
  const sideSegments = activeStep?.sideSegments;
  const activeSideInfo = hasInterval
    ? getActiveSideSegment(sideSegments, elapsed.phase, addedSec, state?.segmentAddedSeconds)
    : null;
  const sideBadgeText = (() => {
    const raw = activeSideInfo?.segment.sideLabel?.trim();
    if (!raw) return null;
    if (/^r$/i.test(raw)) return 'Right';
    if (/^l$/i.test(raw)) return 'Left';
    return raw;
  })();
  const isWorkRestStep =
    hasInterval &&
    activeStep !== undefined &&
    activeStep.timerMode === 'work_rest' &&
    activeStep.workSeconds > 0;
  const effectiveWorkSec = isWorkRestStep ? activeStep.workSeconds + workAddedSec : 0;
  const isWorkPhase = activeSideInfo
    ? activeSideInfo.segment.phase === 'Work'
    : isWorkRestStep && elapsed.phase < effectiveWorkSec;
  const remainingSec = activeSideInfo
    ? activeSideInfo.remainingSec
    : hasInterval
      ? isWorkPhase
        ? Math.max(0, effectiveWorkSec - elapsed.phase)
        : Math.max(0, targetSec - elapsed.phase)
      : 0;
  const displayRemainingSec = hasInterval ? Math.ceil(remainingSec) : 0;
  const isFinalCountdown =
    hasInterval &&
    !isPaused &&
    !isFinished &&
    displayRemainingSec >= 1 &&
    displayRemainingSec <= 3;
  const activeStepIdx = activeStep ? steps.indexOf(activeStep) : -1;
  const earlyScrollTargetId = isFinalCountdown
    ? resolveEarlyScrollTargetId(steps, activeStepIdx, activeSideInfo)
    : null;
  const earlyScrollKey =
    isFinalCountdown && earlyScrollTargetId
      ? `${activeStepIdx}:${activeSideInfo?.index ?? -1}:${earlyScrollTargetId}`
      : null;

  useEffect(() => {
    if (!earlyScrollKey || !earlyScrollTargetId) {
      if (lastEarlyScrollKeyRef.current !== null) {
        lastEarlyScrollKeyRef.current = null;
        onEarlyScrollRef.current?.(null);
      }
      return;
    }
    if (lastEarlyScrollKeyRef.current === earlyScrollKey) return;
    lastEarlyScrollKeyRef.current = earlyScrollKey;
    onEarlyScrollRef.current?.(earlyScrollTargetId);
  }, [earlyScrollKey, earlyScrollTargetId]);

  const handlePause = () => {
    if (isFinished) return;
    t.setTimers(prev => {
      const current = prev[workout.id];
      if (!current || current.endedAt !== null || current.pausedAt !== null) return prev;
      return { ...prev, [workout.id]: toggleTimerPause(current, Date.now()) };
    });
  };

  const handleResume = () => {
    setConfirmAction(null);
    t.setTimers(prev => {
      const current = prev[workout.id];
      if (!current || current.endedAt !== null || current.pausedAt === null) return prev;
      return { ...prev, [workout.id]: toggleTimerPause(current, Date.now()) };
    });
  };

  const handleAdd30 = () => {
    if (!hasInterval || isPaused) return;
    const current = stateRef.current;
    if (!current || current.endedAt !== null) return;
    const clickTime = Date.now();
    const next = addIntervalSeconds(current, 30, { step: activeStep, now: clickTime });
    stateRef.current = next;
    setNow(clickTime);
    t.setTimers(prev => {
      const latest = prev[workout.id];
      if (!latest || latest.endedAt !== null) return prev;
      return {
        ...prev,
        [workout.id]: addIntervalSeconds(latest, 30, { step: activeStep, now: clickTime }),
      };
    });
  };

  const handleNext = () => {
    if (isPaused) return;
    const current = stateRef.current;
    if (!current || current.endedAt !== null) return;
    const clickTime = Date.now();
    const { state: next, completedStep } = advanceSideSubStepOrStep(
      current,
      stepsRef.current,
      clickTime,
    );
    stateRef.current = next;
    setNow(clickTime);
    t.setTimers(prev => ({ ...prev, [workout.id]: next }));
    if (completedStep) {
      onCompleteRef.current([completedStep]);
    }
  };

  const phaseTitle = isFinished
    ? 'Finished'
    : !activeStep
      ? (isPaused ? 'Interval · Paused' : 'Complete')
      : isCountUp
        ? (isPaused ? 'Stopwatch · Paused' : 'Stopwatch')
        : activeSideInfo
          ? isPaused
            ? `${activeSideInfo.segment.phase} · Paused`
            : activeSideInfo.segment.phase
          : activeStep.intervalKind === 'rest'
            ? (isPaused ? 'Rest · Paused' : 'Rest')
            : isWorkRestStep
              ? isWorkPhase
                ? (isPaused ? 'Work · Paused' : 'Work')
                : (isPaused ? 'Rest · Paused' : 'Rest')
              : (isPaused ? 'Interval · Paused' : 'Interval');

  const rightClockText = hasInterval
    ? paddedShortClock(remainingSec)
    : isFinished
      ? 'Done'
      : activeStep
        ? formatCountUpClock(elapsed.phase)
        : 'Ready';
  const showInlineNext = isListActive && !isFinished && !isPaused && Boolean(activeStep);

  return (
    <section
      className={`session-timer${isListActive ? ' session-timer-list' : ''}`}
      aria-label="Session timer"
    >
      <div className="timer-readouts">
        <div className="timer-col">
          <span className="timer-label" data-testid="session-label">
            {sessionCountdown.isOvertime && !isFinished ? 'Session · Overtime' : 'Session'}
          </span>
          <strong className="timer-value" data-testid="session-total">
            {sessionClock(sessionCountdown.remainingSeconds)}
          </strong>
        </div>
        <div className="timer-col timer-col-right">
          <span className="timer-label" data-testid="interval-mode">{phaseTitle}</span>
          <div className="timer-right-inline" data-testid="timer-right-controls">
            {sideBadgeText && hasInterval && (
              <span
                className="timer-side-badge"
                data-testid="interval-side-badge"
                title={activeSideInfo?.segment.sideLabel}
              >
                {sideBadgeText}
              </span>
            )}
            <strong
              className={`timer-value${isFinalCountdown ? ' timer-countdown-final' : ''}`}
              data-testid="interval-clock"
              data-countdown-final={isFinalCountdown ? 'true' : undefined}
            >
              {rightClockText}
            </strong>
            {showInlineNext && (
              <Button
                variant="ghost"
                type="button"
                className="timer-next-inline"
                aria-label="Next step"
                onClick={handleNext}
              >
                Next
                <ChevronRight size={14} />
              </Button>
            )}
          </div>
        </div>
      </div>

      {!isFinished && isPaused && (
        <div className="pause-menu" role="region" aria-label="Paused workout menu" data-testid="pause-menu">
          <div className="pause-menu-status">
            <strong>Workout paused</strong>
            <span>Session timer keeps running · Interval frozen</span>
          </div>
          <div className="pause-menu-actions">
            <Button
              variant="ghost"
              type="button"
              className="timer-pill pause-menu-resume"
              aria-label="Resume"
              onClick={handleResume}
            >
              <Play size={15} fill="currentColor" />
              Resume
            </Button>
            <Button
              variant="ghost"
              type="button"
              className="timer-pill"
              aria-label="End"
              onClick={() => setConfirmAction('end')}
            >
              <CheckCheck size={15} />
              End
            </Button>
            <Button
              variant="ghost"
              type="button"
              className="timer-pill pause-menu-discard"
              aria-label="Discard"
              onClick={() => setConfirmAction('discard')}
            >
              <RotateCcw size={15} />
              Discard
            </Button>
          </div>
        </div>
      )}

      {!isFinished && !isPaused && (
        <div className="timer-controls">
          <Button
            variant="ghost"
            type="button"
            className="timer-pill"
            aria-label="Pause interval"
            onClick={handlePause}
          >
            <Pause size={15} fill="currentColor" />
            Pause
          </Button>
          {hasInterval && (
            <Button
              variant="ghost"
              type="button"
              className="timer-pill timer-pill-compact"
              aria-label="Add 30 seconds"
              onClick={handleAdd30}
            >
              +30s
            </Button>
          )}
          {!showInlineNext && activeStep && (
            <Button variant="ghost" type="button" className="timer-pill" aria-label="Next step" onClick={handleNext}>
              Next
              <ChevronRight size={16} />
            </Button>
          )}
        </div>
      )}

      {(activeSideInfo || ((hasInterval || isPaused) && (pausedSec >= 1 || addedSec > 0))) && (
        <div className="timer-subbar">
          <span className="truncate" data-testid="active-segment-label">
            {activeSideInfo
              ? `${activeSideInfo.segment.label}${sideSegments && sideSegments.length > 1 ? ` · ${activeSideInfo.index + 1}/${sideSegments.length}` : ''}`
              : (activeStep?.label ?? workout.name)}
          </span>
          {(pausedSec >= 1 || addedSec > 0) && (
            <span className="timer-meta" data-testid="interval-extra">
              {addedSec > 0 ? `+${addedSec}s added` : ''}
              {addedSec > 0 && pausedSec >= 1 ? ' · ' : ''}
              {pausedSec >= 1 ? `${Math.floor(pausedSec)}s paused` : ''}
            </span>
          )}
        </div>
      )}

      <AlertDialog open={confirmAction !== null} onOpenChange={open => { if (!open) setConfirmAction(null); }}>
        <AlertDialogContent className="z-[70] max-w-[360px] rounded-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction === 'end' ? 'End workout?' : 'Discard workout?'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction === 'end'
                ? 'Are you sure? Your workout is not yet complete.'
                : 'Are you sure? You will have the option to start over or resume from where you left off later.'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setConfirmAction(null)}>No</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                const action = confirmAction;
                setConfirmAction(null);
                if (action === 'end') onEndWorkout?.();
                else if (action === 'discard') onDiscardWorkout?.();
              }}
            >
              Yes
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}