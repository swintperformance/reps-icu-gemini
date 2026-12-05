import { addDays, differenceInYears, format, parseISO } from 'date-fns';

export const BLOCK_LENGTH_OPTIONS = [3, 4, 5, 6] as const;
export type BlockLength = (typeof BLOCK_LENGTH_OPTIONS)[number];
export const DEFAULT_BLOCK_LENGTH: BlockLength = 4;
export const MESOCYCLE_BOUNDARY_PREV = 'No previous weeks to view';
export const MESOCYCLE_BOUNDARY_NEXT = 'Future weeks have not yet been created';

export type WeightSource = '1rm' | 'manual' | null;
export type TrainingSet = {
  reps: number;
  weight: number | null;
  weightSource?: WeightSource;
  done: boolean;
  interval: number;
  workSeconds: number;
  actualRestSeconds?: number;
  pausedSeconds?: number;
  addedSeconds?: number;
};
export type SubExercise = {
  id: string;
  exercise: string;
  percent: number | null;
  effort: string;
  sets: TrainingSet[];
};
export type Block = {
  id: string;
  title?: string;
  exercise: string;
  sets: TrainingSet[];
  percent: number | null;
  effort: string;
  roundInterval?: number | null;
  restAfterSeconds?: number | null;
  subExercises?: SubExercise[];
};
export type BlockItem = {
  id: string;
  exercise: string;
  percent: number | null;
  effort: string;
  sets: TrainingSet[];
  isPrimary: boolean;
  subIndex: number | null;
};
export type Athlete = { id: string; name: string; initials: string; sport: string; dob: string; bodyweight: number; unit: 'lb' | 'kg'; roundingIncrement: 5 | 2.5; program: string; maxes: Record<string, number>; color: string };
export type Workout = { id: string; name: string; category: string; blocks: Block[] };
export type Program = { id: string; name: string; weeks: number; blockLength: BlockLength; days: { day: number; workout: Workout }[]; category: string };
export type Scheduled = Workout & { athleteId: string; date: string; completed: boolean; programId?: string; programName?: string; programStartDate?: string; blockLength?: BlockLength; dayOffset?: number; programWeeks?: number; sessionSeconds?: number };
export type Exercise = { name: string; eTier: string; mTier: string; unilateral: boolean; effort: string; deSubType: string; plyo: number };

