import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { format } from 'date-fns';
import { useAuth } from '@/components/auth-context';
import { supabase } from '@/integrations/supabase/client';
import { normalizeRoundingIncrement, normalizeWeightUnit, type UserProfile } from '@/lib/auth';
import type { SessionTimerState } from '@/lib/session-timer';
import { sampleAthletes, sampleExercises, samplePrograms, sampleWorkouts, assignProgram, syncAthleteScheduledWeights, type Athlete, type Exercise, type Program, type Scheduled, type Workout } from '@/lib/training';

function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return 'AT';
  return parts.map((p) => p[0] ?? '').join('').slice(0, 2).toUpperCase();
}

function profileToAthlete(profile: UserProfile, maxes: Record<string, number> = {}): Athlete {
  return {
    id: profile.id,
    name: profile.fullName,
    initials: initialsFromName(profile.fullName),
    sport: profile.role === 'coach' ? 'Self-coached' : 'Athlete',
    dob: profile.dateOfBirth ?? '1995-01-01',
    bodyweight: profile.bodyweight ?? 175,
    unit: profile.weightUnit,
    roundingIncrement: profile.weightRoundingIncrement,
    program: 'Not assigned',
    maxes,
    color: 'mint',
  };
}

function useTrainingState() {
  const auth = useAuth();
  const liveMode = auth.isAuthenticated && !auth.demoMode && Boolean(auth.profile);

  const [athletes, setAthletes] = useState<Athlete[]>(() => structuredClone(sampleAthletes));
  const [programs, setPrograms] = useState<Program[]>(() => structuredClone(samplePrograms));
  const [workouts, setWorkouts] = useState<Workout[]>(() => structuredClone(sampleWorkouts));
  const [exercises, setExercises] = useState<Exercise[]>(() => structuredClone(sampleExercises));
  const [scheduled, setScheduled] = useState<Scheduled[]>(() => {
    const p = samplePrograms[0];
    return p ? sampleAthletes.flatMap((a, i) => assignProgram(p, a, '2026-11-23').slice(0, i === 0 ? 24 : 12)) : [];
  });
  const [bodyweights, setBodyweights] = useState<{ athleteId: string; date: string; weight: number; unit: string }[]>([]);

  const [liveAthletes, setLiveAthletes] = useState<Athlete[]>([]);
  const [livePrograms, setLivePrograms] = useState<Program[]>([]);
  const [liveWorkouts, setLiveWorkouts] = useState<Workout[]>([]);
  const [liveExercises, setLiveExercises] = useState<Exercise[]>(() => structuredClone(sampleExercises));
  const [liveScheduled, setLiveScheduled] = useState<Scheduled[]>([]);
  const [liveBodyweights, setLiveBodyweights] = useState<{ athleteId: string; date: string; weight: number; unit: string }[]>([]);

  const [timers, setTimers] = useState<Record<string, SessionTimerState>>({});
  const [tolerances, setTolerances] = useState<Record<string, { mech: number | null; met: number | null }>>({});
  const [mechanicalOverrides, setMechanicalOverrides] = useState<Record<string, boolean | null>>({});

  useEffect(() => {
    if (!auth.isAuthenticated || !auth.profile) {
      setLiveAthletes([]);
      setLiveBodyweights([]);
      return;
    }
    let cancelled = false;
    const selfProfile = auth.profile;
    void (async () => {
      const [{ data: profileRows }, { data: maxRows }, { data: bwRows }] = await Promise.all([
        supabase.from('profiles').select('*').order('created_at', { ascending: true }),
        supabase.from('athlete_maxes').select('athlete_id, exercise_name, one_rm'),
        supabase.from('bodyweight_logs').select('athlete_id, bodyweight, unit, recorded_at').order('recorded_at', { ascending: false }).limit(50),
      ]);
      if (cancelled) return;

      const maxByAthlete: Record<string, Record<string, number>> = {};
      for (const row of maxRows ?? []) {
        if (row.one_rm == null) continue;
        const bucket = (maxByAthlete[row.athlete_id] ??= {});
        bucket[row.exercise_name] = Number(row.one_rm);
      }

      const mapped = (profileRows ?? []).map((row) =>
        profileToAthlete(
          {
            id: row.id,
            email: row.email,
            fullName: row.full_name || row.email.split('@')[0] || 'Member',
            role: row.id === selfProfile.id ? selfProfile.role : row.role === 'coach' ? 'coach' : 'athlete',
            coachId: row.coach_id,
            dateOfBirth: row.date_of_birth,
            bodyweight: row.bodyweight != null ? Number(row.bodyweight) : null,
            weightUnit: normalizeWeightUnit(row.weight_unit),
            weightRoundingIncrement: normalizeRoundingIncrement(row.weight_rounding_increment),
            personalToleranceThreshold: row.personal_tolerance_threshold != null ? Number(row.personal_tolerance_threshold) : null,
          },
          maxByAthlete[row.id] ?? {},
        ),
      );
      setLiveAthletes(mapped.length ? mapped : [profileToAthlete(selfProfile, maxByAthlete[selfProfile.id] ?? {})]);
      setLiveBodyweights(
        (bwRows ?? []).map((row) => ({
          athleteId: row.athlete_id,
          date: row.recorded_at ? row.recorded_at.slice(0, 10) : format(new Date(), 'yyyy-MM-dd'),
          weight: Number(row.bodyweight),
          unit: row.unit ?? 'lb',
        })),
      );
    })();
    return () => {
      cancelled = true;
    };
  }, [auth.isAuthenticated, auth.profile]);

  const activeAthletes = liveMode ? liveAthletes : athletes;
  const activePrograms = liveMode ? livePrograms : programs;
  const activeWorkouts = liveMode ? liveWorkouts : workouts;
  const activeExercises = liveMode ? liveExercises : exercises;
  const activeScheduled = liveMode ? liveScheduled : scheduled;
  const activeBodyweights = liveMode ? liveBodyweights : bodyweights;

  const updateAthletesState = liveMode ? setLiveAthletes : setAthletes;
  const updateScheduledState = liveMode ? setLiveScheduled : setScheduled;
  const updateBodyweightsState = liveMode ? setLiveBodyweights : setBodyweights;
  const updateProgramsState = liveMode ? setLivePrograms : setPrograms;
  const updateWorkoutsState = liveMode ? setLiveWorkouts : setWorkouts;
  const updateExercisesState = liveMode ? setLiveExercises : setExercises;

  const saveAthlete = (athlete: Athlete) => {
    updateAthletesState(prev => prev.some(a => a.id === athlete.id) ? prev.map(a => a.id === athlete.id ? athlete : a) : [...prev, athlete]);
    updateScheduledState(prev => syncAthleteScheduledWeights(prev, athlete));
    if (liveMode && auth.user && athlete.id === auth.user.id) {
      void auth.updateProfile({
        fullName: athlete.name,
        dateOfBirth: athlete.dob || null,
        bodyweight: athlete.bodyweight > 0 ? athlete.bodyweight : null,
        weightUnit: athlete.unit,
        weightRoundingIncrement: athlete.roundingIncrement,
      });
    }
  };
  const logBodyweight = (athlete: Athlete, weight: number) => {
    saveAthlete({ ...athlete, bodyweight: weight });
    const today = format(new Date(), 'yyyy-MM-dd');
    updateBodyweightsState(prev => [{ athleteId: athlete.id, date: today, weight, unit: athlete.unit }, ...prev]);
    if (liveMode && auth.user) {
      void supabase.from('bodyweight_logs').insert({
        athlete_id: athlete.id,
        bodyweight: weight,
        unit: athlete.unit,
      });
    }
  };
  const assign = (program: Program, athlete: Athlete, start: string) => {
    updateScheduledState(prev => [...prev, ...assignProgram(program, athlete, start)]);
    saveAthlete({ ...athlete, program: program.name });
  };
  const updateScheduled = (workout: Scheduled) => updateScheduledState(prev => prev.map(w => w.id === workout.id ? structuredClone(workout) : w));
  return {
    athletes: activeAthletes,
    programs: activePrograms,
    workouts: activeWorkouts,
    exercises: activeExercises,
    scheduled: activeScheduled,
    bodyweights: activeBodyweights,
    timers,
    setTimers,
    tolerances,
    setTolerances,
    mechanicalOverrides,
    setMechanicalOverrides,
    saveAthlete,
    logBodyweight,
    assign,
    updateScheduled,
    setPrograms: updateProgramsState,
    setWorkouts: updateWorkoutsState,
    setExercises: updateExercisesState,
  };
}
type TrainingState = ReturnType<typeof useTrainingState>;
const TrainingContext = createContext<TrainingState | null>(null);
export function TrainingProvider({ children }: { children: ReactNode }) {
  return <TrainingContext.Provider value={useTrainingState()}>{children}</TrainingContext.Provider>;
}
export function useTraining() {
  const context = useContext(TrainingContext);
  if (!context) throw new Error('TrainingProvider required');
  return context;
}