import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/components/auth-context';
import { SessionTimer } from '@/components/session-timer';
import { TrainingProvider } from '@/components/training-context';
import { sessionSteps } from '@/lib/session-timer';
import { assignProgram, sampleAthletes, samplePrograms } from '@/lib/training';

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

  return { onEndWorkout, onDiscardWorkout };
}

describe('Pause menu during active workout', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('freezes only the Interval timer while the Session timer keeps running continuously, and opens Resume / End / Discard menu', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00.000Z'));

    renderTimer();

    // Advance 10 seconds before pausing
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(screen.getByTestId('session-total')).toHaveTextContent('00:10');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('01:35');

    // Tap Pause
    fireEvent.click(screen.getByRole('button', { name: 'Pause interval' }));

    // Pause menu opens with Resume, End, and Discard
    expect(screen.getByTestId('pause-menu')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Resume' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'End' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Discard' })).toBeInTheDocument();
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Interval · Paused');

    // Advance 12 seconds while paused -> Session continues to 00:22, Interval remains frozen at 01:35
    act(() => {
      vi.advanceTimersByTime(12_000);
    });
    expect(screen.getByTestId('session-total')).toHaveTextContent('00:22');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('01:35');

    // Resume closes pause menu and resumes Interval from 01:35 while Session kept running
    fireEvent.click(screen.getByRole('button', { name: 'Resume' }));
    expect(screen.queryByTestId('pause-menu')).not.toBeInTheDocument();
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Interval');

    act(() => {
      vi.advanceTimersByTime(5_000);
    });
    expect(screen.getByTestId('session-total')).toHaveTextContent('00:27');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('01:30');
  });

  it('handles End confirmation: No keeps Interval paused and returns to Pause menu; Yes ends workout', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00.000Z'));

    const { onEndWorkout } = renderTimer();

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

    // Cancel ("No") -> stays in pause menu, Interval still frozen, Session keeps running
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(onEndWorkout).not.toHaveBeenCalled();
    expect(screen.getByTestId('pause-menu')).toBeInTheDocument();
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Interval · Paused');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('01:40');
    expect(screen.getByTestId('session-total')).toHaveTextContent('00:11');

    // Confirm ("Yes")
    fireEvent.click(screen.getByRole('button', { name: 'End' }));
    fireEvent.click(screen.getByRole('button', { name: 'Yes' }));
    expect(onEndWorkout).toHaveBeenCalledTimes(1);
  });

  it('handles Discard confirmation: No keeps Interval paused and returns to Pause menu; Yes discards workout', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-11-23T12:00:00.000Z'));

    const { onDiscardWorkout } = renderTimer();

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

    // Cancel ("No") -> stays in pause menu, Interval still frozen, Session keeps running
    fireEvent.click(screen.getByRole('button', { name: 'No' }));
    expect(onDiscardWorkout).not.toHaveBeenCalled();
    expect(screen.getByTestId('pause-menu')).toBeInTheDocument();
    expect(screen.getByTestId('interval-mode')).toHaveTextContent('Interval · Paused');
    expect(screen.getByTestId('interval-clock')).toHaveTextContent('01:40');
    expect(screen.getByTestId('session-total')).toHaveTextContent('00:09');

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
    const sideBadge = screen.getByTestId('interval-side-badge');
    const clockEl = screen.getByTestId('interval-clock');
    const nextBtn = screen.getByRole('button', { name: 'Next step' });
    // Badge, timer readout, and Next button all live inside the single non-wrapping right row
    expect(rightControls).toContainElement(sideBadge);
    expect(rightControls).toContainElement(clockEl);
    expect(rightControls).toContainElement(nextBtn);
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
});
