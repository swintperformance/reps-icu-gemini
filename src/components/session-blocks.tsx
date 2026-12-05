import { Fragment, useState } from 'react';
import { Check, Lock, Pencil, Video } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { shortClock } from '@/components/session-timer';
import type { SessionStep } from '@/lib/session-timer';
import { blockBannerTitle, blockItems, exerciseInputMode, exerciseMaxEntry, type Athlete, type BlockItem, type Scheduled, type TrainingSet } from '@/lib/training';

type SessionBlocksProps = {
  workout: Scheduled;
  athlete: Athlete | undefined;
  steps: SessionStep[];
  activeStepIndex: number;
  onChangeWorkout: (next: Scheduled) => void;
  mode?: 'active' | 'overview';
};

export function SessionBlocks({ workout, athlete, steps, activeStepIndex, onChangeWorkout, mode = 'active' }: SessionBlocksProps) {
  const [editingStep, setEditingStep] = useState<number | null>(null);
  const isOverview = mode === 'overview';
  const activeStep = steps[activeStepIndex];
  const unit = athlete?.unit ?? 'lb';
  const updateSet = (blockIndex: number, item: BlockItem, roundIndex: number, patch: Partial<TrainingSet>) => {
    if (isOverview) return;
    const step = steps.find(s => s.blockIndex === blockIndex && s.roundIndex === roundIndex && s.intervalKind !== 'rest');
    if (!step || (!workout.completed && step.index > activeStepIndex)) return;
    const next = structuredClone(workout);
    const block = next.blocks[blockIndex];
    if (!block) return;
    const sets = item.isPrimary ? block.sets : block.subExercises?.[item.subIndex ?? -1]?.sets;
    const current = sets?.[roundIndex];
    if (!sets || !current) return;
    sets[roundIndex] = { ...current, ...patch };
    onChangeWorkout(next);
  };

  return <div>{workout.blocks.map((block, blockIndex) => {
    const items = blockItems(block);
    const blockSteps = steps.filter(s => s.blockIndex === blockIndex && s.intervalKind !== 'rest');
    const restStep = steps.find(s => s.blockIndex === blockIndex && s.intervalKind === 'rest');
    const active = isOverview || (!workout.completed && activeStep?.blockIndex === blockIndex && activeStep.intervalKind !== 'rest');
    const upcoming = !isOverview && !workout.completed && activeStep !== undefined && blockIndex > activeStep.blockIndex;
    const done = !isOverview && !active && !upcoming;
    const blockState = isOverview ? 'overview' : active ? 'active' : upcoming ? 'upcoming' : 'completed';
    const restActive = !isOverview && !workout.completed && restStep !== undefined && activeStep?.index === restStep.index;
    const restDone = !isOverview && (workout.completed || (restStep !== undefined && restStep.index < activeStepIndex));
    return <Fragment key={block.id}>
      <section data-block-index={blockIndex} data-block-state={blockState} className={`player-block-section ${upcoming ? 'player-block-upcoming' : done ? 'player-block-completed' : ''}`}>
        <div className={`player-block-banner ${active ? 'player-block-banner-active' : upcoming ? 'player-block-banner-upcoming' : 'player-block-banner-done'}`}>
          {done && <Check size={15} />}{upcoming && <Lock size={13} />}
          <h2>{blockBannerTitle(block, blockIndex, workout.category)}</h2>
        </div>
        <div className="player-block-body">{items.map(item => {
          const inputMode = exerciseInputMode(item);
          const matched = athlete && item.percent !== null ? exerciseMaxEntry(athlete.maxes, item.exercise) : undefined;
          const sourceNote = item.percent !== null ? matched && athlete
            ? `${item.percent}% of saved 1RM: ${matched.value} ${unit} · rounded to ${athlete.roundingIncrement} ${unit}`
            : `${item.percent}% 1RM · No saved max` : item.effort;
          return <div className="player-exercise-row" key={item.id}>
            <div className="player-exercise-left">
              <h3 className="player-exercise-title">{item.exercise}</h3>
              <Button asChild variant="ghost" className="exercise-thumb">
                <a href={`https://www.youtube.com/results?search_query=${encodeURIComponent(`${item.exercise} exercise technique`)}`} target="_blank" rel="noopener noreferrer" aria-label={`Find ${item.exercise} exercise videos`} title={`Find ${item.exercise} technique videos`}>
                  <ExerciseSilhouette name={item.exercise} />
                  <span className="exercise-thumb-link"><Video size={14} />Video search</span>
                </a>
              </Button>
              <small className="player-exercise-prescription" title={sourceNote}>{sourceNote}</small>
            </div>
            <div className="player-sets-col">
              <div className={`player-sets-head ${inputMode === 'weight-reps' ? 'player-sets-head-wr' : 'player-sets-head-single'}`}>
                <span />{inputMode === 'weight-reps' ? <><span>Weight</span><span>Reps</span></> : <span>{inputMode === 'time' ? 'Time' : 'Reps'}</span>}<span />
              </div>
              {item.sets.map((set, roundIndex) => {
                const step = blockSteps.find(s => s.roundIndex === roundIndex);
                if (!step) return null;
                const completed = !isOverview && (workout.completed || step.index < activeStepIndex);
                const isActive = !isOverview && !workout.completed && step.index === activeStepIndex;
                const locked = !isOverview && !workout.completed && step.index > activeStepIndex;
                const revisit = completed && editingStep === step.index;
                const editable = !isOverview && (isActive || revisit);
                const extra = (set.pausedSeconds ?? 0) + (set.addedSeconds ?? 0);
                const state = isOverview ? 'overview' : isActive ? 'active' : locked ? 'locked' : 'completed';
                const name = `${item.exercise} set ${roundIndex + 1}`;
                return <Fragment key={roundIndex}>
                  <div data-step-index={step.index} data-step-state={state} className={`player-set-row ${inputMode === 'weight-reps' ? 'player-set-row-wr' : 'player-set-row-single'} ${isOverview ? 'player-set-row-overview' : isActive || revisit ? 'player-set-row-active' : locked ? 'player-set-row-locked' : 'player-set-row-completed'}`}>
                    {completed ? <Button type="button" variant="ghost" className="player-set-label player-set-label-clickable" title={revisit ? 'Finish editing' : 'Edit completed set'} aria-label={revisit ? `Finish editing ${name}` : `Edit completed ${name}`} onClick={() => setEditingStep(revisit ? null : step.index)}>Set {roundIndex + 1}</Button> : <span className="player-set-label">Set {roundIndex + 1}</span>}
                    {inputMode === 'weight-reps' && <label className="set-input-box" title={set.weightSource === '1rm' ? 'From saved 1RM' : set.weight !== null ? 'Manually entered weight' : 'Open weight'}>
                      <input aria-label={`${name} weight`} className="set-input" type="number" inputMode="decimal" min="0" step="0.5" placeholder="Open" readOnly={isOverview} disabled={!isOverview && !editable} tabIndex={isOverview ? -1 : undefined} value={set.weight ?? ''} onChange={e => {
                        if (isOverview) return;
                        const weight = e.target.value === '' ? null : Math.max(0, Number(e.target.value));
                        updateSet(blockIndex, item, roundIndex, { weight, weightSource: weight === null ? null : 'manual' });
                      }} />
                      {set.weight !== null && <span className="set-unit">{unit}</span>}
                      <SourceBadge set={set} />
                    </label>}
                    <label className="set-input-box">
                      <input aria-label={`${name} ${inputMode === 'time' ? 'time' : 'reps'}`} className="set-input" type="number" inputMode="numeric" min={inputMode === 'time' ? 0 : 1} step={inputMode === 'time' ? 5 : 1} readOnly={isOverview} disabled={!isOverview && !editable} tabIndex={isOverview ? -1 : undefined} value={inputMode === 'time' ? (set.workSeconds || '') : set.reps} placeholder={inputMode === 'time' ? '—' : ''} onChange={e => { if (isOverview) return; updateSet(blockIndex, item, roundIndex, inputMode === 'time' ? { workSeconds: Math.max(0, Number(e.target.value)) } : { reps: Math.max(1, Number(e.target.value)) }); }} />
                      <span className="set-unit">{inputMode === 'time' ? 's' : ''}</span>
                    </label>
                    {isOverview ? <span className={`set-check-btn set-check-preview ${set.done ? 'done' : ''}`} aria-hidden="true"><Check size={13} /></span> : <Button type="button" variant="ghost" size="icon" className={`set-check-btn ${set.done ? 'done' : ''}`} disabled={locked} aria-label={completed && !revisit ? `Revisit ${name}` : `Complete ${name}`} title={completed && !revisit ? `Edit ${name}` : `Complete ${name}`} aria-pressed={set.done} onClick={() => {
                      if (completed && !revisit) { setEditingStep(step.index); return; }
                      updateSet(blockIndex, item, roundIndex, { done: !set.done });
                    }}>{locked ? <Lock size={12} /> : revisit ? <Pencil size={12} /> : <Check size={13} />}</Button>}
                  </div>
                  {!isOverview && completed && extra > 0 && set.actualRestSeconds !== undefined && <small className="player-rest-record" data-testid={`step-rest-${step.index}`}>Actual rest {shortClock(set.actualRestSeconds)} (+{Math.round(extra)}s)</small>}
                </Fragment>;
              })}
            </div>
          </div>;
        })}</div>
      </section>
      {restStep && <div data-step-index={restStep.index} data-step-state={isOverview ? 'overview' : restActive ? 'active' : restDone ? 'completed' : 'upcoming'} className={`player-rest-banner ${restActive ? 'player-rest-banner-active' : restDone ? 'player-rest-banner-done' : ''}`}><span>Rest</span><span>{restStep.baseSeconds < 60 ? `${restStep.baseSeconds}s` : shortClock(restStep.baseSeconds)}</span></div>}
    </Fragment>;
  })}</div>;
}

