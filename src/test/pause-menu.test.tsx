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
});
