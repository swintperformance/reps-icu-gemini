import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { CoachDashboardView } from "@/components/coach-dashboard-view";
import { DEFAULT_MEMBERSHIP_TIERS } from "@/lib/coach-crm";
import type { Athlete, PendingOneRmReview, Program, Scheduled } from "@/lib/training";

class ResizeObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}
globalThis.ResizeObserver = ResizeObserverStub;

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({
      children,
      to,
      search,
      ...props
    }: {
      children: ReactNode;
      to?: string;
      search?: Record<string, string>;
    } & Record<string, unknown>) => {
      const qs = search ? `?${new URLSearchParams(search).toString()}` : "";
      return (
        <a href={`${to ?? "/"}${qs}`} {...props}>
          {children}
        </a>
      );
    },
  };
});

const crmMocks = vi.hoisted(() => ({
  fetchMembershipTiers: vi.fn(),
  fetchAthleteProgramAssignments: vi.fn(),
  updateAthleteActiveStatusInSupabase: vi.fn(),
  updateAthleteCrmProfileInSupabase: vi.fn(),
  fetchCoachDashboardMetricsRpc: vi.fn(),
  fetchCoachAnalyticsV1: vi.fn(),
}));

vi.mock("@/lib/supabase-crm", () => crmMocks);

const athletes: Athlete[] = [
  {
    id: "a1",
    name: "Maya Lin",
    initials: "ML",
    sport: "Powerlifting",
    dob: "1998-04-12",
    bodyweight: 148,
    unit: "lb",
    roundingIncrement: 5,
    program: "Strength Base",
    maxes: {},
    color: "peach",
    email: "maya@example.com",
    phone: "555-0101",
    crmNotes: "Prep meet in May",
    isActive: true,
    membershipTierId: "tier-paid-a",
  },
  {
    id: "a2",
    name: "Devon Brooks",
    initials: "DB",
    sport: "Track",
    dob: "1997-08-21",
    bodyweight: 175,
    unit: "lb",
    roundingIncrement: 5,
    program: "None",
    maxes: {},
    color: "sky",
    email: "devon@example.com",
    isActive: true,
    membershipTierId: "tier-paid-b",
  },
];

const pendingReviews: PendingOneRmReview[] = [
  {
    id: "rev-1",
    athleteId: "a1",
    athleteName: "Maya Lin",
    workoutId: "w1",
    workoutName: "Lower Test",
    workoutDate: "2027-01-01",
    blockId: "b1",
    itemId: "i1",
    setIndex: 0,
    sourceSetId: "w1:b1:i1:0",
    exercise: "Back squat",
    exerciseId: "ex-1",
    testMode: "rep_out",
    loggedWeight: 225,
    loggedReps: 5,
    rir: 0,
    previousOneRM: 250,
    currentOneRm: 250,
    proposedOneRM: 263,
    suggestedOneRm: 263,
    deltaPercent: 5.2,
    deltaPct: 5.2,
    unit: "lb",
    warnings: [],
    status: "pending",
    submittedAt: "2027-01-01T10:00:00Z",
  },
];

const programs: Program[] = [
  { id: "p1", name: "Strength Base", weeks: 4, blockLength: 4, category: "Strength", days: [] },
];

const scheduled: Scheduled[] = [
  {
    id: "s1",
    athleteId: "a1",
    name: "Day 1",
    category: "Strength",
    blocks: [
      {
        id: "b1",
        title: "Main Lift",
        exercise: "Back squat",
        effort: "ME",
        percent: 80,
        sets: [
          { weight: 200, reps: 5, percent: 80, interval: 120, workSeconds: 0, done: true },
        ],
      },
    ],
    date: "2027-01-02",
    completed: true,
    status: "completed",
  },
  {
    id: "s2",
    athleteId: "a1",
    name: "Day 2",
    category: "Strength",
    blocks: [],
    date: "2027-01-02",
    completed: true,
    status: "partial",
  },
  {
    id: "s3",
    athleteId: "a2",
    name: "Upper Press",
    category: "Strength",
    blocks: [
      {
        id: "b2",
        title: "Press",
        exercise: "Bench press",
        effort: "RE",
        percent: 75,
        sets: [
          { weight: 150, reps: 8, percent: 75, interval: 90, workSeconds: 0, done: true },
        ],
      },
    ],
    date: "2026-12-15",
    completed: true,
    status: "completed",
  },
];

