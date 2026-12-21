import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { AuthProvider } from "@/components/auth-context";
import { TrainingProvider } from "@/components/training-context";
import { AthleteReportsView, CoachReportsView } from "@/components/reports-panel";
import { sampleAthletes } from "@/lib/training";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) => (
      <a {...props}>{children}</a>
    ),
    useRouter: () => ({ invalidate: vi.fn() }),
    useNavigate: () => vi.fn(),
  };
});

const mockHolder = vi.hoisted(() => ({
  current: null as null | ReturnType<
    typeof import("./mock-supabase-workspace").createMockSupabase
  >,
}));

vi.mock("@/integrations/supabase/client", async () => {
  const { createMockSupabase } = await import("./mock-supabase-workspace");
  mockHolder.current = createMockSupabase("coach");
  return { supabase: mockHolder.current.supabase };
});

function renderWithProviders(ui: ReactNode) {
  const queryClient = new QueryClient();
  return render(
    <QueryClientProvider client={queryClient}>
      <AuthProvider>
        <TrainingProvider>{ui}</TrainingProvider>
      </AuthProvider>
    </QueryClientProvider>,
  );
}

describe("Unified Projected vs. Completed Reports", () => {
  beforeEach(() => {
    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }
    mockHolder.current?.store.reset("coach");
    const coachId = "00000000-0000-4000-8000-000000000001";
    const firstAthlete = sampleAthletes[0]!;
    mockHolder.current?.store.tables["max_review_queue"]?.push({
      id: "rev-test-1",
      athlete_id: firstAthlete.id,
      exercise_name: "Back Squat",
      test_mode: "rep_out",
      unit: "lb",
      current_one_rm: firstAthlete.maxes["Back Squat"] ?? 300,
      proposed_one_rm: 345,
      flag_reason: "[warning:large_jump] +15% vs saved 1RM",
      status: "pending",
      reviewed_at: null,
      reviewed_by: null,
      created_at: "2026-11-25T10:00:00Z",
    });
    const firstScheduled = mockHolder.current?.store.tables["scheduled_workouts"]?.[0];
    if (firstScheduled && Array.isArray(firstScheduled["prescribed_blocks"])) {
      const logged = structuredClone(firstScheduled["prescribed_blocks"]) as Array<{
        sets?: Array<{ done?: boolean; weight?: number | null; reps?: number; rir?: number }>;
      }>;
      if (logged[0]?.sets?.[0]) {
        logged[0].sets[0].done = true;
        logged[0].sets[0].weight = 225;
        logged[0].sets[0].reps = 5;
        logged[0].sets[0].rir = 2;
      }
      firstScheduled["logged_blocks"] = logged;
      firstScheduled["completed_at"] = "2026-11-24T17:00:00Z";
    }
    if (mockHolder.current?.store.user) {
      mockHolder.current.store.user.id = coachId;
    }
  });

  it("renders CoachReportsView with athlete selector, comparison table, aligned Week/Progression tabs, and pending 1RM review", async () => {
    const onNotice = vi.fn();
    renderWithProviders(<CoachReportsView today="2026-12-01" onNotice={onNotice} />);

    await screen.findByTestId("coach-reports-view");
    await screen.findByTestId("coach-comparison-table");
    expect(screen.getByLabelText("Select athlete for reports")).toBeInTheDocument();
    expect(screen.getByTestId("reports-pillar-balance")).toBeInTheDocument();
    expect(screen.getByTestId("reports-daily-chart")).toBeInTheDocument();
    expect(screen.getByTestId("pending-1rm-reviews-panel")).toBeInTheDocument();
    expect(screen.getAllByText(/Back Squat/i).length).toBeGreaterThan(0);

    const breakdownHeading = screen.getByTestId("reports-aligned-breakdown");
    const weekSummary = breakdownHeading.querySelector("p")?.textContent;

    fireEvent.click(screen.getByRole("tab", { name: "LOAD PROGRESSION VIEW" }));
    await screen.findByTestId("reports-progression-table");
    const progSummary = breakdownHeading.querySelector("p")?.textContent;
    expect(progSummary).toBe(weekSummary);

    const select = screen.getByLabelText("Select athlete for reports") as HTMLSelectElement;
    const secondOption = select.options[1];
    if (secondOption) {
      fireEvent.change(select, { target: { value: secondOption.value } });
      await waitFor(() => {
        expect(select.value).toBe(secondOption.value);
      });
    }
  });

  it("renders AthleteReportsView with adherence KPIs, e1RMs, pending reviews, and recent logged sets", async () => {
    renderWithProviders(
      <AthleteReportsView athlete={sampleAthletes[0]!} today="2026-12-01" />,
    );

    await screen.findByTestId("athlete-reports-view");
    expect(screen.getByTestId("athlete-kpi-stress")).toBeInTheDocument();
    expect(screen.getByTestId("athlete-kpi-volume")).toBeInTheDocument();
    expect(screen.getByTestId("athlete-kpi-adherence")).toBeInTheDocument();
    expect(screen.getByTestId("athlete-current-maxes")).toBeInTheDocument();
    expect(screen.getByTestId("athlete-pending-reviews")).toBeInTheDocument();
    expect(screen.getByTestId("athlete-recent-sets")).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByTestId("athlete-pending-reviews")).toHaveTextContent(/1 pending/i);
      const recentTable = screen.getByTestId("athlete-recent-sets");
      expect(within(recentTable).getByText("Weight")).toBeInTheDocument();
      expect(within(recentTable).getByText("Reps")).toBeInTheDocument();
      expect(within(recentTable).getByText("225 lb")).toBeInTheDocument();
      expect(within(recentTable).getByText("5")).toBeInTheDocument();
    });
  });
});
