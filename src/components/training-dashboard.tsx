import { useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  CheckCircle2,
  Grid2x2,
  LayoutGrid,
  MessageSquare,
  Play,
  Square,
  Users,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SessionBlocks } from "@/components/session-blocks";
import { SessionTimer } from "@/components/session-timer";
import { useTraining } from "@/components/training-context";
import {
  applyCompletedStepToWorkout,
  endWorkoutSession,
  firstIncompleteStepIndex,
  sessionSteps,
  startTimer,
  type StepRestRecord,
} from "@/lib/session-timer";
import type { Athlete, Scheduled } from "@/lib/training";

type GridCount = 1 | 2 | 3 | 4;

interface TrainingPaneProps {
  paneIndex: number;
  athletes: Athlete[];
  athleteId: string;
  todayIso: string;
  onChangeAthlete: (athleteId: string) => void;
  onNotice?: ((message: string, tone?: "success" | "error") => void) | undefined;
}

function TrainingAthletePane({
  paneIndex,
  athletes,
  athleteId,
  todayIso,
  onChangeAthlete,
  onNotice,
}: TrainingPaneProps) {
  const t = useTraining();
  const [selectedWorkoutId, setSelectedWorkoutId] = useState<string>("");
  const [earlyScrollExerciseId, setEarlyScrollExerciseId] = useState<string | null>(null);
  const [running, setRunning] = useState(false);

  const athlete = athletes.find((a) => a.id === athleteId) ?? athletes[0];
  const athleteWorkouts = useMemo(() => {
    if (!athlete) return [];
    return t.scheduled
      .filter((w) => w.athleteId === athlete.id)
      .sort((a, b) => {
        if (a.date === todayIso && b.date !== todayIso) return -1;
        if (b.date === todayIso && a.date !== todayIso) return 1;
        if (!a.completed && b.completed) return -1;
        if (a.completed && !b.completed) return 1;
        return a.date.localeCompare(b.date);
      });
  }, [athlete, t.scheduled, todayIso]);

  const activeWorkout: Scheduled | undefined = useMemo(() => {
    if (selectedWorkoutId) {
      const found = athleteWorkouts.find((w) => w.id === selectedWorkoutId);
      if (found) return found;
    }
    return athleteWorkouts[0];
  }, [athleteWorkouts, selectedWorkoutId]);

  const steps = useMemo(
    () => (activeWorkout ? sessionSteps(activeWorkout) : []),
    [activeWorkout],
  );
  const timerState = activeWorkout ? t.timers[activeWorkout.id] : undefined;
  const activeStepIndex = activeWorkout
    ? Math.min(timerState?.cursor ?? firstIncompleteStepIndex(activeWorkout), Math.max(0, steps.length))
    : 0;
  const activeStep = steps[activeStepIndex];

  const handleCompleteSteps = (records: StepRestRecord[]) => {
    if (!activeWorkout || !athlete || records.length === 0) return;
    let next = activeWorkout;
    for (const rec of records) {
      next = applyCompletedStepToWorkout(next, rec, athlete);
    }
    t.updateScheduled(next);
  };

  const handleStartLive = () => {
    if (!activeWorkout) return;
    setRunning(true);
    if (!activeWorkout.completed && !t.timers[activeWorkout.id]) {
      const cursor = firstIncompleteStepIndex(activeWorkout);
      t.setTimers((prev) => ({
        ...prev,
        [activeWorkout.id]: startTimer(Date.now(), cursor),
      }));
    }
  };

  const handleEndLive = () => {
    if (!activeWorkout) return;
    const res = endWorkoutSession(activeWorkout, t.timers[activeWorkout.id], Date.now());
    t.updateScheduled(res.workout);
    if (res.timer) {
      t.setTimers((prev) => ({ ...prev, [activeWorkout.id]: res.timer! }));
    }
    setRunning(false);
    onNotice?.(`Completed ${activeWorkout.name} for ${athlete?.name ?? "athlete"}.`);
  };

  return (
    <article
      className="tr-pane"
      data-testid={`training-pane-${paneIndex}`}
      aria-label={`Training slot ${paneIndex + 1}`}
    >
      <header className="tr-pane-head">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          {athlete && <span className={`avatar ${athlete.color}`}>{athlete.initials}</span>}
          <select
            aria-label={`Select athlete for slot ${paneIndex + 1}`}
            className="input h-8 text-xs font-semibold min-w-0 flex-1"
            value={athlete?.id ?? ""}
            onChange={(e) => {
              onChangeAthlete(e.target.value);
              setSelectedWorkoutId("");
              setRunning(false);
            }}
          >
            {athletes.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name}
              </option>
            ))}
          </select>
        </div>
        {athlete && (
          <Button variant="ghost" size="icon" className="h-8 w-8 shrink-0" asChild>
            <Link
              to="/messages"
              search={{ athlete: athlete.id }}
              title={`Message ${athlete.name}`}
              aria-label={`Message ${athlete.name}`}
            >
              <MessageSquare size={14} />
            </Link>
          </Button>
        )}
      </header>

      {athleteWorkouts.length > 0 && (
        <div className="tr-pane-session-bar">
          <select
            aria-label={`Select session for slot ${paneIndex + 1}`}
            className="input h-7 text-[11px] min-w-0 flex-1"
            value={activeWorkout?.id ?? ""}
            onChange={(e) => {
              setSelectedWorkoutId(e.target.value);
              setRunning(false);
            }}
          >
            {athleteWorkouts.map((w) => (
              <option key={w.id} value={w.id}>
                {w.date === todayIso ? "Today · " : `${w.date} · `}
                {w.name}
                {w.completed ? " (Done)" : ""}
              </option>
            ))}
          </select>
          {activeWorkout && !activeWorkout.completed && (
            <Button
              type="button"
              size="sm"
              className="h-7 px-2.5 text-[11px] shrink-0"
              onClick={running ? () => setRunning(false) : handleStartLive}
            >
              {running ? <Square size={11} /> : <Play size={11} />}
              {running ? "Overview" : "Start Live"}
            </Button>
          )}
        </div>
      )}

      <div className="tr-pane-body workout-player-scroll">
        {!athlete ? (
          <div className="empty-state py-10">
            <Users />
            <p className="text-xs text-muted-foreground">No linked athletes available.</p>
          </div>
        ) : !activeWorkout ? (
          <div className="empty-state py-10">
            <CheckCircle2 />
            <h3 className="text-xs font-bold">No scheduled workouts</h3>
            <p className="text-[11px] text-muted-foreground">
              Assign a program to {athlete.name} in Program Dashboard.
            </p>
          </div>
        ) : (
          <>
            {running && !activeWorkout.completed && (
              <div className="tr-pane-timer">
                <SessionTimer
                  workout={activeWorkout}
                  steps={steps}
                  activeStep={activeStep}
                  onCompleteSteps={handleCompleteSteps}
                  onEndWorkout={handleEndLive}
                  onDiscardWorkout={() => setRunning(false)}
                  onEarlyScrollTarget={setEarlyScrollExerciseId}
                />
              </div>
            )}
            <SessionBlocks
              workout={activeWorkout}
              athlete={athlete}
              exercises={t.exercises}
              coachExerciseDefaults={t.coachExerciseDefaults}
              steps={steps}
              activeStepIndex={activeStepIndex}
              mode={running || activeWorkout.completed ? "active" : "overview"}
              paused={Boolean(timerState?.pausedAt)}
              earlyScrollExerciseId={earlyScrollExerciseId}
              onChangeWorkout={(next) => t.updateScheduled(next)}
            />
          </>
        )}
      </div>
    </article>
  );
}

