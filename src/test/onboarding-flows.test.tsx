import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthProvider } from '@/components/auth-context';
import { TrainingApp } from '@/components/training-app';
import { TrainingProvider } from '@/components/training-context';
import { AccountSettings } from '@/components/account-settings';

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
    Link: ({
      children,
      to,
      search,
      ...props
    }: { children: ReactNode; to?: string; search?: Record<string, string> } & Record<string, unknown>) => {
      const qs = search ? `?${new URLSearchParams(search).toString()}` : '';
      return (
        <a href={`${to ?? '/'}${qs}`} {...props}>
          {children}
        </a>
      );
    },
    useRouter: () => ({ invalidate: vi.fn() }),
    useNavigate: () => vi.fn(),
  };
});

const mockHolder = vi.hoisted(() => ({
  current: null as null | ReturnType<
    typeof import('./mock-supabase-workspace').createMockSupabase
  >,
}));

vi.mock('@/integrations/supabase/client', async () => {
  const { createMockSupabase } = await import('./mock-supabase-workspace');
  mockHolder.current = createMockSupabase('athlete');
  return { supabase: mockHolder.current.supabase };
});

function renderWithProviders(node: ReactNode) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TrainingProvider>{node}</TrainingProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe('Dual auth landing page, opt-in Coach Dashboard, and session separation', () => {
  beforeEach(() => {
    mockHolder.current?.store.reset('athlete');
  });

  it('shows feature-first landing page and hides account path selector on Sign In (shows only on Sign Up)', async () => {
    if (mockHolder.current) mockHolder.current.store.user = null;

    renderWithProviders(<TrainingApp page="Dashboard" />);

    await waitFor(() => {
      expect(screen.getByTestId('landing-feature-sections')).toBeTruthy();
    });

    // Feature-first order: 1) Athlete Platform, 2) Stress Metrics, 3) Coaching Program Builder
    const featureHeadings = screen
      .getByTestId('landing-feature-sections')
      .querySelectorAll('h2');
    expect(Array.from(featureHeadings).map((h) => h.textContent)).toEqual([
      'Athlete Platform',
      'Stress Metrics',
      'Coaching Program Builder',
    ]);

    // Header keeps only "Have a coach invite?" and a single "Sign In" button (no duplicate Sign Up)
    const header = document.querySelector('header.landing-nav');
    expect(header).toBeTruthy();
    expect(header?.textContent).toContain('Have a coach invite?');
    expect(header?.querySelectorAll('button').length).toBe(1);
    expect(header?.querySelector('button')?.textContent?.trim()).toBe('Sign In');

    // Feature highlights appear directly above the Sign In / Sign Up auth card
    const featuresEl = screen.getByTestId('landing-feature-sections');
    const authCardEl = document.getElementById('landing-auth-card');
    expect(authCardEl).toBeTruthy();
    expect(
      featuresEl.compareDocumentPosition(authCardEl!) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();

    // Sign In must NOT render path selector
    expect(screen.queryByTestId('auth-portal-paths')).toBeNull();

    // Sign Up MUST render Athlete, Self-Coached, and Coach path selector
    fireEvent.click(screen.getByRole('tab', { name: 'Sign Up' }));
    expect(screen.getByTestId('auth-portal-paths')).toBeTruthy();
    expect(screen.getByTestId('auth-path-athlete')).toBeTruthy();
    expect(screen.getByTestId('auth-path-self_coached')).toBeTruthy();
    expect(screen.getByTestId('auth-path-coach')).toBeTruthy();

    fireEvent.click(screen.getByTestId('auth-path-self_coached'));
    expect(screen.getByRole('heading', { name: /Join as Self-Coached Athlete/i })).toBeTruthy();

    fireEvent.click(screen.getByTestId('auth-path-athlete'));
    expect(screen.getByLabelText(/Coach invite code/i)).toBeTruthy();
  });

  it('shows Copy Invite Link, QR Code modal, and Add Athlete modal on Coach Dashboard', async () => {
    mockHolder.current?.store.reset('coach');
    renderWithProviders(<TrainingApp page="Dashboard" />);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Copy Invite Link/i })).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /QR Code/i }));
    await waitFor(() => {
      expect(screen.getByTestId('coach-invite-qr-modal')).toBeTruthy();
    });
    fireEvent.click(screen.getByRole('button', { name: /Done/i }));

    fireEvent.click(screen.getByRole('button', { name: /Add Athlete/i }));
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: /Add an athlete/i })).toBeTruthy();
    });
    expect(screen.getByPlaceholderText('athlete@example.com')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Add \/ Invite Athlete/i })).toBeTruthy();
  });

  it('shows Enable Coach Dashboard on athlete settings and upgrades role to both via RPC', async () => {
    const onNotice = vi.fn();
    renderWithProviders(<AccountSettings onNotice={onNotice} />);

    await waitFor(() => {
      expect(screen.getByTestId('enable-coach-dashboard-card')).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: /Enable Coach Dashboard/i }));

    await waitFor(() => {
      expect(onNotice).toHaveBeenCalledWith(
        'Coach Dashboard enabled. You can now switch between Coach and Athlete views.',
      );
    });
    expect(screen.queryByTestId('enable-coach-dashboard-card')).toBeNull();
    expect(screen.getByTestId('coach-invite-card')).toBeTruthy();
    expect(screen.getByRole('button', { name: /QR Code/i })).toBeTruthy();
  });

  it('shows session source filter and Enable Coach Dashboard banner inside Athlete companion', async () => {
    renderWithProviders(<TrainingApp page="Athlete companion" />);

    await waitFor(() => {
      expect(screen.getByTestId('athlete-enable-coach-banner')).toBeTruthy();
    });
    expect(screen.getByTestId('session-source-filter')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Coach assigned' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Personal drafts' })).toBeTruthy();
  });
});
