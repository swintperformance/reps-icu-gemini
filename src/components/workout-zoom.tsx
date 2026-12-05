import { format, parseISO } from 'date-fns';
import { Check, ChevronLeft, ChevronRight } from 'lucide-react';
import { Button } from './ui/button';
import { workoutZoomWeeks } from '@/lib/workout-zoom';
import { blockDisplayName, type Scheduled } from '@/lib/training';
import { useState } from 'react';

export function WorkoutZoom({ focus, sessions, mode, onOpen }: { focus: Scheduled; sessions: Scheduled[]; mode: 'microcycle' | 'mesocycle'; onOpen: (session: Scheduled) => void }) {
  const [shift, setShift] = useState(0);
  const window = workoutZoomWeeks(focus, sessions, mode, shift);
  return <section className="workout-zoom">
    <div className="flex justify-between gap-3 flex-wrap items-center mb-3"><h3 className="font-semibold text-sm">{mode === 'microcycle' ? 'Microcycle' : `${window.length}-week mesocycle`} · Week {window.firstWeek + 1}{mode === 'mesocycle' ? `–${window.firstWeek + window.length}` : ''}</h3><div className="flex gap-2"><Button variant="outline" size="icon" aria-label="Previous zoom window" title="Previous zoom window" disabled={!window.hasPrevious || window.firstWeek === 0} onClick={() => setShift(shift - window.length)}><ChevronLeft /></Button><Button variant="outline" size="icon" aria-label="Next zoom window" title="Next zoom window" disabled={!window.hasNext} onClick={() => setShift(shift + window.length)}><ChevronRight /></Button></div></div>
    {(!window.hasPrevious || !window.hasNext) && <div className="mesocycle-boundary" role="status">{!window.hasPrevious && <span>no previous weeks to view</span>}{!window.hasNext && <span>future weeks have not yet been created</span>}</div>}
    <div className="zoom-weeks">{window.weeks.map(week => <div className={`zoom-week ${week.context ? 'zoom-context' : ''}`} key={week.start}>
      <h4>{week.context ? week.relative < 0 ? 'Previous week' : 'Following week' : `Week ${window.firstWeek + week.relative + 1}`}<small>{format(parseISO(week.start), 'MMM d')} – {format(parseISO(week.end), 'MMM d')}</small></h4>
      {Array.from({ length: 7 }, (_, day) => {
        const events = sessions.filter(s => s.athleteId === focus.athleteId && s.date >= week.start && s.date <= week.end && Math.round((parseISO(s.date).getTime() - parseISO(week.start).getTime()) / 86400000) === day);
        return <div className="zoom-day" key={day}><span>Day {day + 1}</span>{events.length ? events.map(s => <Button variant="ghost" key={s.id} className={`zoom-session ${s.id === focus.id ? 'zoom-selected' : ''}`} onClick={() => onOpen(structuredClone(s))}>{s.completed && <Check size={12} />}<span>{s.name}<small>{s.blocks.map(b => blockDisplayName(b)).join(' / ')}</small></span></Button>) : <small className="text-muted-foreground">Rest</small>}</div>;
      })}
    </div>)}</div>
  </section>;
}