export function age(dob: string, today = new Date()) { return differenceInYears(today, parseISO(dob)); }
export function normalizeBlockLength(value: number | undefined): BlockLength {
  return value === 3 || value === 4 || value === 5 || value === 6 ? value : DEFAULT_BLOCK_LENGTH;
}
export function normalizeExercise(name: string): string {
  const normalized = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, ' ').replace(/\s+/g, ' ').trim();
  const aliases: Record<string, string> = {
    rdl: 'romanian deadlift',
    'barbell rdl': 'romanian deadlift',
    'bb rdl': 'romanian deadlift',
    'barbell romanian deadlift': 'romanian deadlift',
    'bb romanian deadlift': 'romanian deadlift',
    'romanian dead lift': 'romanian deadlift',
    'split squat': 'bulgarian split squat',
    'split squats': 'bulgarian split squat',
    'bulgarian split squats': 'bulgarian split squat',
    bss: 'bulgarian split squat',
    rfess: 'bulgarian split squat',
    'rear foot elevated split squat': 'bulgarian split squat',
    'barbell back squat': 'back squat',
    'bb back squat': 'back squat',
    'back squats': 'back squat',
    'barbell bench press': 'bench press',
    'bb bench press': 'bench press',
    bench: 'bench press',
    'barbell deadlift': 'deadlift',
    'bb deadlift': 'deadlift',
    'conventional deadlift': 'deadlift',
    ohp: 'overhead press',
    'barbell overhead press': 'overhead press',
    'bb overhead press': 'overhead press',
    'strict press': 'overhead press',
  };
  return aliases[normalized] ?? normalized;
}
export function exerciseMaxEntry(maxes: Record<string, number>, exercise: string): { key: string; value: number } | undefined {
  const key = normalizeExercise(exercise);
  const entry = Object.entries(maxes).find(([name]) => normalizeExercise(name) === key);
  return entry ? { key: entry[0], value: entry[1] } : undefined;
}
export function exerciseMax(maxes: Record<string, number>, exercise: string): number | undefined {
  return exerciseMaxEntry(maxes, exercise)?.value;
}
export function setExerciseMax(maxes: Record<string, number>, exercise: string, value: number | undefined): Record<string, number> {
  const next = Object.fromEntries(Object.entries(maxes).filter(([name]) => normalizeExercise(name) !== normalizeExercise(exercise)));
  if (value !== undefined && Number.isFinite(value) && value > 0) next[exercise.trim()] = value;
  return next;
}
export function workingWeight(percent: number | null, max: number | undefined, increment = 5): number | null {
  if (percent === null || max === undefined || !Number.isFinite(max) || max <= 0 || !Number.isFinite(percent) || !Number.isFinite(increment) || increment <= 0) return null;
  return Math.round((max * percent / 100) / increment) * increment;
}
export function cloneWorkout(workout: Workout): Workout { return structuredClone(workout); }
export function blockItems(block: Block): BlockItem[] {
  return [
    { id: block.id, exercise: block.exercise, percent: block.percent, effort: block.effort, sets: block.sets, isPrimary: true, subIndex: null },
    ...(block.subExercises ?? []).map((sub, subIndex) => ({ ...sub, isPrimary: false, subIndex })),
  ];
}
export function blockAllSets(block: Block): TrainingSet[] {
  return blockItems(block).flatMap(item => item.sets);
}
export function blockDisplayName(block: Block): string {
  return block.subExercises?.length ? [block.exercise, ...block.subExercises.map(s => s.exercise)].join(' + ') : block.exercise;
}
export function blockBannerTitle(block: Block, blockIndex: number, category = 'Strength'): string {
  if (block.title && block.title.trim()) return block.title.trim().toUpperCase();
  return `TIER ${blockIndex + 1} ${category.toUpperCase()} BLOCK`;
}
export type ExerciseInputMode = 'weight-reps' | 'time' | 'reps';
export function exerciseInputMode(item: { exercise: string; effort: string; percent: number | null }): ExerciseInputMode {
  if (item.percent === null && (/\b(mobility|time|stretch|hold|duration)\b/i.test(item.effort) || /\b(stretch|windmill|plank|hold)\b/i.test(item.exercise))) {
    return 'time';
  }
  if (item.percent === null && /\b(contacts|plyo)\b/i.test(item.effort)) {
    return 'reps';
  }
  return 'weight-reps';
}
export function applyAthleteWeights(workout: Workout, athlete: Athlete, resetDone = false): Workout {
  const clone = cloneWorkout(workout);
  clone.blocks.forEach(block => {
    blockItems(block).forEach(item => {
      const computed = item.percent !== null ? workingWeight(item.percent, exerciseMax(athlete.maxes, item.exercise), athlete.roundingIncrement) : null;
      item.sets.forEach(set => {
        if (resetDone) {
          set.done = false;
          delete set.actualRestSeconds;
          delete set.pausedSeconds;
          delete set.addedSeconds;
        }
        if (item.percent !== null) {
          set.weight = computed;
          set.weightSource = computed !== null ? '1rm' : null;
        } else {
          set.weightSource = set.weight !== null ? 'manual' : null;
        }
      });
    });
  });
  return clone;
}
export function assignProgram(program: Program, athlete: Athlete, start: string): Scheduled[] {
  const blockLength = normalizeBlockLength(program.blockLength);
  return program.days.map(({ day, workout }) => {
    const clone = applyAthleteWeights(workout, athlete, true);
    return {
      ...clone,
      id: crypto.randomUUID(),
      athleteId: athlete.id,
      date: format(addDays(parseISO(start), day), 'yyyy-MM-dd'),
      completed: false,
      programId: program.id,
      programName: program.name,
      programStartDate: start,
      programWeeks: program.weeks,
      blockLength,
      dayOffset: day,
    };
  });
}
export function syncAthleteScheduledWeights(scheduled: Scheduled[], athlete: Athlete): Scheduled[] {
  return scheduled.map(session => {
    if (session.athleteId !== athlete.id || session.completed) return session;
    const next = structuredClone(session);
    next.blocks.forEach(block => {
      blockItems(block).forEach(item => {
        if (item.percent === null) return;
        const computed = workingWeight(item.percent, exerciseMax(athlete.maxes, item.exercise), athlete.roundingIncrement);
        item.sets.forEach(set => {
          if (set.done || set.weightSource === 'manual') return;
          set.weight = computed;
          set.weightSource = computed !== null ? '1rm' : null;
        });
      });
    });
    return next;
  });
}
export type MesocycleWindow = {
  blockIndex: number;
  blockLength: BlockLength;
  totalWeeks: number;
  startWeek: number;
  weekIndices: number[];
  hasPrevious: boolean;
  hasNext: boolean;
  previousBoundaryMessage: string | null;
  nextBoundaryMessage: string | null;
};
export function getMesocycleWindow(totalWeeks: number, blockLength: BlockLength, blockIndex: number): MesocycleWindow {
  const length = normalizeBlockLength(blockLength);
  const safeTotal = Math.max(0, Math.floor(totalWeeks));
  const maxBlockIndex = safeTotal > 0 ? Math.floor((safeTotal - 1) / length) : 0;
  const clampedIndex = Math.max(0, Math.min(blockIndex, maxBlockIndex));
  const startWeek = clampedIndex * length;
  const weekIndices = Array.from({ length }, (_, offset) => startWeek + offset);
  const hasPrevious = clampedIndex > 0;
  const hasNext = startWeek + length < safeTotal;
  return {
    blockIndex: clampedIndex,
    blockLength: length,
    totalWeeks: safeTotal,
    startWeek,
    weekIndices,
    hasPrevious,
    hasNext,
    previousBoundaryMessage: hasPrevious ? null : MESOCYCLE_BOUNDARY_PREV,
    nextBoundaryMessage: hasNext ? null : MESOCYCLE_BOUNDARY_NEXT,
  };
}
export function stepMesocycleBlock(totalWeeks: number, blockLength: BlockLength, blockIndex: number, direction: 'prev' | 'next'): { blockIndex: number; boundaryMessage: string | null } {
  const current = getMesocycleWindow(totalWeeks, blockLength, blockIndex);
  if (direction === 'prev') {
    if (!current.hasPrevious) return { blockIndex: current.blockIndex, boundaryMessage: MESOCYCLE_BOUNDARY_PREV };
    return { blockIndex: current.blockIndex - 1, boundaryMessage: null };
  }
  if (!current.hasNext) return { blockIndex: current.blockIndex, boundaryMessage: MESOCYCLE_BOUNDARY_NEXT };
  return { blockIndex: current.blockIndex + 1, boundaryMessage: null };
}
export type ProgramMesocycleRow = { daySlot: number; cells: { weekIndex: number; created: boolean; workouts: { day: number; workout: Workout; index: number }[] }[] };
export function compareProgramMesocycleDays(program: Program, blockIndex: number): { window: MesocycleWindow; rows: ProgramMesocycleRow[] } {
  const window = getMesocycleWindow(program.weeks, program.blockLength, blockIndex);
  const rows: ProgramMesocycleRow[] = Array.from({ length: 7 }, (_, daySlot) => ({
    daySlot,
    cells: window.weekIndices.map(weekIndex => ({
      weekIndex,
      created: weekIndex < program.weeks,
      workouts: program.days
        .map((entry, index) => ({ ...entry, index }))
        .filter(entry => Math.floor(entry.day / 7) === weekIndex && entry.day % 7 === daySlot),
    })),
  }));
  return { window, rows };
}
export type ScheduledMesocycleRow = { daySlot: number; cells: { weekIndex: number; created: boolean; sessions: Scheduled[] }[] };
export function compareScheduledMesocycleDays(sessions: Scheduled[], blockLength: BlockLength, blockIndex: number): { window: MesocycleWindow; rows: ScheduledMesocycleRow[] } {
  const indexed = sessions.map((session, i) => {
    const offset = session.dayOffset ?? i;
    return { session, weekIndex: Math.floor(offset / 7), daySlot: offset % 7 };
  });
  const totalWeeks = indexed.length ? Math.max(...indexed.map(item => item.weekIndex)) + 1 : 0;
  const window = getMesocycleWindow(totalWeeks, blockLength, blockIndex);
  const rows: ScheduledMesocycleRow[] = Array.from({ length: 7 }, (_, daySlot) => ({
    daySlot,
    cells: window.weekIndices.map(weekIndex => ({
      weekIndex,
      created: weekIndex < totalWeeks,
      sessions: indexed.filter(item => item.weekIndex === weekIndex && item.daySlot === daySlot).map(item => item.session),
    })),
  }));
  return { window, rows };
}
export function newBlock(exercise = 'Back squat'): Block {
  return { id: crypto.randomUUID(), exercise, percent: null, effort: 'RPE 7', roundInterval: null, sets: Array.from({ length: 3 }, () => ({ reps: 5, weight: null, weightSource: null, done: false, interval: 120, workSeconds: 0 })) };
}
export function newSubExercise(exercise = '3-Pt Row', roundCount = 3): SubExercise {
  return {
    id: crypto.randomUUID(),
    exercise,
    percent: null,
    effort: 'RPE 7',
    sets: Array.from({ length: Math.max(1, roundCount) }, () => ({ reps: 10, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 })),
  };
}
export const sampleAthletes: Athlete[] = [
  { id:'1',name:'Alex Morgan',initials:'AM',sport:'Strength & conditioning',dob:'1997-06-12',bodyweight:185,unit:'lb',roundingIncrement:5,program:'Foundations of Strength',maxes:{'Back squat':315,'Single-Leg RDL':180,'Bench press':225,'Deadlift':405,'Romanian deadlift':275,'Overhead press':145},color:'mint' },
  { id:'2',name:'Jordan Davis',initials:'JD',sport:'Powerlifting',dob:'2000-03-08',bodyweight:198,unit:'lb',roundingIncrement:5,program:'Powerlifting • Build',maxes:{'Back squat':365,'Bench press':245,'Barbell RDL':300},color:'peach' },
  { id:'3',name:'Sarah Chen',initials:'SC',sport:'Athletic performance',dob:'1999-09-20',bodyweight:62,unit:'kg',roundingIncrement:5,program:'Athletic Development',maxes:{'Back squat':90},color:'lavender' },
  { id:'4',name:'Marcus Williams',initials:'MW',sport:'Strength & conditioning',dob:'1995-01-17',bodyweight:205,unit:'lb',roundingIncrement:5,program:'Foundations of Strength',maxes:{'Deadlift':455},color:'yellow' },
  { id:'5',name:'Emma Wilson',initials:'EW',sport:'General fitness',dob:'2002-11-02',bodyweight:135,unit:'lb',roundingIncrement:5,program:'Total Body • Foundation',maxes:{},color:'pink' },
  { id:'6',name:'Coach Taylor',initials:'CT',sport:'Self-coached',dob:'1990-04-15',bodyweight:180,unit:'lb',roundingIncrement:5,program:'Foundations of Strength',maxes:{'Back squat':275,'RDL':245},color:'mint' },
];
export const sampleExercises: Exercise[] = [
  ...['Back squat','Bench press','Deadlift','Romanian deadlift','Pull-up','Bulgarian split squat','Box jump','Overhead press'].map((name,i) => ({name,eTier:i<3?'E1':'E2',mTier:i<4?'M1':'M2',unilateral:i===5,effort:i===6?'Contacts':'RPE',deSubType:i===6?'Plyometric':'Strength',plyo:i===6?2:0})),
  { name: '3-Pt Row', eTier: 'E2', mTier: 'M2', unilateral: true, effort: 'RPE', deSubType: 'Strength', plyo: 0 },
  { name: 'Lat Stretch', eTier: 'E3', mTier: 'M3', unilateral: false, effort: 'Time', deSubType: 'Mobility', plyo: 0 },
  { name: 'Single-Leg RDL', eTier: 'E2', mTier: 'M2', unilateral: true, effort: 'RPE', deSubType: 'Strength', plyo: 0 },
  { name: 'Hip Flexor Stretch', eTier: 'E3', mTier: 'M3', unilateral: true, effort: 'Time', deSubType: 'Mobility', plyo: 0 },
  { name: 'SA DB Row', eTier: 'E2', mTier: 'M2', unilateral: true, effort: 'RPE', deSubType: 'Strength', plyo: 0 },
  { name: 'Sidelying Windmill', eTier: 'E3', mTier: 'M3', unilateral: true, effort: 'Time', deSubType: 'Mobility', plyo: 0 },
];
type SubMovementSpec = { exercise: string; percent: number | null; effort?: string; reps?: number; workSeconds?: number };
type MovementSpec = { title?: string; exercise: string; percent: number | null; effort?: string; interval?: number; roundInterval?: number | null; restAfterSeconds?: number | null; reps?: number; setsCount?: number; subExercises?: SubMovementSpec[] };
const makeWorkout = (id: string, name: string, category: string, movements: MovementSpec[]): Workout => ({
  id,
  name,
  category,
  blocks: movements.map((spec, i) => {
    const setTotal = spec.setsCount ?? 3;
    const base: Block = {
      id: `${id}-block-${i}`,
      exercise: spec.exercise,
      effort: spec.effort ?? 'RPE 7',
      sets: Array.from({ length: setTotal }, () => ({ reps: spec.reps ?? 5, weight: null, weightSource: null, done: false, interval: spec.interval ?? 120, workSeconds: 0 })),
      percent: spec.percent,
    };
    if (spec.title !== undefined) base.title = spec.title;
    if (spec.roundInterval !== undefined) base.roundInterval = spec.roundInterval;
    if (spec.restAfterSeconds !== undefined) base.restAfterSeconds = spec.restAfterSeconds;
    if (spec.subExercises?.length) {
      base.subExercises = spec.subExercises.map((sub, j) => ({
        id: `${id}-block-${i}-sub-${j}`,
        exercise: sub.exercise,
        percent: sub.percent,
        effort: sub.effort ?? 'RPE 7',
        sets: Array.from({ length: setTotal }, () => ({ reps: sub.reps ?? 10, weight: null, weightSource: null, done: false, interval: 0, workSeconds: sub.workSeconds ?? 0 })),
      }));
    }
    return base;
  }),
});
export const sampleWorkouts = [
  makeWorkout('w1', 'Lower Body Strength', 'Strength', [
    {
      title: 'TIER 1 STRENGTH BLOCK',
      exercise: 'Back Squat',
      percent: 75,
      setsCount: 4,
      reps: 8,
      roundInterval: 105,
      interval: 0,
      restAfterSeconds: 30,
      subExercises: [
        { exercise: 'Single-Leg RDL', percent: 75, effort: 'RPE 7', reps: 8 },
        { exercise: 'Hip Flexor Stretch', percent: null, effort: 'Mobility', reps: 1, workSeconds: 30 },
      ],
    },
    {
      title: 'TIER 2 STRENGTH BLOCK',
      exercise: 'Bench Press',
      percent: 75,
      setsCount: 4,
      reps: 8,
      roundInterval: 105,
      interval: 0,
      subExercises: [
        { exercise: 'SA DB Row', percent: null, effort: 'RPE 7', reps: 10 },
        { exercise: 'Sidelying Windmill', percent: null, effort: 'Mobility', reps: 1, workSeconds: 30 },
      ],
    },
  ]),
  makeWorkout('w2', 'Upper Body Strength', 'Strength', [
    {
      exercise: 'Bench press',
      percent: 75,
      roundInterval: 180,
      interval: 0,
      subExercises: [
        { exercise: '3-Pt Row', percent: null, effort: 'RPE 7', reps: 10 },
        { exercise: 'Lat Stretch', percent: null, effort: 'Mobility', reps: 1, workSeconds: 30 },
      ],
    },
    { exercise: 'Pull-up', percent: null, interval: 90, reps: 8 },
    { exercise: 'Overhead press', percent: 70, interval: 0, reps: 5 },
  ]),
  makeWorkout('w3', 'Full Body Power', 'Power', [
    { exercise: 'Deadlift', percent: 80 },
    { exercise: 'Box jump', percent: null, effort: 'Contacts' },
    { exercise: 'Bench press', percent: 70 },
  ]),
];
function withWeekProgression(workout: Workout, weekIndex: number): Workout {
  const phase = weekIndex % 4;
  if (phase === 0) return workout;
  const pctDelta = phase === 1 ? 2.5 : phase === 2 ? 5 : -5;
  const repDelta = phase === 1 ? -1 : phase === 2 ? -2 : -2;
  const timeDelta = phase === 1 ? 5 : phase === 2 ? 10 : 15;
  const next = cloneWorkout(workout);
  next.blocks.forEach(block => {
    blockItems(block).forEach(item => {
      const mode = exerciseInputMode(item);
      if (item.percent !== null) {
        const updatedPercent = Math.max(50, Math.min(95, item.percent + pctDelta));
        if (item.isPrimary) block.percent = updatedPercent;
        else if (item.subIndex !== null && block.subExercises?.[item.subIndex]) {
          block.subExercises[item.subIndex]!.percent = updatedPercent;
        }
      }
      item.sets.forEach(set => {
        if (mode === 'time') set.workSeconds = Math.max(15, set.workSeconds + timeDelta);
        else if (set.reps >= 6) set.reps = Math.max(4, set.reps + repDelta);
      });
    });
  });
  return next;
}
export const samplePrograms: Program[] = [
  {id:'p1',name:'Foundations of Strength',weeks:8,blockLength:4,category:'Strength',days:Array.from({length:8},(_,week)=>[0,2,4].map((day,i)=>({day:week*7+day,workout:withWeekProgression(sampleWorkouts[i] ?? sampleWorkouts[0] ?? makeWorkout('w','Strength','Strength',[{exercise:'Back squat',percent:75}]), week)} ))).flat()},
  {id:'p2',name:'Athletic Development',weeks:6,blockLength:6,category:'Performance',days:Array.from({length:6},(_,week)=>[0,3].map((day,i)=>({day:week*7+day,workout:sampleWorkouts[i===0?2:0] ?? makeWorkout('w','Power','Power',[{exercise:'Box jump',percent:null}])} ))).flat()},
  {id:'p3',name:'Powerlifting • Build',weeks:12,blockLength:4,category:'Powerlifting',days:[{day:0,workout:sampleWorkouts[0] ?? makeWorkout('w','Lower','Strength',[{exercise:'Back squat',percent:75}])}]},
];