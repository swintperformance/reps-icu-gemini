import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { format } from "date-fns";
import { useAuth } from "@/components/auth-context";
import type { SessionTimerState } from "@/lib/session-timer";
import {
  deleteExerciseInSupabase,
  insertBodyweightLogInSupabase,
  insertMaxReviewInSupabase,
  insertScheduledWorkoutsInSupabase,
  loadSupabaseWorkspace,
  saveProgramToSupabase,
  saveWorkoutToSupabase,
  updateMaxReviewStatusInSupabase,
  updateScheduledWorkoutInSupabase,
  upsertAthleteMaxInSupabase,
  upsertExerciseInSupabase,
} from "@/lib/supabase-data";
import { initialsFromName } from "@/lib/supabase-mappers";
import { friendlySupabaseError } from "@/lib/supabase-errors";
import type { UserProfile } from "@/lib/auth";
import {
  SAVED_BLOCKS_STORAGE_KEY,
  assignProgram,
  createCustomExerciseRecord,
  duplicateExerciseInLibrary,
  duplicateSavedBlockTemplate,
  loadPersistedSavedBlocks,
  removeCustomExerciseFromLibrary,
  savePersistedSavedBlocks,
  setExerciseMax,
  syncAthleteScheduledWeights,
  updateExerciseDefaultEffortInLibrary,
  upsertExerciseInLibrary,
  upsertPendingOneRmReview,
  type Athlete,
  type Block,
  type BuilderDeSubType,
  type CreateCustomExerciseInput,
  type DefaultEffortLabel,
  type Exercise,
  type PendingOneRmReview,
  type Program,
  type SavedBlock,
  type Scheduled,
  type Workout,
} from "@/lib/training";

function profileToAthlete(profile: UserProfile, maxes: Record<string, number> = {}): Athlete {
  return {
    id: profile.id,
    name: profile.fullName,
    initials: initialsFromName(profile.fullName),
    sport:
      profile.role === "coach"
        ? "Coach"
        : profile.role === "both"
          ? "Coach / Athlete"
          : "Athlete",
    dob: profile.dateOfBirth ?? "1995-01-01",
    bodyweight: profile.bodyweight ?? 0,
    unit: profile.weightUnit,
    roundingIncrement: profile.weightRoundingIncrement,
    program: "Not assigned",
    maxes,
    color: "mint",
  };
}