describe("Lean Coach Dashboard & CRM", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    crmMocks.fetchMembershipTiers.mockResolvedValue(DEFAULT_MEMBERSHIP_TIERS);
    crmMocks.fetchAthleteProgramAssignments.mockResolvedValue([
      {
        id: "asg-1",
        athleteId: "a1",
        programId: "p1",
        programTitle: "Strength Base",
        startDate: "2026-12-10",
        endDate: "2027-01-06", // 4 days left from Jan 2, 2027
        status: "active",
      },
    ]);
    crmMocks.updateAthleteActiveStatusInSupabase.mockResolvedValue({ error: null });
    crmMocks.updateAthleteCrmProfileInSupabase.mockResolvedValue({ error: null });
    crmMocks.fetchCoachDashboardMetricsRpc.mockImplementation(
      async ({ fallback }: { fallback: unknown }) => ({ metrics: fallback, error: null }),
    );
    crmMocks.fetchCoachAnalyticsV1.mockImplementation(
      async ({ fallback }: { fallback: unknown }) => ({ analytics: fallback, error: null }),
    );
  });

  it("renders lean dashboard with no hero banner, action queues, CRM table, strict metrics, and Shadow Revenue badge", async () => {
    const onApprove = vi.fn();
    const onReject = vi.fn();
    const onUpdate = vi.fn();
    const onNotice = vi.fn();

    render(
      <CoachDashboardView
        athletes={athletes}
        scheduled={scheduled}
        programs={programs}
        pendingReviews={pendingReviews}
        searchQuery=""
        referenceDate={new Date("2027-01-02T12:00:00")}
        onChangeSearchQuery={vi.fn()}
        onUpdateAthlete={onUpdate}
        onEditAthleteModal={vi.fn()}
        onAssignProgram={vi.fn()}
        onApproveReview={onApprove}
        onRejectReview={onReject}
        onNotice={onNotice}
      />,
    );

    // NO hero banner or Build a program banner
    expect(document.querySelector(".hero")).toBeNull();
    expect(screen.queryByText(/Build a program/i)).toBeNull();

    // Action Queue Strip populates from assignments + max_review_queue
    await waitFor(() => {
      const expiring = screen.getByTestId("todo-bucket-expiring");
      expect(within(expiring).getByText("4 days left")).toBeTruthy();
    });
    const noProg = screen.getByTestId("todo-bucket-no-program");
    expect(within(noProg).getByText("Devon Brooks")).toBeTruthy();

    // Inline 1RM edit + approve
    fireEvent.click(screen.getByRole("button", { name: /Review/i }));
    const e1rmInput = screen.getByLabelText(/Edit 1RM for Maya Lin Back squat/i);
    fireEvent.change(e1rmInput, { target: { value: "270" } });
    fireEvent.click(screen.getByRole("button", { name: /Approve Maya Lin Back squat/i }));
    expect(onApprove).toHaveBeenCalledWith("rev-1", 270);

    // Active / Inactive quick toggle calls profiles.is_active update
    fireEvent.click(screen.getByTestId("active-toggle-a1"));
    await waitFor(() => {
      expect(crmMocks.updateAthleteActiveStatusInSupabase).toHaveBeenCalledWith({
        athleteId: "a1",
        isActive: false,
      });
    });

    // Quick Message deep link
    const msgLink = screen.getByRole("link", { name: "Message Maya Lin" });
    expect(msgLink.getAttribute("href")).toBe("/messages?athlete=a1");

    // Tier filter filters roster table
    fireEvent.change(screen.getByTestId("crm-tier-filter"), {
      target: { value: "Paid Tier B" },
    });
    const table = screen.getByTestId("coach-crm-table");
    expect(within(table).queryByText("Maya Lin")).toBeNull();
    expect(within(table).getByText("Devon Brooks")).toBeTruthy();

    // Shared Global Filters + Billing Metrics tab
    expect(screen.getByTestId("billing-shadow-badge").textContent).toBe(
      "Projected / Unbilled (Shadow Tiers)",
    );
    expect(screen.getByTestId("billing-subview-ytd")).toBeTruthy();
    expect(screen.getByTestId("billing-subview-annual")).toBeTruthy();
    expect(screen.getByTestId("billing-subview-quarterly")).toBeTruthy();
    expect(screen.getByTestId("billing-subview-monthly")).toBeTruthy();

    // Switch Billing sub-view & global scope to Membership Tier -> triggers coach_analytics_v1 RPC
    fireEvent.click(screen.getByTestId("billing-subview-quarterly"));
    fireEvent.change(screen.getByTestId("analytics-scope-select"), {
      target: { value: "tier" },
    });
    fireEvent.change(screen.getByTestId("analytics-tier-select"), {
      target: { value: "Paid Tier B" },
    });
    await waitFor(() => {
      expect(crmMocks.fetchCoachAnalyticsV1).toHaveBeenCalledWith(
        expect.objectContaining({
          billingSubView: "quarterly",
          tierId: "tier-paid-b",
          filter: expect.objectContaining({ scope: "tier", tierFilter: "Paid Tier B" }),
        }),
      );
    });

    // Exercise filter is disabled outside Performance tab
    expect(
      (screen.getByTestId("analytics-exercise-select") as HTMLSelectElement).disabled,
    ).toBe(true);

    // Switch to Compliance Metrics tab (reset scope to All Clients)
    fireEvent.change(screen.getByTestId("analytics-scope-select"), {
      target: { value: "all" },
    });
    fireEvent.click(screen.getByTestId("analytics-tab-compliance"));
    const complianceTable = await screen.findByTestId("compliance-breakdown-table");
    expect(within(complianceTable).getByText("YTD")).toBeTruthy();
    expect(within(complianceTable).getByText("7d")).toBeTruthy();
    expect(within(complianceTable).getByText("30d")).toBeTruthy();
    expect(within(complianceTable).getByText("3m")).toBeTruthy();
    expect(within(complianceTable).getByText("6m")).toBeTruthy();
    expect(within(complianceTable).getByText("12m")).toBeTruthy();
    expect(within(complianceTable).getByText("24m")).toBeTruthy();
    // Strict completion excludes partial workout s2 (so YTD: 2 scheduled, 1 completed = 50%)
    const ytdCard = screen.getByTestId("compliance-card-ytd");
    expect(within(ytdCard).getByText("50%")).toBeTruthy();
    expect(within(ytdCard).getByText("1 / 2 full")).toBeTruthy();

    // Switch to Performance Metrics tab
    fireEvent.click(screen.getByTestId("analytics-tab-performance"));
    await screen.findByTestId("performance-metrics-panel");
    const exerciseSelect = screen.getByTestId("analytics-exercise-select") as HTMLSelectElement;
    expect(exerciseSelect.disabled).toBe(false);
    expect(screen.getByText("Avg 1RM Delta")).toBeTruthy();
    expect(screen.getByText("Total Workload")).toBeTruthy();
    expect(screen.getByText("Total Mechanical Stress")).toBeTruthy();
    expect(screen.getByTestId("stress-tolerance-report-link").getAttribute("href")).toBe(
      "/reports",
    );

    // Exercise filter narrows table rows
    fireEvent.change(exerciseSelect, { target: { value: "Bench press" } });
    const perfTable = screen.getByTestId("performance-exercise-table");
    expect(within(perfTable).queryByText("Back squat")).toBeNull();
    expect(within(perfTable).getByText("Bench press")).toBeTruthy();

    // Quick preset button updates date range
    fireEvent.click(screen.getByTestId("perf-preset-30d"));
    expect(screen.getByTestId("perf-preset-30d").getAttribute("aria-pressed")).toBe("true");

    // Open slide-over CRM drawer and save
    fireEvent.click(screen.getByRole("button", { name: "Open CRM for Devon Brooks" }));
    const drawer = await screen.findByTestId("crm-drawer");
    fireEvent.change(within(drawer).getByLabelText("CRM phone"), {
      target: { value: "555-9999" },
    });
    fireEvent.change(within(drawer).getByLabelText("CRM notes"), {
      target: { value: "Switching to 4x/week" },
    });
    fireEvent.click(within(drawer).getByRole("button", { name: /Save CRM/i }));

    await waitFor(() => {
      expect(crmMocks.updateAthleteCrmProfileInSupabase).toHaveBeenCalledWith({
        athleteId: "a2",
        fullName: "Devon Brooks",
        email: "devon@example.com",
        phone: "555-9999",
        crmNotes: "Switching to 4x/week",
        membershipTierId: "tier-paid-b",
      });
    });
  });
});
