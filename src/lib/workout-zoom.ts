import { addDays, differenceInCalendarDays, format, parseISO } from 'date-fns';
import { normalizeBlockLength, type Scheduled } from './training';
export type ZoomWeek = { start: string; end: string; relative: number; context: boolean };
export type MesocycleWeekCard = {
  weekNumber: number;
  blockWeekNumber: number;
  date: string;
  isSelected: boolean;
  session: Scheduled | null;
};
export function mesocycleProgressionCards(focus: Scheduled, sessions: Scheduled[]): MesocycleWeekCard[] {
  const athleteSessions = sessions.filter(s => s.athleteId === focus.athleteId);
  const origin = parseISO(focus.programStartDate ?? focus.date);
  const dayDiff = Math.max(0, differenceInCalendarDays(parseISO(focus.date), origin));
  const focusWeekIndex = Math.floor(dayDiff / 7);
  const focusDaySlot = focus.dayOffset !== undefined ? focus.dayOffset % 7 : dayDiff % 7;
  const length = normalizeBlockLength(focus.blockLength);
  const blockStartWeek = Math.floor(focusWeekIndex / length) * length;
  const sameProgramSessions = focus.programId
    ? athleteSessions.filter(s => s.programId === focus.programId)
    : athleteSessions;
  const totalWeeks = focus.programWeeks ?? Math.max(1, focusWeekIndex + 1);
  const weekCount = totalWeeks > 1 || sameProgramSessions.length > 1 ? length : 1;

  return Array.from({ length: weekCount }, (_, offset) => {
    const weekIndex = blockStartWeek + offset;
    const weekStart = addDays(origin, weekIndex * 7);
    const weekStartStr = format(weekStart, 'yyyy-MM-dd');
    const weekEndStr = format(addDays(weekStart, 6), 'yyyy-MM-dd');
    const slotDate = format(addDays(weekStart, focusDaySlot), 'yyyy-MM-dd');
    if (weekIndex === focusWeekIndex) {
      return { weekNumber: weekIndex + 1, blockWeekNumber: offset + 1, date: focus.date, isSelected: true, session: focus };
    }
    const inWeek = sameProgramSessions.filter(s => s.date >= weekStartStr && s.date <= weekEndStr);
    const match =
      inWeek.find(s => (s.dayOffset !== undefined ? s.dayOffset % 7 === focusDaySlot : s.date === slotDate))
      ?? inWeek.find(s => s.name === focus.name)
      ?? null;
    return {
      weekNumber: weekIndex + 1,
      blockWeekNumber: offset + 1,
      date: match?.date ?? slotDate,
      isSelected: match?.id === focus.id,
      session: match,
    };
  });
}
export function workoutZoomWeeks(focus: Scheduled, sessions: Scheduled[], mode: 'microcycle' | 'mesocycle', weekShift = 0) {
  const origin = parseISO(focus.programStartDate ?? focus.date);
  const week = Math.max(0, Math.floor(differenceInCalendarDays(parseISO(focus.date), origin) / 7) + weekShift);
  const length = mode === 'microcycle' ? 1 : normalizeBlockLength(focus.blockLength);
  const firstWeek = mode === 'microcycle' ? week : Math.floor(week / length) * length;
  const start = addDays(origin, firstWeek * 7);
  const last = addDays(start, length * 7 - 1);
  const dates = sessions.filter(s => s.athleteId === focus.athleteId).flatMap(s => {
    const begin = s.programStartDate ?? s.date;
    return [begin, s.date, s.programWeeks ? format(addDays(parseISO(begin), s.programWeeks * 7 - 1), 'yyyy-MM-dd') : s.date];
  }).sort();
  const earliest = dates[0] ?? focus.date, latest = dates.at(-1) ?? focus.date;
  const hasPrevious = earliest < format(start, 'yyyy-MM-dd');
  const hasNext = latest > format(last, 'yyyy-MM-dd');
  const offsets = [...(hasPrevious ? [-1] : []), ...Array.from({ length }, (_, i) => i), ...(hasNext ? [length] : [])];
  const weeks: ZoomWeek[] = offsets.map(relative => ({ start: format(addDays(start, relative * 7), 'yyyy-MM-dd'), end: format(addDays(start, relative * 7 + 6), 'yyyy-MM-dd'), relative, context: relative < 0 || relative >= length }));
  return { weeks, hasPrevious, hasNext, firstWeek, length };
}