function useTrainingState() {
  const auth = useAuth();
  const isAuthenticated = auth.isAuthenticated && Boolean(auth.profile) && Boolean(auth.user);
  const userId = auth.user?.id ?? null;
  const isCoachCapable = auth.role === "coach" || auth.role === "both";
  const savedBlocksStorageKey = userId
    ? `${SAVED_BLOCKS_STORAGE_KEY}_${userId}`
    : SAVED_BLOCKS_STORAGE_KEY;

  const [loading, setLoading] = useState(false);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);
  const [athletes, setAthletes] = useState<Athlete[]>([]);
  const [programs, setPrograms] = useState<Program[]>([]);
  const [workouts, setWorkouts] = useState<Workout[]>([]);
  const [exercises, setExercises] = useState<Exercise[]>([]);
  const [savedBlocks, setSavedBlocks] = useState<SavedBlock[]>([]);
  const [pendingOneRmReviews, setPendingOneRmReviews] = useState<PendingOneRmReview[]>([]);
  const [scheduled, setScheduled] = useState<Scheduled[]>([]);
  const [bodyweights, setBodyweights] = useState<
    { athleteId: string; date: string; weight: number; unit: string }[]
  >([]);

  const [timers, setTimers] = useState<Record<string, SessionTimerState>>({});
  const [tolerances, setTolerances] = useState<
    Record<string, { mech: number | null; neuro?: number | null; met: number | null }>
  >({});
  const [mechanicalOverrides, setMechanicalOverrides] = useState<Record<string, boolean | null>>(
    {},
  );
  const [blockClipboard, setBlockClipboard] = useState<Block | null>(null);

  const loadSeqRef = useRef(0);

  const refreshWorkspace = useCallback(async () => {
    if (!auth.isAuthenticated || !auth.profile || !auth.user) {
      setAthletes([]);
      setPrograms([]);
      setWorkouts([]);
      setExercises([]);
      setSavedBlocks([]);
      setPendingOneRmReviews([]);
      setScheduled([]);
      setBodyweights([]);
      setLoadErrors([]);
      setLoading(false);
      return;
    }
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const data = await loadSupabaseWorkspace({
        userId: auth.user.id,
        isCoachCapable: auth.role === "coach" || auth.role === "both",
        fallbackSelfAthlete: profileToAthlete(auth.profile),
      });
      if (seq !== loadSeqRef.current) return;
      setAthletes(data.athletes);
      setExercises(data.exercises);
      setPrograms(data.programs);
      setWorkouts(data.workouts);
      setScheduled(data.scheduled);
      setBodyweights(data.bodyweights);
      setPendingOneRmReviews(data.pendingOneRmReviews);
      setLoadErrors(data.errors);
    } catch (err) {
      if (seq !== loadSeqRef.current) return;
      setLoadErrors([friendlySupabaseError("load your workspace", err)]);
    } finally {
      if (seq === loadSeqRef.current) {
        setLoading(false);
      }
    }
  }, [auth.isAuthenticated, auth.profile, auth.role, auth.user]);

  useEffect(() => {
    if (!isAuthenticated) {
      setAthletes([]);
      setPrograms([]);
      setWorkouts([]);
      setExercises([]);
      setSavedBlocks([]);
      setPendingOneRmReviews([]);
      setScheduled([]);
      setBodyweights([]);
      setLoadErrors([]);
      setLoading(false);
      return;
    }
    const persistedBlocks = loadPersistedSavedBlocks(savedBlocksStorageKey);
    setSavedBlocks(persistedBlocks ?? []);
    void refreshWorkspace();
  }, [isAuthenticated, savedBlocksStorageKey, refreshWorkspace]);

  const reportError = (_label: string, message: string | null) => {
    if (!message) return;
    setLoadErrors((prev) => (prev.includes(message) ? prev : [...prev.slice(-4), message]));
  };

  const clearErrors = () => setLoadErrors([]);

  const syncExercise = (ex: Exercise) => {
    if (!userId || !isCoachCapable) return;
    void upsertExerciseInSupabase(ex, userId).then(({ data, error }) => {
      if (error) {
        reportError("Save exercise", error);
        return;
      }
      if (data && data.id !== ex.id) {
        setExercises((prev) => prev.map((row) => (row.id === ex.id ? data : row)));
      }
    });
  };

  const saveExercise = (exercise: Exercise): Exercise => {
    setExercises((prev) => upsertExerciseInLibrary(prev, exercise));
    syncExercise(exercise);
    return exercise;
  };

  const createCustomExercise = (input: string | CreateCustomExerciseInput): Exercise => {
    const rawName = (typeof input === "string" ? input : input.name).trim();
    const existing = rawName
      ? exercises.find((e) => e.name.trim().toLowerCase() === rawName.toLowerCase())
      : undefined;
    if (existing) return existing;

    const created = createCustomExerciseRecord(input, exercises);
    setExercises((prev) => upsertExerciseInLibrary(prev, created));
    syncExercise(created);
    return created;
  };

  const duplicateExercise = (source: Exercise): Exercise => {
    const { created } = duplicateExerciseInLibrary(exercises, source);
    setExercises((prev) => upsertExerciseInLibrary(prev, created));
    syncExercise(created);
    return created;
  };

  const deleteExercise = (id: string) => {
    const target = exercises.find((e) => e.id === id);
    if (!target || target.isStock) return;
    setExercises((prev) => removeCustomExerciseFromLibrary(prev, id));
    if (userId && isCoachCapable) {
      void deleteExerciseInSupabase(id).then(({ error }) => reportError("Delete exercise", error));
    }
  };

  const updateExerciseDefaultEffort = (
    nameOrId: string,
    defaultEffort: DefaultEffortLabel,
    deSubType?: BuilderDeSubType | null,
  ): Exercise => {
    const res = updateExerciseDefaultEffortInLibrary(exercises, nameOrId, defaultEffort, deSubType);
    setExercises(res.nextLibrary);
    if (!res.updated.isStock || res.updated.coachId === userId) {
      syncExercise(res.updated);
    }
    return res.updated;
  };

  const setAndPersistSavedBlocks = (
    updater: SavedBlock[] | ((prev: SavedBlock[]) => SavedBlock[]),
  ) => {
    setSavedBlocks((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      savePersistedSavedBlocks(next, savedBlocksStorageKey);
      return next;
    });
  };

  const saveBlockTemplate = (saved: SavedBlock) => {
    const cloned = structuredClone(saved);
    setAndPersistSavedBlocks((prev) => {
      const idx = prev.findIndex(
        (b) =>
          b.id === cloned.id || b.name.trim().toLowerCase() === cloned.name.trim().toLowerCase(),
      );
      if (idx >= 0) return prev.map((b, i) => (i === idx ? cloned : b));
      return [cloned, ...prev];
    });
    return cloned;
  };

  const duplicateBlockTemplate = (source: SavedBlock): SavedBlock => {
    const created = duplicateSavedBlockTemplate(source, savedBlocks);
    setAndPersistSavedBlocks((prev) => [duplicateSavedBlockTemplate(source, prev), ...prev]);
    return created;
  };

  const deleteBlockTemplate = (id: string) => {
    setAndPersistSavedBlocks((prev) => prev.filter((b) => b.id !== id));
  };

  const saveAthlete = (athlete: Athlete) => {
    setAthletes((prev) =>
      prev.some((a) => a.id === athlete.id)
        ? prev.map((a) => (a.id === athlete.id ? athlete : a))
        : [...prev, athlete],
    );
    setScheduled((prev) => syncAthleteScheduledWeights(prev, athlete));
    if (userId && athlete.id === userId) {
      void auth
        .updateProfile({
          fullName: athlete.name,
          dateOfBirth: athlete.dob || null,
          bodyweight: athlete.bodyweight > 0 ? athlete.bodyweight : null,
          weightUnit: athlete.unit,
          weightRoundingIncrement: athlete.roundingIncrement,
        })
        .then(({ error }) => reportError("Save profile", error));
    }
  };

  const recordAthleteExerciseMax = (
    athleteId: string,
    exerciseName: string,
    estimatedOneRM: number,
  ) => {
    const cleanExercise = exerciseName.trim();
    if (!cleanExercise || !Number.isFinite(estimatedOneRM) || estimatedOneRM <= 0) return;
    const roundedOneRm = Math.round(estimatedOneRM * 10) / 10;
    const currentAthlete = athletes.find((a) => a.id === athleteId);
    const unit = currentAthlete?.unit ?? "lb";
    if (currentAthlete) {
      const nextAthlete: Athlete = {
        ...currentAthlete,
        maxes: setExerciseMax(currentAthlete.maxes, cleanExercise, roundedOneRm),
      };
      setAthletes((prev) => prev.map((a) => (a.id === athleteId ? nextAthlete : a)));
      setScheduled((prev) => syncAthleteScheduledWeights(prev, nextAthlete));
    }
    if (userId) {
      void upsertAthleteMaxInSupabase(athleteId, cleanExercise, roundedOneRm, unit).then(
        ({ error }) => reportError("Save 1RM", error),
      );
    }
  };

  const submitOneRmReviewProposal = (proposal: PendingOneRmReview) => {
    setPendingOneRmReviews((prev) => upsertPendingOneRmReview(prev, proposal));
    if (userId) {
      void insertMaxReviewInSupabase(proposal).then(({ id, error }) => {
        if (error) {
          reportError("Submit 1RM review", error);
          return;
        }
        if (id) {
          setPendingOneRmReviews((prev) =>
            prev.map((row) => (row.id === proposal.id ? { ...row, id, sourceSetId: id } : row)),
          );
        }
      });
    }
  };

  const removePendingOneRmReviewBySource = (sourceSetId: string, fallbackId?: string) => {
    setPendingOneRmReviews((prev) =>
      prev.filter(
        (r) =>
          !(
            r.status === "pending" &&
            (r.sourceSetId === sourceSetId || (fallbackId !== undefined && r.id === fallbackId))
          ),
      ),
    );
  };

  const approveOneRmReview = (reviewId: string, overrideOneRM?: number) => {
    const target = pendingOneRmReviews.find((r) => r.id === reviewId);
    if (!target) return;
    const candidate = overrideOneRM !== undefined ? overrideOneRM : target.proposedOneRM;
    if (!Number.isFinite(candidate) || candidate <= 0) return;
    const finalMax = Math.round(candidate * 10) / 10;
    recordAthleteExerciseMax(target.athleteId, target.exercise, finalMax);
    const reviewedAt = new Date().toISOString();
    setPendingOneRmReviews((prev) =>
      prev.map((r) =>
        r.id === reviewId ? { ...r, proposedOneRM: finalMax, status: "approved", reviewedAt } : r,
      ),
    );
    if (userId) {
      void updateMaxReviewStatusInSupabase(reviewId, "approved", userId, finalMax).then(
        ({ error }) => reportError("Approve 1RM review", error),
      );
    }
  };

  const dismissOneRmReview = (reviewId: string) => {
    const reviewedAt = new Date().toISOString();
    setPendingOneRmReviews((prev) =>
      prev.map((r) => (r.id === reviewId ? { ...r, status: "dismissed", reviewedAt } : r)),
    );
    if (userId) {
      void updateMaxReviewStatusInSupabase(reviewId, "rejected", userId).then(({ error }) =>
        reportError("Reject 1RM review", error),
      );
    }
  };

  const logBodyweight = (athlete: Athlete, weight: number) => {
    saveAthlete({ ...athlete, bodyweight: weight });
    const today = format(new Date(), "yyyy-MM-dd");
    setBodyweights((prev) => [
      { athleteId: athlete.id, date: today, weight, unit: athlete.unit },
      ...prev,
    ]);
    if (userId) {
      void insertBodyweightLogInSupabase(athlete.id, weight, athlete.unit).then(({ error }) =>
        reportError("Log bodyweight", error),
      );
    }
  };

  const saveProgramsWithSync: typeof setPrograms = (updater) => {
    setPrograms((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      if (userId && isCoachCapable) {
        const prevMap = new Map(prev.map((p) => [p.id, p]));
        for (const p of next) {
          const old = prevMap.get(p.id);
          if (!old || JSON.stringify(old) !== JSON.stringify(p)) {
            void saveProgramToSupabase(p, userId).then(({ id, error }) => {
              if (error) {
                reportError("Save program", error);
                return;
              }
              if (id && id !== p.id) {
                setPrograms((curr) => curr.map((item) => (item.id === p.id ? { ...item, id } : item)));
              }
            });
          }
        }
      }
      return next;
    });
  };

  const saveWorkoutsWithSync: typeof setWorkouts = (updater) => {
    setWorkouts((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      if (userId && isCoachCapable) {
        const prevMap = new Map(prev.map((w) => [w.id, w]));
        for (const w of next) {
          const old = prevMap.get(w.id);
          if (!old || JSON.stringify(old) !== JSON.stringify(w)) {
            void saveWorkoutToSupabase(w, userId).then(({ id, error }) => {
              if (error) {
                reportError("Save workout", error);
                return;
              }
              if (id && id !== w.id) {
                setWorkouts((curr) => curr.map((item) => (item.id === w.id ? { ...item, id } : item)));
              }
            });
          }
        }
      }
      return next;
    });
  };

  const assign = (
    program: Program,
    athlete: Athlete,
    start: string,
    dayMapping?: Record<number, number>,
  ) => {
    const cloned = assignProgram(program, athlete, start, undefined, dayMapping);
    setScheduled((prev) => [...prev, ...cloned]);
    saveAthlete({ ...athlete, program: program.name });
    if (userId && isCoachCapable) {
      void insertScheduledWorkoutsInSupabase(cloned, athlete, exercises).then(({ data, error }) => {
        if (error) {
          reportError("Assign program", error);
          return;
        }
        if (data.length > 0) {
          const tempIds = new Set(cloned.map((c) => c.id));
          setScheduled((prev) => [...prev.filter((w) => !tempIds.has(w.id)), ...data]);
        }
      });
    }
  };

  const updateScheduled = (workout: Scheduled) => {
    const cloned = structuredClone(workout);
    setScheduled((prev) => prev.map((w) => (w.id === cloned.id ? cloned : w)));
    const athlete = athletes.find((a) => a.id === cloned.athleteId);
    if (userId && athlete) {
      void updateScheduledWorkoutInSupabase(cloned, athlete, exercises).then(({ error }) =>
        reportError("Save workout", error),
      );
    }
  };

  return {
    loading,
    loadErrors,
    clearErrors,
    refreshWorkspace,
    athletes,
    programs,
    workouts,
    exercises,
    savedBlocks,
    pendingOneRmReviews,
    scheduled,
    bodyweights,
    timers,
    setTimers,
    tolerances,
    setTolerances,
    mechanicalOverrides,
    setMechanicalOverrides,
    blockClipboard,
    setBlockClipboard,
    saveAthlete,
    recordAthleteExerciseMax,
    submitOneRmReviewProposal,
    removePendingOneRmReviewBySource,
    approveOneRmReview,
    dismissOneRmReview,
    logBodyweight,
    assign,
    updateScheduled,
    setPrograms: saveProgramsWithSync,
    setWorkouts: saveWorkoutsWithSync,
    setExercises,
    saveExercise,
    createCustomExercise,
    duplicateExercise,
    deleteExercise,
    updateExerciseDefaultEffort,
    setSavedBlocks: setAndPersistSavedBlocks,
    saveBlockTemplate,
    duplicateBlockTemplate,
    deleteBlockTemplate,
  };
}

type TrainingState = ReturnType<typeof useTrainingState>;
const TrainingContext = createContext<TrainingState | null>(null);
export function TrainingProvider({ children }: { children: ReactNode }) {
  return <TrainingContext.Provider value={useTrainingState()}>{children}</TrainingContext.Provider>;
}
export function useTraining() {
  const context = useContext(TrainingContext);
  if (!context) throw new Error("TrainingProvider required");
  return context;
}
