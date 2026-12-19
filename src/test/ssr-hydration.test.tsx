import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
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

function makeApp(
  page: 'Dashboard' | 'Athletes' | 'Calendar' | 'Programs' | 'Workouts' | 'Exercises' | 'Athlete companion' | 'Settings',
) {
  const queryClient = new QueryClient();
  return (
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TrainingProvider>
          <TrainingApp page={page} />
        </TrainingProvider>
      </AuthProvider>
    </QueryClientProvider>
  );
}

describe('SSR hydration parity across timezones', () => {
  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    'Dashboard',
    'Athletes',
    'Calendar',
    'Programs',
    'Workouts',
    'Exercises',
    'Athlete companion',
    'Settings',
  ] as const)(
    'hydrates %s without mismatch even when server and client dates differ',
    (page) => {
      // Simulate server rendering on 2026-12-05 (e.g. UTC after 4pm PST)
      vi.useFakeTimers();
      vi.setSystemTime(new Date(2026, 11, 5, 1, 0, 0));
      const ssrHtml = renderToString(makeApp(page));

      // Simulate client hydrating on 2026-12-04 (e.g. PST local calendar day)
      vi.setSystemTime(new Date(2026, 11, 4, 21, 0, 0));

      const container = document.createElement('div');
      container.innerHTML = ssrHtml;
      document.body.appendChild(container);

      const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
      let root: ReturnType<typeof hydrateRoot> | undefined;

      act(() => {
        root = hydrateRoot(container, makeApp(page));
      });

      const hydrationErrors = errorSpy.mock.calls
        .map(call => call.map(String).join(' '))
        .filter(msg => /hydration|did not match|mismatch/i.test(msg));
      expect(hydrationErrors).toEqual([]);

      act(() => {
        root?.unmount();
      });
      container.remove();
    },
  );

  it('hydrates cleanly even when browser tools inject style or extension attributes on inputs before hydration', () => {
    const ssrHtml = renderToString(makeApp('Dashboard'));
    const container = document.createElement('div');
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);

    const searchInput = container.querySelector('input[aria-label="Search workspace"]');
    expect(searchInput).not.toBeNull();
    searchInput?.setAttribute('style', 'caret-color: transparent');
    searchInput?.setAttribute('data-lastpass-icon-added', 'true');

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let root: ReturnType<typeof hydrateRoot> | undefined;

    act(() => {
      root = hydrateRoot(container, makeApp('Dashboard'));
    });

    const hydrationErrors = errorSpy.mock.calls
      .map(call => call.map(String).join(' '))
      .filter(msg => /hydration|did not match|mismatch/i.test(msg));
    expect(hydrationErrors).toEqual([]);

    act(() => {
      root?.unmount();
    });
    container.remove();
  });
});