interface TrainingDashboardProps {
  athletes: Athlete[];
  todayIso: string;
  onNotice?: (message: string, tone?: "success" | "error") => void;
}

export function TrainingDashboard({ athletes, todayIso, onNotice }: TrainingDashboardProps) {
  const [gridCount, setGridCount] = useState<GridCount>(() => {
    const initial = Math.min(Math.max(1, athletes.length), 2);
    return initial as GridCount;
  });
  const [slotAthleteIds, setSlotAthleteIds] = useState<string[]>(() =>
    [0, 1, 2, 3].map((i) => athletes[i]?.id ?? athletes[0]?.id ?? ""),
  );

  const visibleSlots = Array.from({ length: gridCount }, (_, i) => i);

  return (
    <section className="tr-dashboard" data-testid="training-dashboard">
      <div className="tr-toolbar">
        <div className="flex items-center gap-2">
          <LayoutGrid size={15} className="text-primary" />
          <span className="text-xs font-bold">Live Weight-Room Grid</span>
          <span className="text-[11px] text-muted-foreground hidden sm:inline">
            Run 1–4 athletes side-by-side
          </span>
        </div>
        <div
          className="tr-grid-switcher"
          role="group"
          aria-label="Athletes side-by-side"
          data-testid="training-grid-switcher"
        >
          {([1, 2, 3, 4] as GridCount[]).map((count) => (
            <button
              key={count}
              type="button"
              aria-pressed={gridCount === count}
              className={`tr-grid-btn ${gridCount === count ? "is-active" : ""}`}
              onClick={() => setGridCount(count)}
            >
              {count === 4 ? <Grid2x2 size={12} /> : null}
              <span>{count}</span>
            </button>
          ))}
        </div>
      </div>

      <div
        className={`tr-grid tr-grid-${gridCount}`}
        data-testid="training-athlete-grid"
        data-columns={gridCount}
      >
        {visibleSlots.map((slotIdx) => (
          <TrainingAthletePane
            key={slotIdx}
            paneIndex={slotIdx}
            athletes={athletes}
            athleteId={slotAthleteIds[slotIdx] || athletes[slotIdx]?.id || athletes[0]?.id || ""}
            todayIso={todayIso}
            onChangeAthlete={(nextId) =>
              setSlotAthleteIds((prev) => {
                const copy = prev.slice();
                copy[slotIdx] = nextId;
                return copy;
              })
            }
            onNotice={onNotice}
          />
        ))}
      </div>
    </section>
  );
}
