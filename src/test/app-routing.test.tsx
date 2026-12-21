import { QueryClient } from "@tanstack/react-query";
import { createRouter, rootRouteId } from "@tanstack/react-router";
import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { STALE_RELOAD_STORAGE_KEY } from "@/lib/route-error-recovery";
import { routeTree } from "@/routeTree.gen";
import { ErrorComponent } from "@/routes/__root";

const mockInvalidate = vi.fn();
vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    useRouter: () => ({ invalidate: mockInvalidate }),
  };
});

// Match routes without running loaders or rendering: loaders may need a server or
// network the test run lacks, and jsdom never loads the stylesheets React waits on.
describe("App routing", () => {
  afterEach(() => {
    window.sessionStorage.clear();
    vi.restoreAllMocks();
  });

  it("matches a page for / instead of falling back to not found", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    const matches = router.matchRoutes("/");

    expect(matches.at(-1)?.routeId).not.toBe(rootRouteId);
  });

  it("matches /auth, /reset-password, and /blocks routes", () => {
    const router = createRouter({ routeTree, context: { queryClient: new QueryClient() } });

    expect(router.matchRoutes("/auth").at(-1)?.routeId).toBe("/auth");
    expect(router.matchRoutes("/join").at(-1)?.routeId).toBe("/join");
    expect(router.matchRoutes("/reset-password").at(-1)?.routeId).toBe("/reset-password");
    expect(router.matchRoutes("/blocks").at(-1)?.routeId).toBe("/blocks");
  });

  it("offers reload recovery instead of generic crash message for stale module script failures", () => {
    // Seed a recent reload attempt so cooldown triggers the manual reload prompt in jsdom
    window.sessionStorage.setItem(STALE_RELOAD_STORAGE_KEY, String(Date.now()));
    const error = new TypeError("Importing a module script failed.");

    render(<ErrorComponent error={error} reset={vi.fn()} />);

    expect(screen.getByRole("heading", { name: /App update available/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Reload page/i })).toBeTruthy();
    expect(screen.queryByRole("heading", { name: /This page didn't load/i })).toBeNull();
  });

  it("renders the standard error UI for non-module errors", () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const error = new Error("Unexpected state failure");

    render(<ErrorComponent error={error} reset={vi.fn()} />);

    expect(screen.getByRole("heading", { name: /This page didn't load/i })).toBeTruthy();
    expect(screen.getByRole("button", { name: /Try again/i })).toBeTruthy();
  });
});
