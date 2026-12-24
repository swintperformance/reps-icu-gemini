import { useEffect, useState } from 'react';
import { Check, ChevronLeft, ChevronRight, Clock3, Pencil, Trash2 } from 'lucide-react';
import { format, parseISO } from 'date-fns';
import { Button } from '@/components/ui/button';
import {
  blockDisplayName,
  compareProgramMesocycleDays,
  compareScheduledMesocycleDays,
  groupAssignedProgramBatches,
  normalizeBlockLength,
  stepMesocycleBlock,
  type AssignedProgramBatch,
  type Athlete,
  type BlockLength,
  type Program,
  type Scheduled,
  type Workout,
} from '@/lib/training';

const DAY_LABELS = ['Day 1', 'Day 2', 'Day 3', 'Day 4', 'Day 5', 'Day 6', 'Day 7'];

function BoundaryBar({
  hasPrevious,
  hasNext,
  previousBoundaryMessage,
  nextBoundaryMessage,
  activeMessage,
}: {
  hasPrevious: boolean;
  hasNext: boolean;
  previousBoundaryMessage: string | null;
  nextBoundaryMessage: string | null;
  activeMessage: string | null;
}) {
  const message = activeMessage ?? (!hasPrevious ? previousBoundaryMessage : !hasNext ? nextBoundaryMessage : null);
  const secondary = !activeMessage && !hasPrevious && !hasNext ? nextBoundaryMessage : null;
  if (!message && !secondary) return null;
  return (
    <div className="mesocycle-boundary" role="status">
      {message && <span>{message}</span>}
      {secondary && <span className="text-muted-foreground">{secondary}</span>}
    </div>
  );
}

