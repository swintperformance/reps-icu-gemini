import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AuthProvider } from "@/components/auth-context";
import { MessagingDashboard } from "@/components/messaging-dashboard";
import { TrainingApp } from "@/components/training-app";
import { TrainingProvider } from "@/components/training-context";
import { TrainingDashboard } from "@/components/training-dashboard";
import type { DirectMessage, MessageThread } from "@/lib/messaging";
import type { Athlete } from "@/lib/training";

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
    useRouter: () => ({ invalidate: vi.fn() }),
    useNavigate: () => vi.fn(),
  };
});

const mockHolder = vi.hoisted(() => ({
  current: null as null | ReturnType<
    typeof import("./mock-supabase-workspace").createMockSupabase
  >,
  realtimeCb: null as null | ((msg: DirectMessage) => void),
  threads: [] as MessageThread[],
  messages: [] as DirectMessage[],
  fetchMessageThreads: vi.fn(),
  fetchMessagesForThreads: vi.fn(),
  getOrCreateMessageThread: vi.fn(),
  sendDirectMessage: vi.fn(),
  markThreadMessagesRead: vi.fn(),
  fetchUnreadMessageCount: vi.fn(),
  subscribeToMessagesRealtime: vi.fn(),
}));

vi.mock("@/integrations/supabase/client", async () => {
  const { createMockSupabase } = await import("./mock-supabase-workspace");
  mockHolder.current = createMockSupabase("coach");
  return { supabase: mockHolder.current.supabase };
});

vi.mock("@/lib/supabase-messages", () => ({
  fetchMessageThreads: (...args: unknown[]) => mockHolder.fetchMessageThreads(...args),
  fetchMessagesForThreads: (...args: unknown[]) => mockHolder.fetchMessagesForThreads(...args),
  fetchMessagesForThread: vi.fn(async () => ({ messages: [], error: null })),
  getOrCreateMessageThread: (...args: unknown[]) => mockHolder.getOrCreateMessageThread(...args),
  sendDirectMessage: (...args: unknown[]) => mockHolder.sendDirectMessage(...args),
  markThreadMessagesRead: (...args: unknown[]) => mockHolder.markThreadMessagesRead(...args),
  fetchUnreadMessageCount: (...args: unknown[]) => mockHolder.fetchUnreadMessageCount(...args),
  subscribeToMessagesRealtime: (cb: (msg: DirectMessage) => void) => {
    mockHolder.realtimeCb = cb;
    mockHolder.subscribeToMessagesRealtime(cb);
    return () => {
      mockHolder.realtimeCb = null;
    };
  },
}));

const sampleAthletes: Athlete[] = [
  {
    id: "coach-1",
    name: "Coach Taylor",
    initials: "CT",
    sport: "Self-coached",
    dob: "1990-01-01",
    bodyweight: 185,
    unit: "lb",
    roundingIncrement: 5,
    program: "None",
    maxes: {},
    color: "mint",
  },
  {
    id: "ath-1",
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
  },
  {
    id: "ath-2",
    name: "Devon Brooks",
    initials: "DB",
    sport: "Track",
    dob: "1997-08-21",
    bodyweight: 175,
    unit: "lb",
    roundingIncrement: 5,
    program: "Speed Block",
    maxes: {},
    color: "sky",
  },
  {
    id: "ath-3",
    name: "Sofia Reyes",
    initials: "SR",
    sport: "Weightlifting",
    dob: "1999-11-05",
    bodyweight: 132,
    unit: "lb",
    roundingIncrement: 5,
    program: "Peak",
    maxes: {},
    color: "lilac",
  },
];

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

