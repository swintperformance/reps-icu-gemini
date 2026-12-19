import { QueryClient } from '@tanstack/react-query';
import { RouterProvider, createMemoryHistory, createRouter } from '@tanstack/react-router';
import { act } from '@testing-library/react';
import type { ReactNode } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { routeTree } from '@/routeTree.gen';
import { Route as RootRoute } from '@/routes/__root';

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = ResizeObserverStub;

vi.mock('@/integrations/supabase/client', () => ({
  supabase: {
    auth: {
      getUser: vi.fn().mockResolvedValue({ data: { user: null }, error: null }),
      getSession: vi.fn().mockResolvedValue({ data: { session: null }, error: null }),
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

async function makeRouterApp(path: string) {
  const queryClient = new QueryClient();
  const router = createRouter({
    routeTree,
    context: { queryClient },
    history: createMemoryHistory({ initialEntries: [path] }),
    defaultPreloadStaleTime: 0,
  });
  await router.load();
  return router;
}

describe('Real Router + Outlet SSR hydration parity', () => {
  const rootOptions = RootRoute.options as unknown as {
    shellComponent?: ((props: { children: ReactNode }) => ReactNode) | undefined;
  };
  const originalShell = rootOptions.shellComponent;

  beforeAll(() => {
    rootOptions.shellComponent = ({ children }: { children: ReactNode }) => <>{children}</>;
  });

  afterAll(() => {
    if (originalShell) rootOptions.shellComponent = originalShell;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.restoreAllMocks();
  });

  it.each([
    '/',
    '/athletes',
    '/calendar',
    '/programs',
    '/workouts',
    '/exercises',
    '/athlete',
    '/settings',
    '/auth',
    '/reset-password',
  ])('hydrates %s via RouterProvider and Outlet without attribute or text mismatches', async (path) => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 11, 5, 1, 0, 0));
    const ssrRouter = await makeRouterApp(path);
    const ssrHtml = renderToString(<RouterProvider router={ssrRouter} />);

    vi.setSystemTime(new Date(2026, 11, 4, 21, 0, 0));
    const clientRouter = await makeRouterApp(path);

    const container = document.createElement('div');
    container.innerHTML = ssrHtml;
    document.body.appendChild(container);

    const errorSpy = vi.spyOn(console, 'error').mockImplementation(() => {});
    let root: ReturnType<typeof hydrateRoot> | undefined;

    act(() => {
      root = hydrateRoot(container, <RouterProvider router={clientRouter} />);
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