export function ProgramMesocycleZoom({
  program,
  onEditWorkout,
}: {
  program: Program;
  onEditWorkout?: (workout: Workout, index: number) => void;
}) {
  const [blockIndex, setBlockIndex] = useState(0);
  const [boundaryMessage, setBoundaryMessage] = useState<string | null>(null);
  useEffect(() => {
    setBlockIndex(0);
    setBoundaryMessage(null);
  }, [program.id, program.blockLength, program.weeks]);

  const { window, rows } = compareProgramMesocycleDays(program, blockIndex);
  const activeSlots = rows.filter(r => program.days.some(d => d.day % 7 === r.daySlot));
  const visibleRows = activeSlots.length ? activeSlots : rows.slice(0, 3);

  const step = (direction: 'prev' | 'next') => {
    const result = stepMesocycleBlock(program.weeks, program.blockLength, window.blockIndex, direction);
    setBlockIndex(result.blockIndex);
    setBoundaryMessage(result.boundaryMessage);
  };

  return (
    <div className="mesocycle-panel">
      <div className="mesocycle-header">
        <div>
          <strong>
            Block {window.blockIndex + 1} · Weeks {window.startWeek + 1}–{window.startWeek + window.blockLength}
          </strong>
          <small>
            {window.blockLength}-week mesocycle · {program.weeks} total weeks created
          </small>
        </div>
        <div className="flex items-center gap-2">
          <Button type="button" variant="outline" size="sm" onClick={() => step('prev')} aria-label="Previous weeks">
            <ChevronLeft size={14} />
            Prev {window.blockLength}w
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => step('next')} aria-label="Next weeks">
            Next {window.blockLength}w
            <ChevronRight size={14} />
          </Button>
        </div>
      </div>
      <BoundaryBar
        hasPrevious={window.hasPrevious}
        hasNext={window.hasNext}
        previousBoundaryMessage={window.previousBoundaryMessage}
        nextBoundaryMessage={window.nextBoundaryMessage}
        activeMessage={boundaryMessage}
      />
      <div className="mesocycle-scroll">
        <div className="mesocycle-grid" style={{ gridTemplateColumns: `76px repeat(${window.blockLength}, minmax(148px, 1fr))` }}>
          <div className="mesocycle-cell mesocycle-head">Slot</div>
          {window.weekIndices.map(w => (
            <div className="mesocycle-cell mesocycle-head" key={w}>
              Week {w + 1}
              {w >= program.weeks && <small>Not created</small>}
            </div>
          ))}
          {visibleRows.map(row => (
            <div className="contents" key={row.daySlot}>
              <div className="mesocycle-cell mesocycle-slot">{DAY_LABELS[row.daySlot]}</div>
              {row.cells.map(cell => (
                <div className={`mesocycle-cell ${cell.created ? '' : 'mesocycle-uncreated'}`} key={`${row.daySlot}-${cell.weekIndex}`}>
                  {!cell.created ? (
                    <span className="text-[10px] text-muted-foreground">Not created yet</span>
                  ) : cell.workouts.length ? (
                    cell.workouts.map(entry => (
                      <div className="mesocycle-card" key={`${entry.day}-${entry.index}`}>
                        <div className="flex items-start justify-between gap-1">
                          <strong>{entry.workout.name}</strong>
                          {onEditWorkout && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon"
                              className="h-6 w-6"
                              title={`Edit ${entry.workout.name}`}
                              onClick={() => onEditWorkout(entry.workout, entry.index)}
                            >
                              <Pencil size={12} />
                            </Button>
                          )}
                        </div>
                        <ul className="mesocycle-exercises">
                          {entry.workout.blocks.map(b => (
                            <li key={b.id}>
                              <span>{blockDisplayName(b)}</span>
                              <span>{b.percent !== null ? `${b.percent}%` : 'Open'}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ))
                  ) : (
                    <span className="text-[10px] text-muted-foreground">Rest</span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

export function CalendarMesocycleZoom({
  sessions,
  athlete,
  programs,
  onOpenSession,
  onRemoveProgram,
}: {
  sessions: Scheduled[];
  athlete: Athlete | undefined;
  programs: Program[];
  onOpenSession: (session: Scheduled) => void;
  onRemoveProgram?: (batch: AssignedProgramBatch) => void;
}) {
  const assignedBatches = groupAssignedProgramBatches(sessions, programs, athlete?.id);
  const groups = Array.from(
    sessions.reduce((map, session) => {
      const key = session.assignmentId
        ? `assignment::${session.assignmentId}`
        : session.programId && session.programStartDate
          ? `${session.programId}::${session.athleteId}::${session.programStartDate}`
          : session.programId
            ? `${session.programId}::${session.athleteId}`
            : `custom::${session.programStartDate ?? 'scheduled'}`;
      const list = map.get(key) ?? [];
      list.push(session);
      map.set(key, list);
      return map;
    }, new Map<string, Scheduled[]>()),
  ).map(([key, list]) => {
    const first = list[0];
    const matchedBatch = assignedBatches.find((b) => b.key === key) ?? null;
    const matchedProgram = programs.find(p => p.id === first?.programId);
    const blockLength: BlockLength = normalizeBlockLength(first?.blockLength ?? matchedProgram?.blockLength);
    const displayDate = matchedBatch?.startDate ?? first?.programStartDate;
    return {
      key,
      label: `${matchedBatch?.programName ?? first?.programName ?? matchedProgram?.name ?? 'Assigned block'}${displayDate ? ` · starts ${format(parseISO(displayDate), 'MMM d, yyyy')}` : ''}`,
      blockLength,
      sessions: list,
      batch: matchedBatch,
    };
  });

  const [groupKey, setGroupKey] = useState(groups[0]?.key ?? '');
  const [blockIndex, setBlockIndex] = useState(0);
  const [boundaryMessage, setBoundaryMessage] = useState<string | null>(null);
  const activeGroup = groups.find(g => g.key === groupKey) ?? groups[0];

  useEffect(() => {
    setBlockIndex(0);
    setBoundaryMessage(null);
  }, [athlete?.id, activeGroup?.key, activeGroup?.blockLength]);

  if (!activeGroup) {
    return <div className="empty-state"><h3>No mesocycle scheduled</h3>Assign a program to compare matching day slots across weeks.</div>;
  }

  const { window, rows } = compareScheduledMesocycleDays(activeGroup.sessions, activeGroup.blockLength, blockIndex);
  const activeSlots = rows.filter(r => activeGroup.sessions.some((s, i) => (s.dayOffset ?? i) % 7 === r.daySlot));
  const visibleRows = activeSlots.length ? activeSlots : rows.slice(0, 3);

  const step = (direction: 'prev' | 'next') => {
    const result = stepMesocycleBlock(window.totalWeeks, activeGroup.blockLength, window.blockIndex, direction);
    setBlockIndex(result.blockIndex);
    setBoundaryMessage(result.boundaryMessage);
  };

  return (
    <div className="mesocycle-panel">
      <div className="mesocycle-header">
        <div>
          <strong>
            {athlete?.name ?? 'Athlete'} · Block {window.blockIndex + 1} (Weeks {window.startWeek + 1}–{window.startWeek + window.blockLength})
          </strong>
          <small>
            {window.blockLength}-week block · {window.totalWeeks} created weeks
          </small>
        </div>
        <div className="flex items-center gap-2 flex-wrap">
          {groups.length > 1 && (
            <select className="input w-auto max-w-56" aria-label="Assigned mesocycle" value={activeGroup.key} onChange={e => setGroupKey(e.target.value)}>
              {groups.map(g => (
                <option key={g.key} value={g.key}>
                  {g.label}
                </option>
              ))}
            </select>
          )}
          <Button type="button" variant="outline" size="sm" onClick={() => step('prev')} aria-label="Previous weeks">
            <ChevronLeft size={14} />
            Prev {window.blockLength}w
          </Button>
          <Button type="button" variant="outline" size="sm" onClick={() => step('next')} aria-label="Next weeks">
            Next {window.blockLength}w
            <ChevronRight size={14} />
          </Button>
          {onRemoveProgram && activeGroup.batch && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="text-destructive border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
              data-testid="mesocycle-remove-program-btn"
              onClick={() => onRemoveProgram(activeGroup.batch!)}
            >
              <Trash2 size={13} />
              Remove Program
            </Button>
          )}
        </div>
      </div>
      <BoundaryBar
        hasPrevious={window.hasPrevious}
        hasNext={window.hasNext}
        previousBoundaryMessage={window.previousBoundaryMessage}
        nextBoundaryMessage={window.nextBoundaryMessage}
        activeMessage={boundaryMessage}
      />
      <div className="mesocycle-scroll">
        <div className="mesocycle-grid" style={{ gridTemplateColumns: `76px repeat(${window.blockLength}, minmax(160px, 1fr))` }}>
          <div className="mesocycle-cell mesocycle-head">Day slot</div>
          {window.weekIndices.map(w => (
            <div className="mesocycle-cell mesocycle-head" key={w}>
              Week {w + 1}
              {w >= window.totalWeeks && <small>Not created</small>}
            </div>
          ))}
          {visibleRows.map(row => (
            <div className="contents" key={row.daySlot}>
              <div className="mesocycle-cell mesocycle-slot">{DAY_LABELS[row.daySlot]}</div>
              {row.cells.map(cell => (
                <div className={`mesocycle-cell ${cell.created ? '' : 'mesocycle-uncreated'}`} key={`${row.daySlot}-${cell.weekIndex}`}>
                  {!cell.created ? (
                    <span className="text-[10px] text-muted-foreground">Not created yet</span>
                  ) : cell.sessions.length ? (
                    cell.sessions.map(session => (
                      <button
                        key={session.id}
                        type="button"
                        className={`mesocycle-card mesocycle-card-button ${session.completed ? 'workout-completed' : session.status === 'in_progress' ? 'workout-in-progress' : ''}`}
                        onClick={() => onOpenSession(structuredClone(session))}
                      >
                        <div className="flex items-center justify-between gap-1">
                          <strong>
                            {session.completed && <Check size={10} className="inline mr-1" />}
                            {!session.completed && session.status === 'in_progress' && <Clock3 size={10} className="inline mr-1" />}
                            {session.name}
                          </strong>
                          <span className="text-[9px] text-muted-foreground">{format(parseISO(session.date), 'MMM d')}</span>
                        </div>
                        <ul className="mesocycle-exercises">
                          {session.blocks.map(b => {
                            const firstSet = b.sets[0];
                            const loadLabel =
                              firstSet?.weight !== null && firstSet?.weight !== undefined
                                ? `${firstSet.weight} ${athlete?.unit ?? 'lb'}`
                                : 'Open';
                            return (
                              <li key={b.id}>
                                <span>{blockDisplayName(b)}</span>
                                <span>
                                  {loadLabel}
                                  {firstSet?.weight !== null && firstSet?.weight !== undefined && (
                                    <em className={`weight-badge-inline ${firstSet.weightSource === '1rm' ? 'weight-badge-1rm' : 'weight-badge-manual'}`}>
                                      {firstSet.weightSource === '1rm' ? '1RM' : 'Man'}
                                    </em>
                                  )}
                                </span>
                              </li>
                            );
                          })}
                        </ul>
                      </button>
                    ))
                  ) : (
                    <span className="text-[10px] text-muted-foreground">Rest</span>
                  )}
                </div>
              ))}
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}