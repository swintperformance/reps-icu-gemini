import { useEffect, useRef, useState } from 'react';
import { ChevronRight, Pause, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useTraining } from './training-context';
import {
  addIntervalSeconds,
  advanceSessionStep,
  firstIncompleteStepIndex,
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
import type { Scheduled } from '@/lib/training';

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
};

export function SessionTimer({ workout, steps, activeStep, onCompleteSteps }: SessionTimerProps) {
  const t = useTraining();
  const [now, setNow] = useState<number | null>(null);
  const state = t.timers[workout.id];
  const stepsRef = useRef(steps);
  const stateRef = useRef(state);
  const onCompleteRef = useRef(onCompleteSteps);
  stepsRef.current = steps;
  stateRef.current = state;
  onCompleteRef.current = onCompleteSteps;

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

  const elapsed = state && now !== null ? timerElapsed(state, now) : { total: workout.sessionSeconds ?? 0, phase: 0 };
  const pausedSec = state && now !== null ? timerPausedSeconds(state, now) : 0;
  const addedSec = state?.addedSeconds ?? 0;
  const isFinished = workout.completed || (state !== undefined && state.endedAt !== null);
  const hasInterval = !isFinished && activeStep !== undefined && activeStep.intervalKind !== 'none';
  const isPaused = hasInterval && state !== undefined && state.pausedAt !== null;
  const targetSec = state ? stepTargetSeconds(activeStep, state) : (activeStep?.baseSeconds ?? 0);
  const remainingSec = hasInterval ? Math.max(0, targetSec - elapsed.phase) : 0;

  const handlePauseToggle = () => {
    if (!hasInterval) return;
    t.setTimers(prev => {
      const current = prev[workout.id];
      if (!current || current.endedAt !== null) return prev;
      return { ...prev, [workout.id]: toggleTimerPause(current, Date.now()) };
    });
  };

  const handleAdd30 = () => {
    if (!hasInterval) return;
    t.setTimers(prev => {
      const current = prev[workout.id];
      if (!current || current.endedAt !== null) return prev;
      return { ...prev, [workout.id]: addIntervalSeconds(current, 30) };
    });
  };

  const handleNext = () => {
    const current = stateRef.current;
    if (!current || current.endedAt !== null) return;
    const { state: next, completedStep } = advanceSessionStep(current, stepsRef.current, Date.now());
    stateRef.current = next;
    t.setTimers(prev => ({ ...prev, [workout.id]: next }));
    if (completedStep) {
      onCompleteRef.current([completedStep]);
    }
  };

  const phaseTitle = isFinished
    ? 'Finished'
    : !activeStep
      ? 'Complete'
      : activeStep.intervalKind === 'rest'
        ? (isPaused ? 'Rest · Paused' : 'Rest')
        : hasInterval
          ? (isPaused ? 'Interval · Paused' : 'Interval')
          : 'Interval';

  return (
    <section className="session-timer" aria-label="Session timer">
      <div className="timer-readouts">
        <div className="timer-col">
          <span className="timer-label">Session</span>
          <strong className="timer-value" data-testid="session-total">{sessionClock(elapsed.total)}</strong>
        </div>
        <div className="timer-col timer-col-right">
          <span className="timer-label" data-testid="interval-mode">{phaseTitle}</span>
          <strong className="timer-value" data-testid="interval-clock">
            {hasInterval ? paddedShortClock(remainingSec) : isFinished ? 'Done' : activeStep ? 'Open' : 'Ready'}
          </strong>
        </div>
      </div>

      {!isFinished && activeStep && (
        <div className="timer-controls">
          {hasInterval && (
            <>
              <Button variant="ghost"
                type="button"
                className={`timer-pill ${isPaused ? 'timer-pill-paused' : ''}`}
                aria-label={isPaused ? 'Resume interval' : 'Pause interval'}
                onClick={handlePauseToggle}
              >
                {isPaused ? <Play size={15} fill="currentColor" /> : <Pause size={15} fill="currentColor" />}
                {isPaused ? 'Resume' : 'Pause'}
              </Button>
              <Button variant="ghost"
                type="button"
                className="timer-pill timer-pill-compact"
                aria-label="Add 30 seconds"
                onClick={handleAdd30}
              >
                +30s
              </Button>
            </>
          )}
          <Button variant="ghost" type="button" className="timer-pill" aria-label="Next step" onClick={handleNext}>
            Next
            <ChevronRight size={16} />
          </Button>
        </div>
      )}

      {hasInterval && (pausedSec >= 1 || addedSec > 0) && (
        <div className="timer-subbar">
          <span className="truncate">{activeStep?.label}</span>
          <span className="timer-meta" data-testid="interval-extra">
            {addedSec > 0 ? `+${addedSec}s added` : ''}
            {addedSec > 0 && pausedSec >= 1 ? ' · ' : ''}
            {pausedSec >= 1 ? `${Math.floor(pausedSec)}s paused` : ''}
          </span>
        </div>
      )}
    </section>
  );
}