describe("Responsive workspace navigation, Training Dashboard, and Messaging Dashboard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockHolder.current?.store.reset("coach");
    mockHolder.realtimeCb = null;
    mockHolder.threads = [
      {
        id: "t-older",
        coach_id: "coach-1",
        athlete_id: "ath-2",
        last_message_at: "2027-01-01T08:00:00.000Z",
        created_at: "2027-01-01T07:00:00.000Z",
      },
      {
        id: "t-newer",
        coach_id: "coach-1",
        athlete_id: "ath-1",
        last_message_at: "2027-01-02T10:00:00.000Z",
        created_at: "2027-01-01T07:00:00.000Z",
      },
    ];
    mockHolder.messages = [
      {
        id: "m-1",
        thread_id: "t-older",
        sender_id: "coach-1",
        body: "Earlier check-in",
        read_at: "2027-01-01T08:05:00.000Z",
        created_at: "2027-01-01T08:00:00.000Z",
      },
      {
        id: "m-2",
        thread_id: "t-newer",
        sender_id: "ath-1",
        body: "Squats felt great today!",
        read_at: null,
        created_at: "2027-01-02T10:00:00.000Z",
      },
    ];
    mockHolder.fetchMessageThreads.mockImplementation(async () => ({
      threads: mockHolder.threads,
      error: null,
    }));
    mockHolder.fetchMessagesForThreads.mockImplementation(async () => ({
      messages: mockHolder.messages,
      error: null,
    }));
    mockHolder.getOrCreateMessageThread.mockImplementation(
      async ({ coachId, athleteId }: { coachId: string; athleteId: string }) => ({
        thread: {
          id: `t-${athleteId}`,
          coach_id: coachId,
          athlete_id: athleteId,
          last_message_at: "2027-01-02T12:00:00.000Z",
          created_at: "2027-01-02T12:00:00.000Z",
        },
        error: null,
      }),
    );
    mockHolder.sendDirectMessage.mockImplementation(
      async ({ threadId, senderId, body }: { threadId: string; senderId: string; body: string }) => ({
        message: {
          id: "m-saved-1",
          thread_id: threadId,
          sender_id: senderId,
          body,
          read_at: null,
          created_at: "2027-01-02T12:01:00.000Z",
        },
        error: null,
      }),
    );
    mockHolder.markThreadMessagesRead.mockResolvedValue({ error: null });
    mockHolder.fetchUnreadMessageCount.mockResolvedValue(1);
  });

  it("renders the 4 primary destinations in left rail and mobile bottom bar for coaches with unread badge", async () => {
    renderWithProviders(<TrainingApp page="Dashboard" />);

    await waitFor(() => {
      expect(screen.getByTestId("mobile-bottom-nav")).toBeTruthy();
    });

    const rail = screen.getByRole("navigation", { name: "Main navigation" });
    expect(within(rail).getByRole("link", { name: /Coach Dashboard/i })).toBeTruthy();
    expect(within(rail).getByRole("link", { name: /Program Dashboard/i })).toBeTruthy();
    expect(within(rail).getByRole("link", { name: /Training Dashboard/i })).toBeTruthy();
    expect(within(rail).getByRole("link", { name: /Messaging Dashboard/i })).toBeTruthy();

    const bottomBar = screen.getByTestId("mobile-bottom-nav");
    expect(within(bottomBar).getAllByRole("link")).toHaveLength(4);

    await waitFor(() => {
      expect(screen.getByTestId("nav-messages-unread").textContent).toBe("1");
    });

    expect(screen.getByTestId("coach-lean-dashboard")).toBeTruthy();
    expect(screen.getByTestId("shadow-revenue-card")).toBeTruthy();
    expect(document.querySelector(".hero")).toBeNull();
  });

  it("keeps athlete-only accounts focused on My training without coach bottom nav", async () => {
    mockHolder.current?.store.reset("athlete");
    renderWithProviders(<TrainingApp page="Athlete companion" />);

    await waitFor(() => {
      expect(screen.getByRole("navigation", { name: "Main navigation" })).toBeTruthy();
    });

    const rail = screen.getByRole("navigation", { name: "Main navigation" });
    expect(within(rail).getByRole("link", { name: /My training/i })).toBeTruthy();
    expect(screen.queryByTestId("mobile-bottom-nav")).toBeNull();
  });

  it("switches Training Dashboard between 1, 2, 3, and 4 side-by-side athlete panes", () => {
    renderWithProviders(
      <TrainingDashboard athletes={sampleAthletes.slice(1)} todayIso="2027-01-02" />,
    );

    const grid = screen.getByTestId("training-athlete-grid");
    expect(grid.getAttribute("data-columns")).toBe("2");

    const switcher = screen.getByTestId("training-grid-switcher");
    for (const count of [1, 3, 4, 2] as const) {
      fireEvent.click(within(switcher).getByRole("button", { name: String(count) }));
      expect(grid.getAttribute("data-columns")).toBe(String(count));
      expect(screen.getAllByTestId(/^training-pane-/)).toHaveLength(count);
    }
  });

  it("sorts threads by last_message_at, filters search, limits New Message picker to linked athletes, sends on Enter, and appends Realtime inserts", async () => {
    const onUnread = vi.fn();
    render(
      <MessagingDashboard
        currentUserId="coach-1"
        athletes={sampleAthletes}
        onUnreadCountChange={onUnread}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText("Maya Lin")).toBeTruthy();
      expect(screen.getByText("Devon Brooks")).toBeTruthy();
    });

    // Sorted by last_message_at descending: Maya Lin before Devon Brooks
    const rows = screen.getAllByRole("button").filter((b) =>
      b.className.includes("msg-thread-row"),
    );
    expect(rows[0]?.textContent).toContain("Maya Lin");
    expect(rows[1]?.textContent).toContain("Devon Brooks");

    // Unread count reported
    await waitFor(() => expect(onUnread).toHaveBeenCalledWith(1));

    // Search filters thread list
    fireEvent.change(screen.getByLabelText(/Search conversations/i), {
      target: { value: "Devon" },
    });
    expect(screen.queryByText("Maya Lin")).toBeNull();
    expect(screen.getByText("Devon Brooks")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Search conversations/i), {
      target: { value: "" },
    });

    // New Message picker excludes current coach account
    fireEvent.click(screen.getByRole("button", { name: /New Message/i }));
    const picker = screen.getByTestId("new-message-picker");
    expect(within(picker).queryByText("Coach Taylor")).toBeNull();
    expect(within(picker).getByText("Sofia Reyes")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /Close/i }));

    // Open Maya Lin's thread
    fireEvent.click(screen.getByText("Maya Lin"));
    await waitFor(() => {
      expect(screen.getAllByText("Squats felt great today!").length).toBeGreaterThanOrEqual(2);
    });

    // Shift+Enter does NOT send
    const input = screen.getByPlaceholderText(/Message Maya Lin/i);
    fireEvent.change(input, { target: { value: "Line 1" } });
    fireEvent.keyDown(input, { key: "Enter", shiftKey: true });
    expect(mockHolder.sendDirectMessage).not.toHaveBeenCalled();

    // Enter sends optimistically and persists
    fireEvent.change(input, { target: { value: "Nice depth!" } });
    fireEvent.keyDown(input, { key: "Enter" });
    await waitFor(() => {
      expect(mockHolder.sendDirectMessage).toHaveBeenCalledWith({
        threadId: "t-newer",
        senderId: "coach-1",
        body: "Nice depth!",
      });
    });
    expect(screen.getAllByText("Nice depth!").length).toBeGreaterThanOrEqual(1);

    // Realtime INSERT appends incoming message
    expect(mockHolder.realtimeCb).not.toBeNull();
    mockHolder.realtimeCb?.({
      id: "m-rt-1",
      thread_id: "t-newer",
      sender_id: "ath-1",
      body: "Thanks coach!",
      read_at: null,
      created_at: "2027-01-02T12:02:00.000Z",
    });
    await waitFor(() => {
      expect(screen.getAllByText("Thanks coach!").length).toBeGreaterThanOrEqual(1);
    });

    // Manual refresh triggers reload
    const callsBefore = mockHolder.fetchMessageThreads.mock.calls.length;
    fireEvent.click(screen.getByRole("button", { name: /Refresh messages/i }));
    await waitFor(() => {
      expect(mockHolder.fetchMessageThreads.mock.calls.length).toBeGreaterThan(callsBefore);
    });
  });
});
