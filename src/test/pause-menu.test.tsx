import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/components/auth-context';
import { SessionTimer } from '@/components/session-timer';
import { TrainingProvider } from '@/components/training-context';
import { computeWorkoutDurationSec, sessionClock, sessionSteps } from '@/lib/session-timer';
import { assignProgram, sampleAthletes, samplePrograms, type Scheduled } from '@/lib/training';

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    useRouter: () => ({ invalidate: vi.fn() }),
    useNavigate: () => vi.fn(),
  };
});

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      onAuthStateChange: vi.fn(() => ({ data: { subscription: { unsubscribe: vi.fn() } } })),
      signOut: vi.fn().mockResolvedValue({}),
    },
    from: vi.fn(() => ({
      select: vi.fn().mockReturnThis(),
      eq: vi.fn().mockReturnThis(),
      order: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      maybeSingle: vi.fn().mockResolvedValue({ data: null, error: null }),
      update: vi.fn().mockReturnThis(),
      insert: vi.fn().mockResolvedValue({ error: null }),
    })),
  },
}));

function renderTimer(onEndWorkout = vi.fn(), onDiscardWorkout = vi.fn()) {
  const athlete = sampleAthletes[0]!;
  const program = samplePrograms[0]!;
  const workout = assignProgram(program, athlete, '2026-11-23')[0]!;
  const steps = sessionSteps(workout);
  const queryClient = new QueryClient();

  render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TrainingProvider>
          <SessionTimer
            workout={workout}
            steps={steps}
            activeStep={steps[0]}
            onCompleteSteps={vi.fn()}
            onEndWorkout={onEndWorkout}
            onDiscardWorkout={onDiscardWorkout}
          />
        </TrainingProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );

  return { onEndWorkout, onDiscardWorkout, plannedSec: computeWorkoutDurationSec(workout) };
}