function ExerciseSilhouette({ name }: { name: string }) {
  const lower = name.toLowerCase();
  const hinge = /rdl|deadlift|row/.test(lower);
  const mobility = /stretch|windmill|mobility/.test(lower);
  return <svg viewBox="0 0 100 76" className="exercise-thumb-bg" aria-hidden="true" fill="currentColor">
    {hinge ? <><circle cx="70" cy="19" r="6" /><path d="M63 25 41 31 38 61 45 61 48 38 70 34 74 28Z" /><path d="m44 36-19 20 5 5 19-18ZM67 33l-2 18 5 2 4-23Z" /><rect x="57" y="50" width="21" height="6" rx="2" /></> : mobility ? <><circle cx="48" cy="15" r="6" /><path d="M44 24h9v22l19 9v10h-7v-7L45 51 29 65l-5-5 17-18ZM44 26 28 40l-4-4 20-19Z" /></> : <><rect x="13" y="23" width="74" height="4" rx="2" /><rect x="11" y="15" width="8" height="20" rx="3" /><rect x="81" y="15" width="8" height="20" rx="3" /><circle cx="50" cy="16" r="6" /><path d="M44 27h12l4 21 6 17h-8l-6-15h-4l-6 15h-8l6-17Z" /></>}
  </svg>;
}

function SourceBadge({ set }: { set: TrainingSet }) {
  const is1rm = set.weight !== null && set.weightSource === '1rm';
  const manual = set.weight !== null && !is1rm;
  return <span className={`player-weight-source ${is1rm ? 'player-source-1rm' : ''}`} title={is1rm ? 'Auto-populated from saved 1RM' : manual ? 'Manually entered weight' : 'No working weight'}>{is1rm ? '1RM' : manual ? 'Manual' : 'Open'}</span>;
}
