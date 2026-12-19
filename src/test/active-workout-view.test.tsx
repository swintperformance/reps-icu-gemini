import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/components/auth-context';
import { TrainingApp } from '@/components/training-app';
import { TrainingProvider } from '@/components/training-context';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = ResizeObserverStub;

vi.mock('@tanstack/react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) => <a {...props}>{children}</a>,
    useRouter: () => ({ invalidate: vi.fn() }),
    useNavigate: () => vi.fn(),
  };
});

const mockHolder = vi.hoisted(() => ({ current: null as null | ReturnType<typeof import('./mock-supabase-workspace').createMockSupabase> }));

vi.mock('@/integrations/supabase/client', async () => {
  const { createMockSupabase } = await import('./mock-supabase-workspace');
  mockHolder.current = createMockSupabase('athlete');
  return { supabase: mockHolder.current.supabase };
});

describe('Active workout view', () => {
  beforeEach(() => {
    mockHolder.current?.store.reset('athlete');
  });

  it('keeps the Pre-Workout Overview screen and removes Workout/Week/Block toggle inside the Active Workout screen', async () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TrainingProvider>
            <TrainingApp page="Athlete companion" />
          </TrainingProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    const workoutButtons = await screen.findAllByRole('button', { name: /Lower Body Strength/i });
    fireEvent.click(workoutButtons[0]!);

    // Pre-Workout Overview opens with projected duration, mesocycle overview, and Start Workout button
    expect(screen.getByTestId('projected-duration')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Mesocycle progression overview' })).toBeInTheDocument();

    const startBtn = screen.getByRole('button', { name: /Start Workout/i });
    fireEvent.click(startBtn);

    // Active Workout screen renders live timer and active workout controls, without any Workout/Week/Block zoom toggle
    expect(screen.getByTestId('session-total')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Pause interval' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Workout zoom level' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Microcycle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Mesocycle' })).not.toBeInTheDocument();
  });
});