describe('Pause menu during active workout', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('freezes only the Interval timer while the Session countdown keeps running continuously, and opens Resume / End / Discard menu', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00.000Z'));

    const { plannedSec } = renderTimer();

    // Advance 10 seconds before pausing
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByTestId('session-total')).toHaveTextContent(sessionClock(plannedSec - 10));
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('01:35');

    // Tap Pause
    fireEvent.click(screen.getByRole('button', { name: 'Pause interval' }));

    // Pause menu opens with Resume, End, and Discard
    expect(screen.getByTestId('pause-menu')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'End' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeInTheDocument();
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Interval · Paused');

    // Advance 12 seconds while paused -> Session countdown continues to plannedSec - 22, Interval stays frozen at 01:35
    act(() => {
      vi.advanceTimersByTime(12_000);
    });
    expect(screen.getByTestId('session-total')).toHaveTextContent(sessionClock(plannedSec - 22));
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('01:35');

    // Resume closes pause menu and resumes Interval from 01:35 while Session kept counting down
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(screen.queryByTestId('pause-menu')).not.toBeInTheDocument();
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Interval');

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(screen.getByTestId('session-total')).toHaveTextContent(sessionClock(plannedSec - 27));
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('01:30');
  });

  it('handles End confirmation: No keeps Interval paused and returns to Pause menu; Yes ends workout', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00.000Z'));

    const { onEndWorkout, plannedSec } = renderTimer();

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pause interval' }));
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('01:40');

    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    expect(screen.getByText('Are you sure? Your workout is not yet complete.')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(6_000);
    });

    // Cancel ("No") -> stays in pause menu, Interval still frozen, Session keeps counting down
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(onEndWorkout).not.toHaveBeenCalled();
    expect(screen.getByTestId('pause-menu')).toBeInTheDocument();
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Interval · Paused');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('01:40');
    expect(screen.getByTestId('session-total')).toHaveTextContent(sessionClock(plannedSec - 11));

    // Confirm ("Yes")
    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(onEndWorkout).toHaveBeenCalledTimes(1);
  });

  it('handles Discard confirmation: No keeps Interval paused and returns to Pause menu; Yes discards workout', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00.000Z'));

    const { onDiscardWorkout, plannedSec } = renderTimer();

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    fireEvent.click(screen.getByRole('button', { name: 'Pause interval' }));
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('01:40');

    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    expect(
      screen.getByText('Are you sure? You will have the option to start over or resume from where you left off later.'),
    ).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(4_000);
    });

    // Cancel ("No") -> stays in pause menu, Interval still frozen, Session keeps counting down
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(onDiscardWorkout).not.toHaveBeenCalled();
    expect(screen.getByTestId('pause-menu')).toBeInTheDocument();
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Interval · Paused');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('01:40');
    expect(screen.getByTestId('session-total')).toHaveTextContent(sessionClock(plannedSec - 9));

    // Confirm ("Yes")
    fireEvent.click(screen.getByRole('button', { name: 'Discard' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(onDiscardWorkout).toHaveBeenCalledTimes(1);
  });

  it('renders single top-right row with Left/Right badge and inline Next button in list view and steps through sub-steps', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00.000Z'));

    const workout = {
      ...assignProgram(samplePrograms[0]!, sampleAthletes[0]!, '2026-11-23')[0]!,
      id: 'w-list-lr',
      blocks: [
        {
          id: 'blk-list-lr',
          blockType: 'list' as const,
          exercise: 'Split Squat Hold',
          percent: null,
          effort: 'MP',
          effortMode: 'MP' as const,
          side_mode: 'alternating_split' as const,
          per_side_work_sec: [20, 30] as [number, number],
          sets: [
            {
              reps: 1,
              weight: null,
              weightSource: null,
              done: false,
              interval: 30,
              workSeconds: 20,
              workIntervalSec: 20,
              restIntervalSec: 10,
            },
          ],
        },
      ],
    };
    const steps = sessionSteps(workout);
    const queryClient = new QueryClient();
    const onCompleteSteps = vi.fn();
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TrainingProvider>
            <SessionTimer
              workout={workout}
              steps={steps}
              activeStep={steps[0]}
              onCompleteSteps={onCompleteSteps}
            />
          </TrainingProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    const rightControls = screen.getByTestId('timer-right-controls');
    const controlsBar = screen.getByTestId('timer-controls-bar');
    const sideBadge = screen.getByTestId('interval-side-badge');
    const clockEl = screen.getByTestId('interval-clock');
    const pauseBtn = screen.getByRole('button', { name: 'Pause interval' });
    const add30Btn = screen.getByRole('button', { name: 'Add 30 seconds' });
    const nextBtn = screen.getByRole('button', { name: 'Next step' });
    // Badge and timer readout stay cleanly in the top-right row; Next aligns with Pause and +30s on the control bar
    expect(rightControls).toContainElement(sideBadge);
    expect(rightControls).toContainElement(clockEl);
    expect(rightControls).not.toContainElement(nextBtn);
    expect(controlsBar).toContainElement(pauseBtn);
    expect(controlsBar).toContainElement(add30Btn);
    expect(controlsBar).toContainElement(nextBtn);
    expect(sideBadge).toHaveTextContent('Right');
    expect(clockEl).toHaveTextContent('00:20');
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Work');
    expect(screen.getByTestId('active-segment-label')).toHaveTextContent('1/4');

    // Next advances Right Work -> Right Rest (without completing step)
    fireEvent.click(nextBtn);
    expect(onCompleteSteps).not.toHaveBeenCalled();
    expect(screen.getByTestId('interval-side-badge')).toHaveTextContent('Right');
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Rest');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('00:10');
    expect(screen.getByTestId('active-segment-label')).toHaveTextContent('2/4');

    // Next advances Right Rest -> Left Work (30s)
    fireEvent.click(nextBtn);
    expect(onCompleteSteps).not.toHaveBeenCalled();
    expect(screen.getByTestId('interval-side-badge')).toHaveTextContent('Left');
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Work');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('00:30');
    expect(screen.getByTestId('active-segment-label')).toHaveTextContent('3/4');
  });

  it('runs Priority 3 count-up stopwatch starting at 0:00 and resets on Next', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00.000Z'));

    const workout = {
      ...assignProgram(samplePrograms[0]!, sampleAthletes[0]!, '2026-11-23')[0]!,
      id: 'w-list-cu',
      blocks: [
        {
          id: 'blk-cu',
          blockType: 'list' as const,
          exercise: 'Back Squat',
          percent: 75,
          effort: 'RE',
          sets: [
            { reps: 5, weight: 225, weightSource: 'manual' as const, done: false, interval: 0, workSeconds: 0 },
            { reps: 5, weight: 225, weightSource: 'manual' as const, done: false, interval: 0, workSeconds: 0 },
          ],
        },
      ],
    };
    const steps = sessionSteps(workout);
    const queryClient = new QueryClient();
    const onCompleteSteps = vi.fn();
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TrainingProvider>
            <SessionTimer
              workout={workout}
              steps={steps}
              activeStep={steps[0]}
              onCompleteSteps={onCompleteSteps}
            />
          </TrainingProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Stopwatch');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('0:00');

    act(() => {
      vi.advanceTimersByTime(7_000);
    });
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('0:07');

    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(onCompleteSteps).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('0:00');
  });

  it('adds +30s immediately to active R/L side segment countdown and keeps session countdown extended across Next', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00.000Z'));

    const workout = {
      ...assignProgram(samplePrograms[0]!, sampleAthletes[0]!, '2026-11-23')[0]!,
      id: 'w-list-add30',
      blocks: [
        {
          id: 'blk-add30',
          blockType: 'list' as const,
          exercise: 'Split Squat Hold',
          percent: null,
          effort: 'MP',
          effortMode: 'MP' as const,
          side_mode: 'alternating_split' as const,
          per_side_work_sec: [20, 30] as [number, number],
          sets: [
            {
              reps: 1,
              weight: null,
              weightSource: null,
              done: false,
              interval: 30,
              workSeconds: 20,
              workIntervalSec: 20,
              restIntervalSec: 10,
            },
          ],
        },
      ],
    };
    const steps = sessionSteps(workout);
    const plannedSec = computeWorkoutDurationSec(workout); // 20 + 10 + 30 + 10 = 70s
    expect(plannedSec).toBe(70);

    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TrainingProvider>
            <SessionTimer
              workout={workout}
              steps={steps}
              activeStep={steps[0]}
              onCompleteSteps={vi.fn()}
            />
          </TrainingProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId('session-total')).toHaveTextContent('01:10');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('00:20');

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(screen.getByTestId('session-total')).toHaveTextContent('01:05');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('00:15');

    // Click +30s -> both active sub-step countdown (00:15 -> 00:45) and session countdown (01:05 -> 01:35) jump immediately
    fireEvent.click(screen.getByRole('button', { name: 'Add 30 seconds' }));
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('00:45');
    expect(screen.getByTestId('session-total')).toHaveTextContent('01:35');

    // Next skips the extended Right Work segment cleanly to Right Rest (00:10) while session countdown stays extended
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Rest');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('00:10');
    expect(screen.getByTestId('session-total')).toHaveTextContent('01:35');

    // Overtime clamps session-total cleanly at 00:00 and labels Overtime
    act(() => {
      vi.advanceTimersByTime(100_000);
    });
    expect(screen.getByTestId('session-total')).toHaveTextContent('00:00');
    expect(screen.getByTestId('session-label')).toHaveTextContent('Session · Overtime');
  });

  it('adds +30s immediately during Work phase of a non-split work/rest step', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00.000Z'));

    const workout = {
      ...assignProgram(samplePrograms[0]!, sampleAthletes[0]!, '2026-11-23')[0]!,
      id: 'w-wr-add30',
      blocks: [
        {
          id: 'blk-wr-add30',
          blockType: 'list' as const,
          exercise: 'Plank',
          percent: null,
          effort: 'MP',
          effortMode: 'MP' as const,
          side_mode: 'none' as const,
          sets: [
            {
              reps: 1,
              weight: null,
              weightSource: null,
              done: false,
              interval: 45,
              workSeconds: 30,
              workIntervalSec: 30,
              restIntervalSec: 15,
            },
          ],
        },
      ],
    };
    const steps = sessionSteps(workout);
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TrainingProvider>
            <SessionTimer
              workout={workout}
              steps={steps}
              activeStep={steps[0]}
              onCompleteSteps={vi.fn()}
            />
          </TrainingProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId('session-total')).toHaveTextContent('00:45');
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Work');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('00:30');

    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('00:20');
    expect(screen.getByTestId('session-total')).toHaveTextContent('00:35');

    fireEvent.click(screen.getByRole('button', { name: 'Add 30 seconds' }));
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Work');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('00:50');
    expect(screen.getByTestId('session-total')).toHaveTextContent('01:05');

    // After 50s more, transitions cleanly into Rest (00:15)
    act(() => {
      vi.advanceTimersByTime(50_000);
    });
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Rest');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('00:15');
    expect(screen.getByTestId('session-total')).toHaveTextContent('00:15');
  });

  it('highlights the final 3-2-1 seconds in red, clears on pause/+30s/next, and emits early-scroll target only when moving to a different exercise', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00.000Z'));

    const workout = {
      ...assignProgram(samplePrograms[0]!, sampleAthletes[0]!, '2026-11-23')[0]!,
      id: 'w-list-321',
      blocks: [
        {
          id: 'ex-first',
          blockType: 'list' as const,
          exercise: 'Cat-Cow',
          percent: null,
          effort: 'MP',
          effortMode: 'MP' as const,
          side_mode: 'per_side' as const,
          side_labels: ['R', 'L'] as [string, string],
          sets: [
            {
              reps: 1,
              weight: null,
              weightSource: null,
              done: false,
              interval: 6,
              intervalSec: 6,
              workSeconds: 0,
            },
          ],
          subExercises: [
            {
              id: 'ex-second',
              exercise: 'Bird Dog',
              percent: null,
              effort: 'MP',
              effortMode: 'MP' as const,
              sets: [
                {
                  reps: 1,
                  weight: null,
                  weightSource: null,
                  done: false,
                  interval: 10,
                  intervalSec: 10,
                  workSeconds: 0,
                },
              ],
            },
          ],
        },
      ],
    };
    const steps = sessionSteps(workout);
    const onEarlyScrollTarget = vi.fn();
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TrainingProvider>
            <SessionTimer
              workout={workout}
              steps={steps}
              activeStep={steps[0]}
              onCompleteSteps={vi.fn()}
              onEarlyScrollTarget={onEarlyScrollTarget}
            />
          </TrainingProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    const clockEl = screen.getByTestId('interval-clock');
    expect(clockEl).toHaveTextContent('00:06');
    expect(clockEl).not.toHaveClass('timer-countdown-final');

    // Advance to 3s remaining on sub-step 1 (Right side of ex-first). Next sub-step is SAME exercise -> no early scroll target!
    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(clockEl).toHaveTextContent('00:03');
    expect(clockEl).toHaveClass('timer-countdown-final');
    expect(clockEl).toHaveAttribute('data-countdown-final', 'true');
    expect(onEarlyScrollTarget).not.toHaveBeenCalledWith('ex-second');

    // Pause clears the red cue immediately
    fireEvent.click(screen.getByRole('button', { name: 'Pause interval' }));
    expect(clockEl).not.toHaveClass('timer-countdown-final');
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(clockEl).toHaveClass('timer-countdown-final');

    // +30s clears the red cue immediately
    fireEvent.click(screen.getByRole('button', { name: 'Add 30 seconds' }));
    expect(clockEl).toHaveTextContent('00:33');
    expect(clockEl).not.toHaveClass('timer-countdown-final');

    // Next advances to sub-step 2 (Left side of ex-first, 6s)
    fireEvent.click(screen.getByRole('button', { name: 'Next step' }));
    expect(clockEl).toHaveTextContent('00:06');
    expect(clockEl).not.toHaveClass('timer-countdown-final');

    // Advance to 3s remaining on final sub-step -> red cue ON + emits 'ex-second' once
    act(() => {
      vi.advanceTimersByTime(3_000);
    });
    expect(clockEl).toHaveTextContent('00:03');
    expect(clockEl).toHaveClass('timer-countdown-final');
    expect(onEarlyScrollTarget).toHaveBeenCalledWith('ex-second');
    const callsAt3 = onEarlyScrollTarget.mock.calls.filter((c) => c[0] === 'ex-second').length;
    expect(callsAt3).toBe(1);

    // Advance to 2s and 1s -> stays red, does NOT re-emit 'ex-second'
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(clockEl).toHaveTextContent('00:02');
    expect(clockEl).toHaveClass('timer-countdown-final');
    act(() => {
      vi.advanceTimersByTime(1_000);
    });
    expect(clockEl).toHaveTextContent('00:01');
    expect(clockEl).toHaveClass('timer-countdown-final');
    expect(onEarlyScrollTarget.mock.calls.filter((c) => c[0] === 'ex-second').length).toBe(1);
  });

  it('plays Rest steps with Rest phase label, +30s countdown sync, and red 3-2-1 cue', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-28T12:00:00Z'));
    const restWorkout: Scheduled = {
      id: 'w-rest-cue',
      name: 'Rest Cue Test',
      category: 'Movement',
      date: '2026-12-28',
      athleteId: '1',
      completed: false,
      blocks: [
        {
          id: 'blk-rest-1',
          kind: 'rest',
          restSeconds: 10,
          title: 'Rest',
          exercise: 'Rest',
          percent: null,
          effort: 'Rest',
          roundInterval: null,
          sets: [],
        },
        {
          id: 'blk-after',
          blockType: 'list',
          exercise: 'Dead Bug',
          percent: null,
          effort: 'MP',
          effortMode: 'MP',
          roundInterval: null,
          sets: [
            { reps: 1, weight: null, weightSource: null, done: false, interval: 20, intervalSec: 20, workSeconds: 0 },
          ],
        },
      ],
    };

    const steps = sessionSteps(restWorkout);
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TrainingProvider>
            <SessionTimer
              workout={restWorkout}
              steps={steps}
              activeStep={steps[0]}
              onCompleteSteps={vi.fn()}
            />
          </TrainingProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Rest');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('00:10');
    expect(screen.getByTestId('session-total')).toHaveTextContent('00:30');

    // +30s adds 30s to both Rest countdown and Session countdown
    fireEvent.click(screen.getByRole('button', { name: 'Add 30 seconds' }));
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('00:40');
    expect(screen.getByTestId('session-total')).toHaveTextContent('01:00');

    // Advance to 3s remaining -> red cue
    act(() => {
      vi.advanceTimersByTime(37_000);
    });
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('00:03');
    expect(screen.getByTestId('interval-clock')).toHaveClass('timer-countdown-final');
  });
});
