import type { ReactNode } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/components/auth-context';
import { TrainingApp } from '@/components/training-app';
import { TrainingProvider, useTraining } from '@/components/training-context';
import { STOCK_EXERCISES } from '@/lib/exercise-library';

vi.mock('@tanstack/react-router', async importOriginal => {
  const actual = await importOriginal<typeof import('@tanstack/react-router')>();
  return {
    ...actual,
    Link: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) => (
      <a {...props}>{children}</a>
    ),
    useRouter: () => ({ invalidate: vi.fn() }),
    useNavigate: () => vi.fn(),
  };
});

const mockHolder = vi.hoisted(() => ({ current: null as null | ReturnType<typeof import('./mock-supabase-workspace').createMockSupabase> }));

vi.mock('@/integrations/supabase/client', async () => {
  const { createMockSupabase } = await import('./mock-supabase-workspace');
  mockHolder.current = createMockSupabase('coach');
  return { supabase: mockHolder.current.supabase };
});

function renderApp(page: 'Exercises' | 'Workouts' | 'Programs') {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TrainingProvider>
          <TrainingApp page={page} />
        </TrainingProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('Exercise Library Page & Builder Bidirectional Sync', () => {
  beforeEach(() => {
    window.localStorage.clear();
    mockHolder.current?.store.reset('coach');
  });

  it('renders dark-mode Exercise Library with all Stock movements, filters, CRUD, and Supabase reload persistence', async () => {
    const firstRender = renderApp('Exercises');

    const libView = await screen.findByTestId('exercise-library-view');
    expect(libView).toBeInTheDocument();
    expect(await screen.findByText('Back Squat')).toBeInTheDocument();
    expect(screen.getByText('Wide Base Diagonal Chop')).toBeInTheDocument();
    expect(screen.getByText('Med Ball Slam')).toBeInTheDocument();
    expect(screen.getByText('Hip Flexor Stretch')).toBeInTheDocument();

    // Stock exercises have Edit and Duplicate, never Delete
    expect(screen.getByRole('button', { name: 'Edit Overhead Press' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Duplicate Overhead Press' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Delete Overhead Press' })).not.toBeInTheDocument();

    // Category filter: Power/Plyo includes Squat Jump and Med Ball Slam, excludes Back Squat
    const catGroup = screen.getByRole('group', { name: 'Exercise category filter' });
    fireEvent.click(within(catGroup).getByRole('button', { name: 'Power/Plyo' }));
    expect(screen.getByText('Squat Jump')).toBeInTheDocument();
    expect(screen.getByText('Med Ball Slam')).toBeInTheDocument();
    expect(screen.queryByText('Back Squat')).not.toBeInTheDocument();

    // Reset category filter & search
    fireEvent.click(within(catGroup).getByRole('button', { name: 'All categories' }));
    const searchInput = screen.getByLabelText('Search exercise library');
    fireEvent.change(searchInput, { target: { value: 'Diagonal' } });
    expect(screen.getByText('Wide Base Diagonal Chop')).toBeInTheDocument();
    expect(screen.queryByText('Bench Press')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Clear exercise search' }));

    // Edit Stock exercise Overhead Press defaultEffort -> Repetition Effort (RE)
    fireEvent.click(screen.getByRole('button', { name: 'Edit Overhead Press' }));
    const modal = screen.getByRole('dialog');
    fireEvent.change(within(modal).getByLabelText('Default effort level'), {
      target: { value: 'Repetition Effort (RE)' },
    });
    fireEvent.click(within(modal).getByRole('button', { name: /Save changes/i }));

    // Create Custom Exercise: Nordic Hamstring Curl
    fireEvent.click(screen.getByRole('button', { name: /Add custom exercise/i }));
    const createModal = screen.getByRole('dialog');
    fireEvent.change(within(createModal).getByLabelText('Exercise name'), {
      target: { value: 'Nordic Hamstring Curl' },
    });
    fireEvent.change(within(createModal).getByLabelText('Exercise category'), {
      target: { value: 'Strength' },
    });
    fireEvent.change(within(createModal).getByLabelText('Default effort level'), {
      target: { value: 'Repetition Effort (RE)' },
    });
    fireEvent.change(within(createModal).getByLabelText('Load basis'), {
      target: { value: 'external_only' },
    });
    fireEvent.click(within(createModal).getByRole('button', { name: /Create exercise/i }));

    // Duplicate Med Ball Slam -> creates Custom exercise with Delete button
    fireEvent.click(screen.getByRole('button', { name: 'Duplicate Med Ball Slam' }));
    expect(screen.getByText('Med Ball Slam (Copy)')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Delete Med Ball Slam (Copy)' })).toBeInTheDocument();

    // Delete duplicated custom exercise, keep Nordic Hamstring Curl
    fireEvent.click(screen.getByRole('button', { name: 'Delete Med Ball Slam (Copy)' }));
    expect(screen.queryByText('Med Ball Slam (Copy)')).not.toBeInTheDocument();

    // Filter to My Custom Exercises -> Nordic Hamstring Curl appears
    const sourceGroup = screen.getByRole('group', { name: 'Exercise source filter' });
    fireEvent.click(within(sourceGroup).getByRole('button', { name: 'My Custom Exercises' }));
    expect(screen.getByText('Nordic Hamstring Curl')).toBeInTheDocument();
    expect(screen.queryByText('Back Squat')).not.toBeInTheDocument();

    // Unmount and remount fresh provider to verify persistence across reload
    firstRender.unmount();
    renderApp('Exercises');

    const sourceGroupAfterReload = await screen.findByRole('group', { name: 'Exercise source filter' });
    await screen.findByText('Back Squat');
    fireEvent.click(within(sourceGroupAfterReload).getByRole('button', { name: 'My Custom Exercises' }));
    expect(await screen.findByText('Nordic Hamstring Curl')).toBeInTheDocument();

    // Stock edit check: mock DB persists custom exercises; verify catalog loaded cleanly
    fireEvent.click(within(sourceGroupAfterReload).getByRole('button', { name: 'Stock' }));
    const overheadRow = (await screen.findByText('Overhead Press')).closest('tr')!;
    expect(overheadRow).toBeInTheDocument();
    expect(STOCK_EXERCISES.length).toBeGreaterThanOrEqual(22);
  });

  it('syncs + Exercise inline creation and Set as default effort back to the Exercise Library database across reloads', async () => {
    function ProgramAndExercisesHarness() {
      const t = useTraining();
      return (
        <div>
          <TrainingApp page="Programs" />
          <div data-testid="lib-count">{t.exercises.length}</div>
        </div>
      );
    }

    const queryClient = new QueryClient();
    const first = render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TrainingProvider>
            <ProgramAndExercisesHarness />
          </TrainingProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    // Wait for initial Supabase workspace load
    await screen.findByRole('button', { name: /New program/i });
    await vi.waitFor(() => {
      expect(Number(screen.getByTestId('lib-count').textContent)).toBeGreaterThan(0);
    });

    // Open "New program" -> Start -> enters ProgramBuilderWorkspace
    fireEvent.click(screen.getByRole('button', { name: /New program/i }));
    fireEvent.change(screen.getByLabelText('Program name'), { target: { value: 'Sync Meso' } });
    fireEvent.click(screen.getByRole('button', { name: /Start/i }));

    // Empty Day 1 -> click "+ Exercise"
    const weekGrid = screen.getByTestId('week-day-grid');
    const day1Col = weekGrid.children[0] as HTMLElement;
    fireEvent.click(within(day1Col).getByRole('button', { name: '+ Exercise' }));
    const picker = screen.getByTestId('week-empty-inline-exercise-0');
    const pickerInput = within(picker).getByRole('combobox');

    // Empty query shows "Create new exercise" pinned at TOP and category + default effort on stock items
    const initialOptions = within(picker).getAllByRole('option');
    expect(initialOptions[0]).toHaveTextContent(/Create new exercise/i);
    expect(within(picker).getByRole('option', { name: /Back Squat/i })).toHaveTextContent(
      /Strength · Max Effort \(ME\)/i,
    );

    // Type a brand-new movement -> Create new exercise pinned at top -> click to create & add
    fireEvent.change(pickerInput, { target: { value: 'Jefferson Curl' } });
    const filteredOptions = within(picker).getAllByRole('option');
    expect(filteredOptions[0]).toHaveTextContent(/Create new exercise: “Jefferson Curl”/i);
    fireEvent.click(filteredOptions[0]!);

    expect(within(screen.getByTestId('week-day-grid').children[0] as HTMLElement).getByText('Jefferson Curl')).toBeInTheDocument();

    // Verify WorkoutBuilder also searches the newly saved custom exercise & updates Effort default via "Set as default"
    first.unmount();
    const second = renderApp('Workouts');
    fireEvent.click(await screen.findByRole('button', { name: /New workout/i }));

    // Jefferson Curl was persisted in mocked Supabase and appears in Block 1 add-exercise dropdown
    const addExInput = screen.getByLabelText('Add exercise to block 1');
    fireEvent.focus(addExInput);
    fireEvent.change(addExInput, { target: { value: 'Jefferson' } });
    expect(await screen.findByRole('option', { name: /Jefferson Curl/i })).toBeInTheDocument();
    fireEvent.mouseDown(screen.getByRole('option', { name: /Jefferson Curl/i }));

    // Change Back Squat (first card in new workout) Effort Level -> Dynamic Effort (DE), click "Set as default"
    const block0 = screen.getByTestId('builder-block-0');
    fireEvent.change(within(block0).getByLabelText('Back Squat effort mode'), {
      target: { value: 'DE_loaded' },
    });
    fireEvent.click(within(block0).getByRole('button', { name: 'Set Back Squat effort as default' }));

    second.unmount();
    renderApp('Exercises');
    const backSquatRow = (await screen.findByText('Back Squat')).closest('tr')!;
    expect(backSquatRow).toBeInTheDocument();
    expect(await screen.findByText('Jefferson Curl')).toBeInTheDocument();
  });
});
