import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import {
  Activity,
  AlertTriangle,
  ArrowDown,
  ArrowRight,
  ArrowUpRight,
  BarChart3,
  Bell,
  BookOpen,
  CalendarDays,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleHelp,
  ClipboardList,
  Clock3,
  Dumbbell,
  ExternalLink,
  Flame,
  Layers,
  LayoutDashboard,
  LayoutGrid,
  Menu,
  MessageSquare,
  MoreHorizontal,
  Pencil,
  LogOut,
  LogIn,
  Plus,
  QrCode,
  Search,
  Settings2,
  ShieldCheck,
  Target,
  Trash2,
  TrendingUp,
  Users,
  X,
} from "lucide-react";
import {
  addDays,
  addMonths,
  endOfMonth,
  endOfWeek,
  format,
  isSameMonth,
  parseISO,
  startOfMonth,
  startOfWeek,
} from "date-fns";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { useAuth } from "@/components/auth-context";
import { AuthPortal } from "@/components/auth-portal";
import { CoachInviteQrModal } from "@/components/coach-invite-qr-modal";
import { hasExternalCoach, roleDisplayLabel } from "@/lib/auth";
import { normalizeLocalDateString } from "@/lib/supabase-mappers";
import {
  buildCoachInviteUrl,
  classifyScheduledSession,
  filterSessionsBySource,
  resolvePermanentInviteCode,
  sessionSourceLabel,
  validateAddAthleteInput,
  type SessionSourceFilter,
} from "@/lib/onboarding";
import { addOrInviteAthleteInSupabase } from "@/lib/supabase-data";
import { AccountSettings } from "@/components/account-settings";
import { useTraining } from "@/components/training-context";
import { CalendarMesocycleZoom } from "@/components/mesocycle-zoom";
import { RemoveAssignedProgramDialog } from "@/components/remove-program-dialog";
import { SessionTimer } from "@/components/session-timer";
import { SessionBlocks } from "@/components/session-blocks";
import { PreWorkoutOverview } from "@/components/preworkout-overview";
import { WorkloadPanel, WorkoutStress } from "@/components/workload-panel";
import { AthleteReportsView, CoachReportsView } from "@/components/reports-panel";
import { ExerciseLibraryView } from "@/components/exercise-library-view";
import { BlockLibraryView } from "@/components/block-library-view";
import { PendingOneRmReviewsPanel } from "@/components/pending-reviews-panel";
import { WorkoutBuilderPanel, type WorkoutDestination } from "@/components/workout-builder-panel";
import { ProgramBuilderWorkspace } from "@/components/program-builder-views";
import { CoachDashboardView } from "@/components/coach-dashboard-view";
import { MessagingDashboard } from "@/components/messaging-dashboard";
import { TrainingDashboard } from "@/components/training-dashboard";
import {
  fetchUnreadMessageCount,
  subscribeToMessagesRealtime,
} from "@/lib/supabase-messages";
import {
  applyCompletedStepToWorkout,
  discardWorkoutSession,
  endWorkoutSession,
  estimateWorkoutSeconds,
  firstIncompleteStepIndex,
  formatProjectedDuration,
  resetTimerPhase,
  resetWorkoutProgress,
  restoreSessionTimer,
  sessionSteps,
  startTimer,
  timerElapsed,
  type StepRestRecord,
} from "@/lib/session-timer";
import {
  BLOCK_LENGTH_OPTIONS,
  DEFAULT_BLOCK_LENGTH,
  age,
  blockAllSets,
  blockDisplayName,
  blockItems,
  buildPendingOneRmProposal,
  cloneWorkout,
  computeCoachTodoQueues,
  formatDaysLeftLabel,
  groupAssignedProgramBatches,
  isRestBlock,
  isRestBlockItem,
  isTestSetModeActive,
  syncDayAcrossWeeks,
  exerciseMax,
  setExerciseMax,
  normalizeBlockLength,
  normalizeExercise,
  type AssignedProgramBatch,
  type Athlete,
  type AthleteProgrammingStatus,
  type Exercise,
  type Program,
  type SavedBlock,
  type Scheduled,
  type Workout,
} from "@/lib/training";
import trainingPhotoUrl from "@/assets/images/strength_training_hero_1796904714130.jpg";

export type Page =
  | "Dashboard"
  | "Athletes"
  | "Calendar"
  | "Programs"
  | "Workouts"
  | "Exercises"
  | "Blocks"
  | "Reports"
  | "Training"
  | "Messages"
  | "Athlete companion"
  | "Settings";

const programSubPages = new Set<Page>([
  "Programs",
  "Workouts",
  "Blocks",
  "Exercises",
  "Calendar",
  "Athletes",
  "Reports",
]);

const primaryNavigation = [
  { name: "Coach Dashboard", shortName: "Coach", path: "/", icon: LayoutDashboard, id: "coach" },
  {
    name: "Program Dashboard",
    shortName: "Programs",
    path: "/programs",
    icon: ClipboardList,
    id: "program",
  },
  {
    name: "Training Dashboard",
    shortName: "Training",
    path: "/training",
    icon: LayoutGrid,
    id: "training",
  },
  {
    name: "Messaging Dashboard",
    shortName: "Messages",
    path: "/messages",
    icon: MessageSquare,
    id: "messages",
  },
] as const;

const programSubNav = [
  { name: "Programs", path: "/programs", icon: ClipboardList },
  { name: "Workouts", path: "/workouts", icon: Dumbbell },
  { name: "Blocks", path: "/blocks", icon: Layers },
  { name: "Exercises", path: "/exercises", icon: BookOpen },
  { name: "Calendar", path: "/calendar", icon: CalendarDays },
  { name: "Athletes", path: "/athletes", icon: Users },
  { name: "Reports", path: "/reports", icon: BarChart3 },
] as const;

function isPrimaryNavActive(id: (typeof primaryNavigation)[number]["id"], page: Page): boolean {
  if (id === "coach") return page === "Dashboard";
  if (id === "program") return programSubPages.has(page);
  if (id === "training") return page === "Training";
  if (id === "messages") return page === "Messages";
  return false;
}

export function TrainingApp({ page }: { page: Page }) {
  const auth = useAuth();
  const t = useTraining();
  const [menu, setMenu] = useState(false);
  const [query, setQuery] = useState("");
  const [notice, setNotice] = useState<{
    text: string;
    tone: "success" | "error";
    action?: { label: string; onClick: () => void };
  } | null>(null);
  const [athleteEditor, setAthleteEditor] = useState<Athlete | "new" | null>(null);
  const [builder, setBuilder] = useState<Workout | "new" | null>(null);
  const [programEditor, setProgramEditor] = useState<{
    value: Program | "new";
    tab: "build" | "zoom";
    stage: "setup" | "builder";
  } | null>(null);
  const [assigning, setAssigning] = useState<{ program: Program; athleteId?: string } | null>(
    null,
  );
  const [assigningWorkout, setAssigningWorkout] = useState<Workout | null>(null);
  const [removingProgramBatch, setRemovingProgramBatch] = useState<AssignedProgramBatch | null>(
    null,
  );
  const [removingProgramSubmitting, setRemovingProgramSubmitting] = useState(false);
  const [exerciseEditor, setExerciseEditor] = useState<Exercise | "new" | null>(null);
  const [blockEditor, setBlockEditor] = useState<SavedBlock | "new" | null>(null);
  const [session, setSession] = useState<Scheduled | null>(null);
  const [month, setMonth] = useState(() => parseISO("2026-11-24"));
  const [calendarView, setCalendarView] = useState<"month" | "mesocycle">("month");
  const [selectedAthlete, setSelectedAthlete] = useState("1");
  const [athleteFilter, setAthleteFilter] = useState("all");
  const [sessionSourceFilter, setSessionSourceFilter] = useState<SessionSourceFilter>("all");
  const [landingAuthMode, setLandingAuthMode] = useState<"signin" | "signup">("signin");
  const [inviteQrOpen, setInviteQrOpen] = useState(false);
  const [enablingCoachFromProfile, setEnablingCoachFromProfile] = useState(false);
  const [bw, setBw] = useState("");
  const [clientToday, setClientToday] = useState<string | null>(null);
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const [initialMessageAthleteId, setInitialMessageAthleteId] = useState<string | null>(null);
  const navigate = useNavigate();
  const athleteView = page === "Athlete companion";
  const isAthleteOnly = auth.role === "athlete" || athleteView;
  const showCoachNav = !isAthleteOnly;
  const effectiveSelectedAthlete = t.athletes.some((a) => a.id === selectedAthlete)
    ? selectedAthlete
    : (auth.user?.id && t.athletes.some((a) => a.id === auth.user?.id)
        ? auth.user.id
        : (t.athletes[0]?.id ?? ""));
  const athlete = t.athletes.find((a) => a.id === effectiveSelectedAthlete) ?? t.athletes[0];
  const viewerMeta = {
    id: auth.profile?.id ?? athlete?.id ?? "",
    role: auth.profile?.role ?? "athlete",
    coachId: auth.profile?.coachId ?? null,
  } as const;
  const todayReference = clientToday ? parseISO(clientToday) : parseISO("2026-11-25");
  const todayIso = format(todayReference, "yyyy-MM-dd");
  const showNotice = (
    text: string,
    tone: "success" | "error" = "success",
    action?: { label: string; onClick: () => void },
  ) => {
    setNotice(action ? { text, tone, action } : { text, tone });
  };
  useEffect(() => {
    const today = new Date();
    setClientToday(format(today, "yyyy-MM-dd"));
    setMonth(today);
  }, []);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(
      () => setNotice(null),
      notice.tone === "error" || notice.action ? 7000 : 4000,
    );
    return () => clearTimeout(timer);
  }, [notice]);
  useEffect(() => {
    if (auth.isAuthenticated && auth.profile) {
      setSelectedAthlete(auth.profile.id);
    }
  }, [auth.isAuthenticated, auth.profile]);
  useEffect(() => {
    if (!auth.isAuthenticated || !auth.profile) return;
    if ((auth.profile.role === "coach" || auth.profile.role === "both") && !auth.profile.inviteCode) {
      void auth.ensureCoachInviteCode();
    }
  }, [auth, auth.isAuthenticated, auth.profile]);
  useEffect(() => {
    if (!auth.loading && auth.isAuthenticated && auth.role === "athlete") {
      if (page !== "Athlete companion" && page !== "Settings") {
        void navigate({ to: "/athlete", replace: true });
      }
    } else if (!auth.loading && auth.isAuthenticated && auth.role === "coach") {
      if (page === "Athlete companion") {
        void navigate({ to: "/", replace: true });
      }
    }
  }, [auth.loading, auth.isAuthenticated, auth.role, navigate, page]);
  useEffect(() => {
    if (window.location.hostname.startsWith("athlete.") && page === "Dashboard")
      void navigate({ to: "/athlete" });
  }, [navigate, page]);
  useEffect(() => {
    if (page !== "Messages" || typeof window === "undefined") {
      setInitialMessageAthleteId(null);
      return;
    }
    const params = new URLSearchParams(window.location.search);
    setInitialMessageAthleteId(params.get("athlete"));
  }, [page]);
  useEffect(() => {
    const userId = auth.user?.id;
    if (!auth.isAuthenticated || !userId || isAthleteOnly) {
      setUnreadMessageCount(0);
      return;
    }
    let cancelled = false;
    void fetchUnreadMessageCount(userId).then((count) => {
      if (!cancelled) setUnreadMessageCount(count);
    });
    const unsubscribe = subscribeToMessagesRealtime((msg) => {
      if (msg.sender_id !== userId && !msg.read_at) {
        void fetchUnreadMessageCount(userId).then((count) => {
          if (!cancelled) setUnreadMessageCount(count);
        });
      }
    });
    return () => {
      cancelled = true;
      unsubscribe();
    };
  }, [auth.isAuthenticated, auth.user?.id, isAthleteOnly]);
  const foundAthletes = t.athletes.filter((a) =>
    `${a.name} ${a.program} ${a.sport}`.toLowerCase().includes(query.toLowerCase()),
  );
  const todoQueues = computeCoachTodoQueues({
    athletes: t.athletes,
    scheduled: t.scheduled,
    pendingReviews: t.pendingOneRmReviews,
    referenceDate: todayReference,
  });
  const pendingReviewCount = todoQueues.pendingApprovals.length;
  const firstName = auth.profile?.fullName.trim().split(/\s+/)[0] || "Coach";
  const accountInitials = auth.profile
    ? auth.profile.fullName
        .trim()
        .split(/\s+/)
        .map((part) => part[0] ?? "")
        .join("")
        .slice(0, 2)
        .toUpperCase() || "ME"
    : "CT";
  const pageTitles: Record<Page, { title: string; subtitle: string }> = {
    Dashboard: {
      title: "Coach Dashboard",
      subtitle: "Action queues, client CRM, strict completion metrics, and projected MRR.",
    },
    Athletes: { title: "Your athletes", subtitle: "Individual goals. Shared progress." },
    Calendar: { title: "Training calendar", subtitle: "Every session, right where it belongs." },
    Programs: { title: "Program library", subtitle: "Build a plan. Make it personal." },
    Workouts: { title: "Workout library", subtitle: "Your best sessions, ready to go again." },
    Exercises: { title: "Exercise library", subtitle: "One movement. One source of truth." },
    Blocks: {
      title: "Saved blocks library",
      subtitle: "Reusable training blocks ready for any session.",
    },
    Reports: {
      title: "Projected vs. Completed Reports",
      subtitle: "Calibrated v2 workload, pillar balance, fatigue/fitness trends, and approvals.",
    },
    Training: {
      title: "Training Dashboard",
      subtitle: "Live weight-room runner for 1 to 4 athletes side-by-side.",
    },
    Messages: {
      title: "Messaging Dashboard",
      subtitle: "1-on-1 coach and athlete text messaging with real-time updates.",
    },
    "Athlete companion": {
      title: "Let’s put in the reps.",
      subtitle: "Your training. Your progress. One session at a time.",
    },
    Settings: { title: "Workspace settings", subtitle: "Your coaching workspace, connected." },
  };
  const heading = pageTitles[page];

  const copyCoachInviteLink = async () => {
    const code = resolvePermanentInviteCode(auth.profile);
    if (!code || typeof window === "undefined") {
      showNotice("Could not resolve your permanent invite code yet.");
      return;
    }
    const url = buildCoachInviteUrl(window.location.origin, code);
    if (!url) return;
    try {
      await navigator.clipboard.writeText(url);
      showNotice("Permanent coach invite link copied.");
    } catch {
      showNotice(`Share invite link: ${url}`);
    }
  };

  if (!auth.loading && !auth.isAuthenticated) {
    const scrollToAuth = (nextMode: "signin" | "signup") => {
      setLandingAuthMode(nextMode);
      document
        .getElementById("landing-auth-card")
        ?.scrollIntoView({ behavior: "smooth", block: "center" });
    };

    return (
      <main className="landing-shell">
        <div className="landing-inner">
          <header className="landing-nav">
            <Link to="/" className="brand" aria-label="reps.icu home">
              <span className="brand-mark">
                <i />
                <i />
                <i />
                <i />
              </span>
              reps<span className="text-muted-foreground">.icu</span>
            </Link>
            <div className="flex items-center gap-2">
              <Button variant="ghost" size="sm" asChild>
                <Link to="/join">Have a coach invite?</Link>
              </Button>
              <Button variant="outline" size="sm" onClick={() => scrollToAuth("signin")}>
                <LogIn size={14} />
                Sign In
              </Button>
            </div>
          </header>

          <section className="landing-hero">
            <div className="landing-pitch">
              <div className="hero-eyebrow">
                <span className="h-1.5 w-1.5 rounded-full bg-primary" />
                STRENGTH TRAINING &amp; COACHING PLATFORM
              </div>
              <h1 className="landing-headline">
                Structured programming.
                <br />
                Calm, honest tracking.
              </h1>
              <p className="landing-copy">
                reps.icu brings training calendars, calibrated three-pillar stress graphs, and
                repeatable coaching tools into one quiet, high-clarity workspace.
              </p>

              <div className="flex items-center gap-3 mt-6 flex-wrap">
                <Button size="lg" onClick={() => scrollToAuth("signup")}>
                  Sign Up
                  <ArrowRight size={16} />
                </Button>
                <Button variant="outline" size="lg" onClick={() => scrollToAuth("signin")}>
                  <LogIn size={15} />
                  Sign In
                </Button>
              </div>
            </div>

            <div className="landing-photo-frame">
              <img
                src={trainingPhotoUrl}
                alt="Athlete lifting in a strength training gym"
              />
            </div>
          </section>

          <section
            className="landing-features"
            aria-label="Platform highlights"
            data-testid="landing-feature-sections"
          >
            <article className="landing-feature-card">
              <div className="landing-feature-head">
                <span className="landing-feature-index">01</span>
                <CalendarDays size={18} className="text-primary" />
              </div>
              <h2>Athlete Platform</h2>
              <p>
                Follow your calendar with quick set check-offs, live weight adjustments, bodyweight
                logging, rest timers, and micro/mesocycle zoom built for phone and desktop.
              </p>
            </article>

            <article className="landing-feature-card">
              <div className="landing-feature-head">
                <span className="landing-feature-index">02</span>
                <TrendingUp size={18} className="text-primary" />
              </div>
              <h2>Stress Metrics</h2>
              <p>
                Track mechanical, neuromuscular, and metabolic stress graphs comparing planned vs.
                completed workload alongside projected fatigue and fitness progression.
              </p>
            </article>

            <article className="landing-feature-card">
              <div className="landing-feature-head">
                <span className="landing-feature-index">03</span>
                <ClipboardList size={18} className="text-primary" />
              </div>
              <h2>Coaching Program Builder</h2>
              <p>
                Build unlimited-week mesocycle blocks, manage reusable exercise and block libraries,
                assign directly to calendars, and review athlete 1RM test submissions.
              </p>
            </article>
          </section>

          <section
            id="landing-auth-card"
            className="landing-auth-section"
            aria-label="Sign in or create account"
          >
            <div className="landing-auth-col">
              <AuthPortal
                key={landingAuthMode}
                initialMode={landingAuthMode}
                initialPath="athlete"
                compact
              />
              <p className="text-[11px] text-muted-foreground text-center mt-4">
                Scanning a coach QR code? Open your{" "}
                <Link to="/join" className="underline hover:text-foreground">
                  /join
                </Link>{" "}
                link to connect directly.
              </p>
            </div>
          </section>
        </div>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <aside className={`sidebar ${menu ? "open" : ""}`}>
        <Link
          to="/"
          onClick={() => {
            setMenu(false);
            setProgramEditor(null);
          }}
          className="brand"
          aria-label="reps.icu home"
        >
          <span className="brand-mark">
            <i />
            <i />
            <i />
            <i />
          </span>
          reps<span className="text-muted-foreground">.icu</span>
        </Link>
        <div className="workspace">
          <div className="bg-ink text-ink-foreground rounded h-8 w-8 grid place-items-center">
            <Dumbbell size={15} />
          </div>
          <div className="flex-1">
            <p className="text-[11px] font-bold">
              {athleteView || auth.role === "athlete" ? "Athlete workspace" : "Coach workspace"}
            </p>
            <p className="text-[9px] text-muted-foreground mt-1">
              {athleteView || auth.role === "athlete" ? "My training" : "Personal coaching"}
            </p>
          </div>
          <ChevronDown size={13} />
        </div>
        <p className="nav-label">Workspace</p>
        <nav aria-label="Main navigation">
          {isAthleteOnly ? (
            <Link
              to="/athlete"
              onClick={() => {
                setMenu(false);
                setProgramEditor(null);
              }}
              className="nav-item active"
            >
              <Activity />
              <span>My training</span>
            </Link>
          ) : (
            primaryNavigation.map((item) => {
              const active = isPrimaryNavActive(item.id, page);
              return (
                <Link
                  key={item.path}
                  to={item.path}
                  aria-current={active ? "page" : undefined}
                  onClick={() => {
                    setMenu(false);
                    setProgramEditor(null);
                  }}
                  className={`nav-item ${active ? "active" : ""}`}
                >
                  <item.icon />
                  <span>{item.name}</span>
                  {item.id === "coach" && pendingReviewCount > 0 && (
                    <span className="nav-count" title="Pending 1RM reviews">
                      {pendingReviewCount}
                    </span>
                  )}
                  {item.id === "messages" && unreadMessageCount > 0 && (
                    <span
                      className="nav-count msg-unread-badge"
                      data-testid="nav-messages-unread"
                    >
                      {unreadMessageCount}
                    </span>
                  )}
                </Link>
              );
            })
          )}
        </nav>
        <div className="sidebar-foot">
          {auth.canSwitchRole && (
            <>
              <p className="nav-label">Workspace view</p>
              <Link
                to={athleteView ? "/" : "/athlete"}
                onClick={() => {
                  auth.setActiveViewRole(athleteView ? "coach" : "athlete");
                  setMenu(false);
                  setProgramEditor(null);
                }}
                className="nav-item"
              >
                <Activity />
                <span>{athleteView ? "Coach view" : "Athlete view"}</span>
                <ExternalLink size={12} className="ml-auto" />
              </Link>
            </>
          )}
          <Link
            to="/settings"
            onClick={() => {
              setMenu(false);
              setProgramEditor(null);
            }}
            className="nav-item"
          >
            <Settings2 />
            <span>Settings</span>
          </Link>{" "}
          <Button
            variant="ghost"
            className="nav-item w-full justify-start"
            onClick={() =>
              showNotice("For support, contact your coach or workspace administrator.")
            }
          >
            <CircleHelp />
            Help & support
          </Button>
          <div className="preview-note flex gap-2 items-center">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            {auth.loading || t.loading ? "Syncing Supabase…" : "Supabase connected · live"}
          </div>
          <div className="account">
            <div className="avatar mint">{accountInitials}</div>
            <div className="flex-1 min-w-0">
              <strong className="truncate block">
                {auth.profile?.fullName ?? "Account"}
              </strong>
              <small>
                {auth.profile ? roleDisplayLabel(auth.profile.role) : "Signed in"}
              </small>
            </div>
            <Button variant="ghost" size="icon" title="Workspace settings" asChild>
              <Link
                to="/settings"
                onClick={() => {
                  setMenu(false);
                  setProgramEditor(null);
                }}
              >
                <MoreHorizontal />
              </Link>
            </Button>
          </div>
        </div>
      </aside>
      {menu && <div className="fixed inset-0 z-10 bg-ink/30" onClick={() => setMenu(false)} />}
      <div className={`main-shell ${showCoachNav ? "has-bottom-nav" : ""}`}>
        <header className="topbar">
          <div className="flex items-center gap-3">
            <Button
              className="mobile-menu"
              variant="ghost"
              size="icon"
              aria-label="Open navigation"
              onClick={() => setMenu(!menu)}
            >
              <Menu />
            </Button>
            <div className="topbar-title">
              <span>{athleteView ? "Athlete workspace" : "Coach workspace"}</span>
              <ChevronRight size={12} className="inline mx-3 text-muted-foreground" />
              {athleteView ? "My training" : page}
            </div>
          </div>
          <div className="topbar-tools">
            <label className="topbar-search">
              <Search size={15} />
              <input
                suppressHydrationWarning
                placeholder="Search your workspace…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                aria-label="Search workspace"
              />
            </label>
            {auth.canSwitchRole && (
              <Button variant="outline" size="sm" asChild>
                <Link
                  to={athleteView ? "/" : "/athlete"}
                  onClick={() => auth.setActiveViewRole(athleteView ? "coach" : "athlete")}
                >
                  <Activity size={13} />
                  {athleteView ? "Coach view" : "Athlete view"}
                  <ChevronDown size={12} />
                </Link>
              </Button>
            )}
            <Button
              variant="ghost"
              size="icon"
              title="Notifications"
              onClick={() => showNotice("You’re all caught up. No new notifications.")}
            >
              <Bell size={17} />
            </Button>
            {auth.isAuthenticated && auth.profile ? (
              <>
                <Button variant="outline" size="sm" asChild>
                  <Link to="/settings">{firstName}</Link>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  aria-label="Sign out"
                  onClick={() => void auth.signOut()}
                >
                  <LogOut size={15} />
                  Log Out
                </Button>
              </>
            ) : (
              <>
                <Button variant="outline" size="sm" asChild>
                  <Link to="/auth">
                    <LogIn size={13} />
                    Sign In
                  </Link>
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  title="Account access"
                  aria-label="Account access"
                  asChild
                >
                  <Link to="/auth">
                    <LogOut size={16} />
                  </Link>
                </Button>
              </>
            )}
          </div>
        </header>
        {programEditor && programEditor.stage === "builder" ? (
          <main className="page-content page-content-builder">
            {(auth.authError || t.loadErrors.length > 0) && (
              <div
                role="alert"
                className="mb-4 flex items-start justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive"
              >
                <div className="space-y-1 flex-1 min-w-0">
                  {auth.authError && <p>{auth.authError}</p>}
                  {t.loadErrors.map((err) => (
                    <p key={err}>{err}</p>
                  ))}
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-7 w-7 text-destructive hover:bg-destructive/10 shrink-0"
                  aria-label="Dismiss error"
                  onClick={() => {
                    auth.clearAuthError();
                    t.clearErrors();
                  }}
                >
                  <X size={13} />
                </Button>
              </div>
            )}
            <ProgramEditor
              key={programEditor.value === "new" ? "new-builder" : programEditor.value.id}
              value={programEditor.value}
              initialTab={programEditor.tab}
              initialStage="builder"
              onClose={() => setProgramEditor(null)}
              onNotice={showNotice}
              onSave={(p) => {
                void t.saveProgramToLibrary(p).then((res) => {
                  if (res.error) {
                    showNotice(res.error, "error");
                    return;
                  }
                  setProgramEditor(null);
                  showNotice("Program saved to your library.");
                });
              }}
            />
          </main>
        ) : (
          <main className="page-content">
            {(auth.authError || t.loadErrors.length > 0) && (
              <div
                role="alert"
                className="mb-4 flex items-start justify-between gap-3 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-xs text-destructive"
              >
                <div className="space-y-1 flex-1 min-w-0">
                  {auth.authError && <p>{auth.authError}</p>}
                  {t.loadErrors.map((err) => (
                    <p key={err}>{err}</p>
                  ))}
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 px-2.5 text-xs border-destructive/40 text-destructive hover:bg-destructive/10"
                    onClick={() => {
                      auth.clearAuthError();
                      t.clearErrors();
                      void t.refreshWorkspace();
                    }}
                  >
                    Retry
                  </Button>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-7 w-7 text-destructive hover:bg-destructive/10"
                    aria-label="Dismiss error"
                    onClick={() => {
                      auth.clearAuthError();
                      t.clearErrors();
                    }}
                  >
                    <X size={13} />
                  </Button>
                </div>
              </div>
            )}
            <div className="page-heading">
              <div>
                <h1>
                  {heading.title}
                  {page === "Dashboard" && <span className="text-primary">.</span>}
                </h1>
                <p>{heading.subtitle}</p>
              </div>
              <div className="heading-actions">
                {page === "Dashboard" && (
                  <>
                    {(auth.role === "coach" || auth.role === "both") && auth.profile && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void copyCoachInviteLink()}
                        >
                          <ExternalLink size={14} />
                          Copy Invite Link
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setInviteQrOpen(true)}
                        >
                          <QrCode size={14} />
                          QR Code
                        </Button>
                      </>
                    )}
                    <Button variant="outline" size="sm" className="date-button" asChild>
                      <Link to="/calendar">
                        <CalendarDays />
                        {format(todayReference, "MMM d, yyyy")}
                      </Link>
                    </Button>
                    <Button size="sm" onClick={() => setAthleteEditor("new")}>
                      <Plus />
                      Add Athlete
                    </Button>
                  </>
                )}
                {page === "Athletes" && (
                  <>
                    {(auth.role === "coach" || auth.role === "both") && auth.profile && (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => void copyCoachInviteLink()}
                        >
                          <ExternalLink size={14} />
                          Copy Invite Link
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setInviteQrOpen(true)}
                        >
                          <QrCode size={14} />
                          QR Code
                        </Button>
                      </>
                    )}
                    <Button onClick={() => setAthleteEditor("new")}>
                      <Plus />
                      Add Athlete
                    </Button>
                  </>
                )}
                {page === "Programs" && (
                  <Button
                    onClick={() => setProgramEditor({ value: "new", tab: "build", stage: "setup" })}
                  >
                    <Plus />
                    New program
                  </Button>
                )}
                {page === "Workouts" && (
                  <Button onClick={() => setBuilder("new")}>
                    <Plus />
                    New workout
                  </Button>
                )}
                {page === "Blocks" && (
                  <Button onClick={() => setBlockEditor("new")}>
                    <Plus />
                    Create block
                  </Button>
                )}
              </div>
            </div>
            {showCoachNav && programSubPages.has(page) && (
              <nav
                className="program-subnav"
                aria-label="Program Dashboard sections"
                data-testid="program-subnav"
              >
                {programSubNav.map((sub) => {
                  const active = page === sub.name;
                  return (
                    <Link
                      key={sub.path}
                      to={sub.path}
                      aria-current={active ? "page" : undefined}
                      className={`program-subnav-item ${active ? "is-active" : ""}`}
                    >
                      <sub.icon size={13} />
                      <span>{sub.name}</span>
                      {sub.name === "Athletes" && (
                        <span className="program-subnav-count tabular-nums">
                          {t.athletes.length}
                        </span>
                      )}
                    </Link>
                  );
                })}
              </nav>
            )}

            {page === "Dashboard" && (
              <CoachDashboardView
                athletes={t.athletes}
                scheduled={t.scheduled}
                programs={t.programs}
                pendingReviews={t.pendingOneRmReviews}
                exercises={t.exercises}
                searchQuery={query}
                referenceDate={todayReference}
                onChangeSearchQuery={setQuery}
                onUpdateAthlete={t.saveAthlete}
                onEditAthleteModal={setAthleteEditor}
                onAssignProgram={(program, athleteId) => setAssigning({ program, athleteId })}
                onApproveReview={(reviewId, overrideOneRM) => {
                  const review = t.pendingOneRmReviews.find((r) => r.id === reviewId);
                  t.approveOneRmReview(reviewId, overrideOneRM);
                  if (review) {
                    const finalVal = overrideOneRM ?? review.proposedOneRM;
                    showNotice(
                      `Approved ${review.athleteName}'s ${review.exercise} 1RM (${Math.round(finalVal * 10) / 10} ${review.unit}).`,
                    );
                  }
                }}
                onRejectReview={(reviewId) => {
                  t.dismissOneRmReview(reviewId);
                  showNotice("Rejected 1RM review without changing saved maxes.");
                }}
                onNotice={showNotice}
              />
            )}

            {page === "Athletes" && (
              <>
                <PendingOneRmReviewsPanel
                  reviews={t.pendingOneRmReviews}
                  onApprove={(reviewId, overrideOneRM) => {
                    const review = t.pendingOneRmReviews.find((r) => r.id === reviewId);
                    t.approveOneRmReview(reviewId, overrideOneRM);
                    if (review) {
                      const finalVal = overrideOneRM ?? review.proposedOneRM;
                      showNotice(
                        `Approved ${review.athleteName}'s ${review.exercise} 1RM (${Math.round(finalVal * 10) / 10} ${review.unit}).`,
                      );
                    }
                  }}
                  onDismiss={(reviewId) => {
                    t.dismissOneRmReview(reviewId);
                    showNotice("Dismissed 1RM review without changing saved maxes.");
                  }}
                />
                <div className="filter-row">
                  <SearchField query={query} onChange={setQuery} placeholder="Search athletes…" />
                  <span className="text-xs text-muted-foreground">
                    {foundAthletes.length} athletes
                  </span>
                </div>
                <AthleteTable
                  athletes={foundAthletes}
                  onEdit={setAthleteEditor}
                  scheduled={t.scheduled}
                  referenceDate={todayReference}
                  athleteStatuses={todoQueues.athleteStatuses}
                />
              </>
            )}
            {page === "Programs" && (
              <>
                <SearchField query={query} onChange={setQuery} placeholder="Search programs…" />
                <div className="program-grid mt-6">
                  {t.programs
                    .filter((p) => p.name.toLowerCase().includes(query.toLowerCase()))
                    .map((p) => (
                      <ProgramCard
                        key={p.id}
                        program={p}
                        onEdit={() =>
                          setProgramEditor({ value: p, tab: "build", stage: "builder" })
                        }
                        onZoom={() => setProgramEditor({ value: p, tab: "zoom", stage: "builder" })}
                        onAssign={() => setAssigning({ program: p })}
                      />
                    ))}
                </div>
              </>
            )}
            {page === "Workouts" && (
              <>
                <SearchField query={query} onChange={setQuery} placeholder="Search workouts…" />
                <div className="program-grid mt-6">
                  {t.workouts
                    .filter((w) => w.name.toLowerCase().includes(query.toLowerCase()))
                    .map((w) => (
                      <div className="program-card" key={w.id}>
                        <div className="program-category">
                          <div className="program-icon">
                            <Dumbbell size={17} />
                          </div>
                          <span>{w.category}</span>
                        </div>
                        <h3>{w.name}</h3>
                        <p>
                          {w.blocks.length} blocks ·{" "}
                          {w.blocks.reduce((s, b) => s + blockAllSets(b).length, 0)} sets ·{" "}
                          {formatProjectedDuration(estimateWorkoutSeconds(w))}
                        </p>
                        <div className="mt-4 text-[11px] text-muted-foreground leading-6">
                          {w.blocks.map((b) => blockDisplayName(b)).join(" / ")}
                        </div>
                        <div className="program-bottom gap-2">
                          <Button
                            variant="outline"
                            size="sm"
                            data-testid={`assign-workout-${w.id}`}
                            onClick={() => setAssigningWorkout(w)}
                          >
                            <Plus size={13} />
                            Assign
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setBuilder(structuredClone(w))}
                          >
                            Edit workout
                            <ArrowRight />
                          </Button>
                        </div>
                      </div>
                    ))}
                </div>
              </>
            )}
            {page === "Exercises" && (
              <ExerciseLibraryView
                exercises={t.exercises}
                coachExerciseDefaults={t.coachExerciseDefaults}
                editorTarget={exerciseEditor}
                onOpenEditor={setExerciseEditor}
                onCloseEditor={() => setExerciseEditor(null)}
                onSaveCoachDefaults={t.saveCoachExerciseDefaults}
                onResetCoachDefaults={t.resetCoachExerciseDefaults}
                onNotice={showNotice}
              />
            )}
            {page === "Blocks" && (
              <BlockLibraryView
                savedBlocks={t.savedBlocks}
                exercises={t.exercises}
                coachExerciseDefaults={t.coachExerciseDefaults}
                editorTarget={blockEditor}
                onOpenEditor={setBlockEditor}
                onCloseEditor={() => setBlockEditor(null)}
                onSaveBlockTemplate={t.saveBlockTemplate}
                onDuplicateBlockTemplate={t.duplicateBlockTemplate}
                onDeleteBlockTemplate={t.deleteBlockTemplate}
                onCreateExercise={t.createCustomExercise}
                onNotice={showNotice}
              />
            )}
            {page === "Reports" && (
              <CoachReportsView today={clientToday ?? "2026-11-25"} onNotice={showNotice} />
            )}
            {page === "Training" && (
              <TrainingDashboard
                athletes={t.athletes}
                todayIso={todayIso}
                onNotice={showNotice}
              />
            )}
            {page === "Messages" && (
              <MessagingDashboard
                currentUserId={auth.user?.id ?? null}
                athletes={t.athletes}
                initialAthleteId={initialMessageAthleteId}
                onUnreadCountChange={setUnreadMessageCount}
                onNotice={showNotice}
              />
            )}

            {(page === "Calendar" || athleteView) && (
              <>
                {athleteView && athlete && (
                  <>
                    <div className="athlete-overview">
                      <Avatar athlete={athlete} />
                      <div className="flex-1">
                        <h2 className="font-bold text-lg">{athlete.name}</h2>
                        <p className="text-xs text-muted-foreground mt-1">
                          {athlete.program}
                          {auth.profile && hasExternalCoach(auth.profile)
                            ? " · Coached athlete"
                            : auth.role === "both"
                              ? " · Coach & Athlete"
                              : " · Independent"}
                        </p>
                        <p className="text-xs text-muted-foreground mt-2">
                          {age(athlete.dob, todayReference)} years · Birthday{" "}
                          {format(parseISO(athlete.dob), "MMM d, yyyy")}
                        </p>
                      </div>
                      <div>
                        <span className="text-[10px] text-muted-foreground">
                          CURRENT BODYWEIGHT
                        </span>
                        <p className="text-2xl font-bold mt-1">
                          {athlete.bodyweight}{" "}
                          <span className="text-sm text-muted-foreground font-normal">
                            {athlete.unit}
                          </span>
                        </p>
                      </div>
                      <form
                        onSubmit={(e) => {
                          e.preventDefault();
                          const weight = Number(bw);
                          if (weight > 0) {
                            t.logBodyweight(athlete, weight);
                            setBw("");
                            showNotice("Bodyweight saved.");
                          }
                        }}
                        className="flex gap-2"
                      >
                        <input
                          suppressHydrationWarning
                          className="input w-24"
                          type="number"
                          inputMode="decimal"
                          enterKeyHint="done"
                          autoComplete="off"
                          min="1"
                          step="0.1"
                          placeholder={athlete.unit}
                          value={bw}
                          onChange={(e) => setBw(e.target.value)}
                          required
                          aria-label="New bodyweight"
                        />
                        <Button size="sm" type="submit">
                          <Plus />
                          Log weight
                        </Button>
                      </form>
                    </div>
                    {auth.role === "athlete" && (
                      <div
                        className="mb-4 flex items-center justify-between gap-3 flex-wrap rounded-lg border border-border bg-card px-4 py-3"
                        data-testid="athlete-enable-coach-banner"
                      >
                        <div className="min-w-0">
                          <p className="text-xs font-semibold">Want to build your own workouts or coach others?</p>
                          <p className="text-[11px] text-muted-foreground mt-0.5">
                            Enable the Coach Dashboard to upgrade your profile to Coach &amp; Athlete. Coach-assigned sessions stay separate from personal drafts.
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          disabled={enablingCoachFromProfile}
                          onClick={() => {
                            setEnablingCoachFromProfile(true);
                            void auth
                              .enableCoachDashboard()
                              .then(({ error: upgradeErr }) => {
                                if (upgradeErr) showNotice(upgradeErr);
                                else showNotice("Coach Dashboard enabled! Use the sidebar switcher anytime.");
                              })
                              .finally(() => setEnablingCoachFromProfile(false));
                          }}
                        >
                          <Dumbbell size={13} />
                          {enablingCoachFromProfile ? "Enabling…" : "Enable Coach Dashboard"}
                        </Button>
                      </div>
                    )}
                    {t.bodyweights
                      .filter((l) => l.athleteId === athlete.id)
                      .map((l, i) => (
                        <p className="bodyweight-history mb-4" key={i}>
                          {l.date} · {l.weight} {l.unit}
                        </p>
                      ))}
                  </>
                )}
                <div className="calendar-toolbar">
                  <div className="flex items-center gap-3 flex-wrap">
                    {calendarView === "month" ? (
                      <>
                        <h2 className="font-bold text-lg">{format(month, "MMMM yyyy")}</h2>
                        <Button
                          variant="outline"
                          size="icon"
                          title="Previous month"
                          onClick={() => setMonth(addMonths(month, -1))}
                        >
                          <ChevronLeft />
                        </Button>
                        <Button
                          variant="outline"
                          size="icon"
                          title="Next month"
                          onClick={() => setMonth(addMonths(month, 1))}
                        >
                          <ChevronRight />
                        </Button>
                        <Button variant="outline" size="sm" onClick={() => setMonth(new Date())}>
                          Today
                        </Button>
                      </>
                    ) : (
                      <h2 className="font-bold text-lg">Mesocycle zoom</h2>
                    )}
                    <div className="view-toggle" role="group" aria-label="Calendar view">
                      <Button
                        type="button"
                        variant={calendarView === "month" ? "default" : "outline"}
                        size="sm"
                        onClick={() => setCalendarView("month")}
                      >
                        Month
                      </Button>
                      <Button
                        type="button"
                        variant={calendarView === "mesocycle" ? "default" : "outline"}
                        size="sm"
                        onClick={() => setCalendarView("mesocycle")}
                      >
                        Mesocycle zoom
                      </Button>
                    </div>
                  </div>
                  <div className="flex items-center gap-3 flex-wrap">
                    <div
                      className="session-source-filter"
                      role="group"
                      aria-label="Filter session source"
                      data-testid="session-source-filter"
                    >
                      {(
                        [
                          { id: "all", label: "All sessions" },
                          { id: "coach_assigned", label: "Coach assigned" },
                          { id: "personal_draft", label: "Personal drafts" },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          className={`roster-filter-btn ${sessionSourceFilter === opt.id ? "active" : ""}`}
                          onClick={() => setSessionSourceFilter(opt.id)}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    {(!athleteView || t.athletes.length > 1) && (
                      <select
                        className="input w-auto max-w-48"
                        value={
                          athleteView
                            ? effectiveSelectedAthlete
                            : calendarView === "mesocycle" && athleteFilter === "all"
                              ? (auth.user?.id && t.athletes.some((a) => a.id === auth.user?.id)
                                  ? auth.user.id
                                  : (t.athletes[0]?.id ?? ""))
                              : athleteFilter
                        }
                        aria-label={athleteView ? "Preview athlete" : "Filter athlete"}
                        onChange={(e) =>
                          athleteView
                            ? setSelectedAthlete(e.target.value)
                            : setAthleteFilter(e.target.value)
                        }
                      >
                        {!athleteView && calendarView === "month" && (
                          <option value="all">All athletes</option>
                        )}
                        {t.athletes.map((a) => {
                          const isSelf =
                            auth.user?.id === a.id || a.sport === "Self-coached";
                          return (
                            <option key={a.id} value={a.id}>
                              {a.name}
                              {isSelf ? " (Myself)" : ""}
                            </option>
                          );
                        })}
                      </select>
                    )}
                    {!athleteView && (
                      <Button
                        size="sm"
                        onClick={() =>
                          t.programs[0]
                            ? setAssigning({ program: t.programs[0] })
                            : showNotice("Create a program first.")
                        }
                      >
                        <Plus />
                        Assign program
                      </Button>
                    )}
                  </div>
                </div>
                {!athleteView &&
                  (() => {
                    const batches = groupAssignedProgramBatches(
                      t.scheduled,
                      t.programs,
                      athleteFilter === "all" ? undefined : athleteFilter,
                    );
                    if (batches.length === 0) return null;
                    return (
                      <div
                        className="mb-3 flex flex-wrap items-center gap-2"
                        data-testid="assigned-program-badges"
                      >
                        {batches.map((batch) => {
                          const batchAthlete = t.athletes.find((a) => a.id === batch.athleteId);
                          let dateLabel = batch.startDate;
                          try {
                            dateLabel = format(parseISO(batch.startDate), "MMM d, yyyy");
                          } catch {
                            dateLabel = batch.startDate;
                          }
                          return (
                            <div
                              key={batch.key}
                              className="inline-flex items-center gap-2 rounded-md border border-border bg-card px-2.5 py-1.5 text-xs"
                              data-testid={`assigned-program-badge-${batch.programId}`}
                            >
                              <span className="font-semibold text-foreground">
                                {batch.programName}
                              </span>
                              <span className="text-muted-foreground">
                                {athleteFilter === "all" && batchAthlete
                                  ? `${batchAthlete.name} · `
                                  : ""}
                                starts {dateLabel} · {batch.sessions.length} sessions
                                {batch.completedCount > 0 ? ` (${batch.completedCount} done)` : ""}
                              </span>
                              <button
                                type="button"
                                className="inline-flex items-center gap-1 rounded border border-destructive/40 px-1.5 py-0.5 text-[11px] font-medium text-destructive hover:bg-destructive/10 transition-colors"
                                data-testid={`remove-program-btn-${batch.programId}`}
                                onClick={() => setRemovingProgramBatch(batch)}
                              >
                                <Trash2 size={11} />
                                Remove Program
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                {calendarView === "month" ? (
                  <>
                    {!t.loading &&
                      t.scheduled.filter((w) =>
                        athleteView
                          ? w.athleteId === effectiveSelectedAthlete
                          : athleteFilter === "all" || w.athleteId === athleteFilter,
                      ).length === 0 && (
                        <div
                          className="mb-4 rounded-md border border-dashed border-border bg-muted/30 px-4 py-5 text-center"
                          data-testid="calendar-empty-state"
                        >
                          <CalendarDays className="mx-auto mb-2 text-muted-foreground" size={20} />
                          <p className="text-sm font-semibold">No workouts scheduled yet</p>
                          <p className="text-xs text-muted-foreground mt-1">
                            {athleteView
                              ? "Your coach hasn’t assigned any sessions yet. Check back soon."
                              : "Assign a program to populate this training calendar."}
                          </p>
                          {!athleteView && t.programs[0] && (
                            <Button
                              size="sm"
                              className="mt-3"
                              onClick={() => setAssigning({ program: t.programs[0]! })}
                            >
                              <Plus />
                              Assign program
                            </Button>
                          )}
                        </div>
                      )}
                    <div className="calendar">
                    <div className="calendar-grid">
                      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((day) => (
                        <div className="weekday" key={day}>
                          {day}
                        </div>
                      ))}
                    </div>
                    <div className="calendar-grid">
                      {calendarDates(month).map((date) => {
                        const dateString = format(date, "yyyy-MM-dd");
                        const events = filterSessionsBySource(
                          t.scheduled.filter(
                            (w) =>
                              normalizeLocalDateString(w.date) === dateString &&
                              (athleteView
                                ? w.athleteId === effectiveSelectedAthlete
                                : athleteFilter === "all" || w.athleteId === athleteFilter),
                          ),
                          sessionSourceFilter,
                          viewerMeta,
                        );
                        return (
                          <div
                            className={`calendar-cell ${isSameMonth(date, month) ? "" : "outside"}`}
                            key={dateString}
                          >
                            <span className={clientToday === dateString ? "today" : ""}>
                              {format(date, "d")}
                            </span>
                            {events.map((w) => {
                              const sourceKind = classifyScheduledSession(w, viewerMeta);
                              return (
                                <Button
                                  key={w.id}
                                  variant="ghost"
                                  data-session-source={sourceKind}
                                  className={`calendar-workout session-src-${sourceKind} ${w.completed ? "workout-completed" : w.status === "in_progress" ? "workout-in-progress" : ""}`}
                                  onClick={() => setSession(structuredClone(w))}
                                >
                                  {w.completed && <Check size={10} className="inline mr-1" />}
                                  {!w.completed && w.status === "in_progress" && (
                                    <Clock3 size={10} className="inline mr-1" />
                                  )}
                                  {w.name}
                                  <small>
                                    {sessionSourceLabel(sourceKind)} ·{" "}
                                    {t.athletes.find((a) => a.id === w.athleteId)?.name}
                                    {!w.completed && w.status === "in_progress"
                                      ? " · In progress"
                                      : ""}
                                  </small>
                                </Button>
                              );
                            })}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                  </>
                ) : (
                  (() => {
                    const preferredSelfId =
                      auth.user?.id && t.athletes.some((a) => a.id === auth.user?.id)
                        ? auth.user.id
                        : (t.athletes[0]?.id ?? "");
                    const targetId = athleteView
                      ? effectiveSelectedAthlete
                      : athleteFilter === "all"
                        ? preferredSelfId
                        : athleteFilter;
                    const targetAthlete = t.athletes.find((a) => a.id === targetId);
                    return (
                      <CalendarMesocycleZoom
                        sessions={t.scheduled.filter((w) => w.athleteId === targetId)}
                        athlete={targetAthlete}
                        programs={t.programs}
                        onOpenSession={(w) => setSession(w)}
                        {...(!athleteView
                          ? { onRemoveProgram: (batch: AssignedProgramBatch) => setRemovingProgramBatch(batch) }
                          : {})}
                      />
                    );
                  })()
                )}
                {(() => {
                  const preferredSelfId =
                    auth.user?.id && t.athletes.some((a) => a.id === auth.user?.id)
                      ? auth.user.id
                      : t.athletes[0]?.id;
                  const targetId = athleteView
                    ? effectiveSelectedAthlete
                    : athleteFilter === "all"
                      ? preferredSelfId
                      : athleteFilter;
                  const target = t.athletes.find((a) => a.id === targetId);
                  return target ? (
                    <>
                      <WorkloadPanel
                        athlete={target}
                        sessions={t.scheduled}
                        viewerRole={athleteView ? "athlete" : "coach"}
                      />
                      {athleteView && (
                        <AthleteReportsView
                          athlete={target}
                          today={clientToday ?? "2026-11-25"}
                        />
                      )}
                    </>
                  ) : null;
                })()}
              </>
            )}
            {page === "Settings" && <AccountSettings onNotice={showNotice} />}
            <footer className="page-footer">
              <span>
                reps.icu <span className="mx-2">/</span> Built for the work.
              </span>
              <span className="flex items-center gap-1.5">
                <span className="h-1 w-1 rounded-full bg-success" />
                Every rep counts.
              </span>
            </footer>
          </main>
        )}
      </div>
      {showCoachNav && (
        <nav
          className="mobile-bottom-nav"
          aria-label="Primary mobile navigation"
          data-testid="mobile-bottom-nav"
        >
          {primaryNavigation.map((item) => {
            const active = isPrimaryNavActive(item.id, page);
            return (
              <Link
                key={item.path}
                to={item.path}
                aria-current={active ? "page" : undefined}
                onClick={() => {
                  setMenu(false);
                  setProgramEditor(null);
                }}
                className={`mobile-bottom-nav-item ${active ? "is-active" : ""}`}
              >
                <span className="mobile-bottom-nav-icon">
                  <item.icon size={18} />
                  {item.id === "messages" && unreadMessageCount > 0 && (
                    <span className="mobile-bottom-nav-badge">{unreadMessageCount}</span>
                  )}
                </span>
                <span>{item.shortName}</span>
              </Link>
            );
          })}
        </nav>
      )}
      {notice && (
        <div
          role={notice.tone === "error" ? "alert" : "status"}
          className={`fixed bottom-6 right-6 left-6 sm:left-auto sm:max-w-sm z-[60] border rounded-md p-4 shadow-lg text-xs flex items-center gap-3 ${
            notice.tone === "error"
              ? "border-destructive/50 bg-destructive/10 text-destructive"
              : "border-border bg-card"
          }`}
        >
          {notice.tone === "error" ? (
            <AlertTriangle size={16} className="text-destructive shrink-0" />
          ) : (
            <Check size={16} className="text-success shrink-0" />
          )}
          <span className="flex-1 min-w-0">{notice.text}</span>
          {notice.action && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-xs shrink-0"
              data-testid="notice-action-btn"
              onClick={() => {
                const fn = notice.action?.onClick;
                setNotice(null);
                fn?.();
              }}
            >
              {notice.action.label}
            </Button>
          )}
          <Button
            variant="ghost"
            size="icon"
            aria-label="Dismiss notification"
            onClick={() => setNotice(null)}
          >
            <X />
          </Button>
        </div>
      )}
      {athleteEditor && (
        <AthleteEditor
          value={athleteEditor}
          onClose={() => setAthleteEditor(null)}
          onInvited={(message) => {
            setAthleteEditor(null);
            void t.refreshWorkspace();
            showNotice(message);
          }}
          onSave={(a) => {
            t.saveAthlete(a);
            setAthleteEditor(null);
            showNotice("Athlete saved.");
          }}
        />
      )}
      {(auth.role === "coach" || auth.role === "both") && auth.profile && (
        <CoachInviteQrModal
          open={inviteQrOpen}
          coachName={auth.profile.fullName}
          inviteCode={resolvePermanentInviteCode(auth.profile)}
          onOpenChange={setInviteQrOpen}
          onEnsureCode={auth.ensureCoachInviteCode}
          onNotice={showNotice}
        />
      )}
      {builder && (
        <WorkoutBuilder
          value={builder}
          onClose={() => setBuilder(null)}
          onNotice={showNotice}
          onSave={(w, destination) => {
            const saveToLibrary = !destination || destination.library;
            const saveToProgram = Boolean(destination?.programId);
            if (saveToLibrary) {
              void t.saveWorkoutToLibrary(w).then((res) => {
                if (res.error) {
                  showNotice(res.error, "error");
                  return;
                }
                const savedWorkout = res.id ? { ...cloneWorkout(w), id: res.id } : cloneWorkout(w);
                if (destination?.programId) {
                  t.setPrograms((prev) =>
                    prev.map((p) =>
                      p.id === destination.programId
                        ? {
                            ...p,
                            days: [
                              ...p.days,
                              { day: destination.day, workout: cloneWorkout(savedWorkout) },
                            ],
                          }
                        : p,
                    ),
                  );
                }
                setBuilder(null);
                showNotice(
                  saveToProgram
                    ? "Workout saved to your library and the selected program day."
                    : "Workout saved to your library.",
                );
              });
              return;
            }
            if (destination?.programId) {
              t.setPrograms((prev) =>
                prev.map((p) =>
                  p.id === destination.programId
                    ? {
                        ...p,
                        days: [...p.days, { day: destination.day, workout: cloneWorkout(w) }],
                      }
                    : p,
                ),
              );
            }
            setBuilder(null);
            showNotice("Workout saved to the selected program day.");
          }}
        />
      )}
      {programEditor && programEditor.stage === "setup" && (
        <ProgramSetupModal
          onClose={() => setProgramEditor(null)}
          onStart={(draft) => {
            setProgramEditor({ value: draft, tab: "build", stage: "builder" });
          }}
        />
      )}
      {assigning && (
        <AssignDialog
          value={assigning.program}
          {...(assigning.athleteId ? { defaultAthleteId: assigning.athleteId } : {})}
          onClose={() => setAssigning(null)}
          onSave={(p, a, date, dayMapping) => {
            void t.assign(p, a, date, dayMapping).then((res) => {
              if (res.error) {
                showNotice(res.error, "error");
                return;
              }
              setAssigning(null);
              showNotice(`${p.name} assigned to ${a.name}.`);
            });
          }}
        />
      )}
      {assigningWorkout && (
        <AssignWorkoutDialog
          workout={assigningWorkout}
          onClose={() => setAssigningWorkout(null)}
          onSave={(w, a, date) => {
            void t.assignWorkout(w, a, date).then((res) => {
              if (res.error) {
                showNotice(res.error, "error");
                return;
              }
              setAssigningWorkout(null);
              showNotice(`${w.name} assigned to ${a.name}. Library template kept reusable.`);
            });
          }}
        />
      )}
      {!athleteView && (
        <RemoveAssignedProgramDialog
          batch={removingProgramBatch}
          athleteName={
            removingProgramBatch
              ? t.athletes.find((a) => a.id === removingProgramBatch.athleteId)?.name
              : undefined
          }
          submitting={removingProgramSubmitting}
          onClose={() => {
            if (!removingProgramSubmitting) setRemovingProgramBatch(null);
          }}
          onConfirm={(mode, idsToRemove, protectedCount) => {
            if (!removingProgramBatch || idsToRemove.length === 0) return;
            const programName = removingProgramBatch.programName;
            setRemovingProgramSubmitting(true);
            void t.removeScheduledSessions(idsToRemove).then((res) => {
              setRemovingProgramSubmitting(false);
              if (res.error) {
                showNotice(res.error, "error");
                return;
              }
              setRemovingProgramBatch(null);
              if (mode === "incomplete_future" && protectedCount > 0) {
                showNotice(
                  `Removed ${res.removedCount} incomplete ${res.removedCount === 1 ? "workout" : "workouts"} from ${programName}. Kept ${protectedCount} completed ${protectedCount === 1 ? "log" : "logs"}.`,
                );
              } else {
                showNotice(
                  `Removed ${res.removedCount} ${res.removedCount === 1 ? "workout" : "workouts"} from ${programName}. Source template unchanged.`,
                );
              }
            });
          }}
        />
      )}
      {session && (
        <SessionDialog
          key={session.id}
          value={session}
          onUpdate={t.updateScheduled}
          onNotice={showNotice}
          onClose={() => setSession(null)}
          onDiscard={(w) => {
            t.updateScheduled(w);
            setSession(null);
            showNotice("Workout saved as in progress.");
          }}
          onSave={(w) => {
            t.updateScheduled(w);
            setSession(null);
            showNotice(w.completed ? "Session completed. Great work!" : "Workout progress saved.");
          }}
        />
      )}
    </div>
  );
}

function Avatar({ athlete }: { athlete: Athlete | undefined }) {
  return <div className={`avatar ${athlete?.color ?? "mint"}`}>{athlete?.initials ?? "CT"}</div>;
}
function SearchField({
  query,
  onChange,
  placeholder,
}: {
  query: string;
  onChange: (q: string) => void;
  placeholder: string;
}) {
  return (
    <div className="search-field">
      <Search />
      <input
        suppressHydrationWarning
        className="input"
        aria-label={placeholder}
        placeholder={placeholder}
        value={query}
        onChange={(e) => onChange(e.target.value)}
      />
    </div>
  );
}
function AthleteTable({
  athletes,
  onEdit,
  scheduled,
  referenceDate,
  athleteStatuses,
  compact = false,
}: {
  athletes: Athlete[];
  onEdit: (a: Athlete) => void;
  scheduled: Scheduled[];
  referenceDate: Date;
  athleteStatuses?: Record<string, AthleteProgrammingStatus>;
  compact?: boolean;
}) {
  return (
    <div className="table-wrap">
      <table className="athlete-table">
        <thead>
          <tr>
            <th>Athlete</th>
            <th className="hide-mobile">Program</th>
            {!compact && <th>Bodyweight</th>}
            <th>Status</th>
            <th className="hide-mobile">This week</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {athletes.map((a) => {
            const sessions = scheduled.filter((w) => w.athleteId === a.id);
            const done = sessions.filter((w) => w.completed).length;
            const progStatus = athleteStatuses?.[a.id];
            const statusText =
              progStatus?.status === "no_program"
                ? "No active program"
                : progStatus?.status === "expiring_soon"
                  ? `${progStatus.daysLeft} ${progStatus.daysLeft === 1 ? "day" : "days"} left`
                  : "Active";
            const statusClass =
              progStatus?.status === "no_program"
                ? "badge-status is-empty"
                : progStatus?.status === "expiring_soon"
                  ? "badge-status is-warning"
                  : "badge-status";
            return (
              <tr key={a.id}>
                <td>
                  <div className="person">
                    <Avatar athlete={a} />
                    <div>
                      <strong>{a.name}</strong>
                      <small>
                        {compact
                          ? a.sport
                          : `${age(a.dob, referenceDate)} years · ${format(parseISO(a.dob), "MMM d")}`}
                      </small>
                    </div>
                  </div>
                </td>
                <td className="hide-mobile text-[10px]">{a.program}</td>
                {!compact && (
                  <td>
                    {a.bodyweight} {a.unit}
                  </td>
                )}
                <td>
                  <span className={statusClass}>{statusText}</span>
                </td>
                <td className="hide-mobile">
                  <div className="progress-track">
                    <div className="progress-bars">
                      {[0, 1, 2].map((i) => (
                        <i key={i} className={i < done ? "filled" : ""} />
                      ))}
                    </div>
                    <span>{Math.min(done, 3)}/3</span>
                  </div>
                </td>
                <td>
                  <div className="inline-flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      title={`Message ${a.name}`}
                      aria-label={`Message ${a.name}`}
                      asChild
                    >
                      <Link to="/messages" search={{ athlete: a.id }}>
                        <MessageSquare size={15} />
                      </Link>
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon"
                      title={`Edit athlete: ${a.name}`}
                      aria-label={`Edit athlete: ${a.name}`}
                      onClick={() => onEdit(structuredClone(a))}
                    >
                      <Pencil />
                    </Button>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      {!athletes.length && (
        <div className="empty-state">
          <Users />
          <h3>No athletes found</h3>Try a different search.
        </div>
      )}
    </div>
  );
}
function ProgramCard({
  program,
  onEdit,
  onZoom,
  onAssign,
}: {
  program: Program;
  onEdit: () => void;
  onZoom: () => void;
  onAssign: () => void;
}) {
  return (
    <div className="program-card">
      <div className="program-category">
        <div className="program-icon">
          <ClipboardList size={17} />
        </div>
        <span>{program.category}</span>
        <Button variant="ghost" size="icon" title={`Edit ${program.name}`} onClick={onEdit}>
          <MoreHorizontal />
        </Button>
      </div>
      <h3>{program.name}</h3>
      <p>
        {program.weeks} weeks <span className="mx-1.5">·</span>
        {program.blockLength}-week block <span className="mx-1.5">·</span>
        {program.days.length} sessions
      </p>
      <div className="program-bottom">
        <Button variant="ghost" size="sm" onClick={onZoom}>
          Zoom mesocycle
        </Button>
        <Button variant="ghost" size="sm" onClick={onAssign}>
          Assign
          <ArrowUpRight />
        </Button>
      </div>
    </div>
  );
}
function calendarDates(month: Date) {
  const start = startOfWeek(startOfMonth(month), { weekStartsOn: 1 });
  const end = endOfWeek(endOfMonth(month), { weekStartsOn: 1 });
  const dates: Date[] = [];
  for (let date = start; date <= end; date = addDays(date, 1)) dates.push(date);
  return dates;
}
function Modal({
  title,
  description,
  onClose,
  children,
  wide = false,
}: {
  title: string;
  description: string;
  onClose: () => void;
  children: ReactNode;
  wide?: boolean | "xl";
}) {
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent className={wide === "xl" ? "modal-wide modal-xl" : wide ? "modal-wide" : ""}>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription className="dialog-subtitle">{description}</DialogDescription>
        {children}
      </DialogContent>
    </Dialog>
  );
}
function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label>
      <span className="input-label">{label}</span>
      {children}
    </label>
  );
}

function AthleteEditor({
  value,
  onClose,
  onSave,
  onInvited,
}: {
  value: Athlete | "new";
  onClose: () => void;
  onSave: (a: Athlete) => void;
  onInvited?: (message: string) => void;
}) {
  const t = useTraining();
  const isNew = value === "new";
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const [form, setForm] = useState<Athlete>(() =>
    isNew
      ? {
          id: crypto.randomUUID(),
          name: "",
          initials: "",
          sport: "Strength & conditioning",
          dob: "",
          bodyweight: 0,
          unit: "lb",
          roundingIncrement: 5,
          program: "Not assigned",
          maxes: {},
          color: "mint",
        }
      : structuredClone(value),
  );
  const movements = [...t.exercises.map((ex) => ex.name), ...Object.keys(form.maxes)].filter(
    (name, i, all) => all.findIndex((v) => normalizeExercise(v) === normalizeExercise(name)) === i,
  );
  return (
    <Modal
      title={isNew ? "Add an athlete" : "Edit athlete"}
      description={
        isNew
          ? "Attach an existing reps.icu athlete by email or save a pending invite linked to your roster."
          : "Profile, bodyweight, and personal strength records."
      }
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setError("");
          const trimmedName = form.name.trim();
          if (isNew) {
            const validationErr = validateAddAthleteInput({
              name: trimmedName,
              email,
              bodyweight: form.bodyweight > 0 ? form.bodyweight : "",
            });
            if (validationErr) {
              setError(validationErr);
              return;
            }
            setSubmitting(true);
            void addOrInviteAthleteInSupabase({
              fullName: trimmedName,
              email,
              dob: form.dob || null,
              sport: form.sport || null,
              bodyweight: form.bodyweight > 0 ? form.bodyweight : null,
              unit: form.unit,
              roundingIncrement: form.roundingIncrement,
              maxes: form.maxes,
            })
              .then((res) => {
                if (res.error) {
                  setError(res.error);
                  return;
                }
                onInvited?.(res.message ?? `${trimmedName} added to your coaching roster.`);
              })
              .finally(() => setSubmitting(false));
            return;
          }
          onSave({
            ...form,
            name: trimmedName,
            initials: trimmedName
              .split(/\s+/)
              .map((w) => w[0])
              .join("")
              .slice(0, 2)
              .toUpperCase(),
          });
        }}
        noValidate
      >
        {error && (
          <div
            role="alert"
            className="mb-4 rounded-md border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
          >
            {error}
          </div>
        )}
        <Field label="Full name">
          <input
            className="input"
            required
            placeholder="Jordan Taylor"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </Field>
        {isNew && (
          <Field label="Email">
            <input
              className="input"
              type="email"
              required
              autoComplete="email"
              placeholder="athlete@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </Field>
        )}
        <div className="form-grid">
          <Field label={isNew ? "Birthday (optional)" : "Birthday"}>
            <input
              className="input"
              type="date"
              required={!isNew}
              max={format(new Date(), "yyyy-MM-dd")}
              value={form.dob}
              onChange={(e) => setForm({ ...form, dob: e.target.value })}
            />
          </Field>
          <Field label="Current age">
            <input className="input" readOnly value={form.dob ? `${age(form.dob)} years` : ""} />
          </Field>
        </div>
        <Field label="Training focus">
          <input
            className="input"
            value={form.sport}
            onChange={(e) => setForm({ ...form, sport: e.target.value })}
          />
        </Field>
        <div className="form-grid">
          <Field label={isNew ? "Starting bodyweight (optional)" : "Bodyweight"}>
            <input
              className="input"
              type="number"
              inputMode="decimal"
              enterKeyHint="done"
              autoComplete="off"
              min="1"
              step="0.1"
              required={!isNew}
              placeholder={form.unit}
              value={form.bodyweight || ""}
              onChange={(e) => setForm({ ...form, bodyweight: Number(e.target.value) })}
            />
          </Field>
          <Field label="Weight unit">
            <select
              className="input"
              value={form.unit}
              onChange={(e) => setForm({ ...form, unit: e.target.value === "kg" ? "kg" : "lb" })}
            >
              <option value="lb">Pounds (lb)</option>
              <option value="kg">Kilograms (kg)</option>
            </select>
          </Field>
        </div>
        <Field label="Weight Rounding Increment">
          <select
            className="input"
            value={form.roundingIncrement}
            onChange={(e) =>
              setForm({ ...form, roundingIncrement: e.target.value === "2.5" ? 2.5 : 5 })
            }
          >
            <option value="5">5 {form.unit} (default)</option>
            <option value="2.5">2.5 {form.unit}</option>
          </select>
        </Field>
        <h3 className="font-bold text-sm mt-6">
          Starting 1RMs{" "}
          <span className="font-normal text-muted-foreground text-xs">({form.unit} · optional)</span>
        </h3>
        <div className="form-grid">
          {movements.map((name) => (
            <Field label={name} key={name}>
              <input
                className="input"
                type="number"
                inputMode="decimal"
                enterKeyHint="done"
                autoComplete="off"
                min="0.5"
                step="0.5"
                placeholder="Not recorded"
                value={exerciseMax(form.maxes, name) ?? ""}
                onChange={(e) =>
                  setForm({
                    ...form,
                    maxes: setExerciseMax(
                      form.maxes,
                      name,
                      e.target.value ? Number(e.target.value) : undefined,
                    ),
                  })
                }
              />
            </Field>
          ))}
        </div>
        <div className="form-actions">
          {!isNew && (
            <Button type="button" variant="outline" asChild className="mr-auto">
              <Link to="/messages" search={{ athlete: form.id }} onClick={onClose}>
                <MessageSquare size={14} />
                Messages
              </Link>
            </Button>
          )}
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="submit"
            disabled={submitting || !form.name.trim() || (isNew && !email.trim())}
          >
            <Check />
            {submitting
              ? "Saving…"
              : isNew
                ? "Add / Invite Athlete"
                : "Save Athlete"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

function WorkoutBuilder({
  value,
  onClose,
  onSave,
  onNotice,
  inProgram = false,
}: {
  value: Workout | "new";
  onClose: () => void;
  onSave: (w: Workout, destination?: WorkoutDestination) => void;
  onNotice?:
    | ((
        text: string,
        tone?: "success" | "error",
        action?: { label: string; onClick: () => void },
      ) => void)
    | undefined;
  inProgram?: boolean;
}) {
  const t = useTraining();
  return (
    <Modal
      wide="xl"
      title={value === "new" ? "Build a workout" : "Edit workout"}
      description={
        inProgram
          ? "Program day session"
          : "Structured drag-and-drop blocks, type-ahead movements & saved blocks, and coach stress diagnostics"
      }
      onClose={onClose}
    >
      <WorkoutBuilderPanel
        value={value}
        athletes={t.athletes}
        exercises={t.exercises}
        programs={t.programs}
        savedBlocks={t.savedBlocks}
        blockClipboard={t.blockClipboard}
        inProgram={inProgram}
        onClose={onClose}
        onSave={onSave}
        onSaveBlockTemplate={t.saveBlockTemplate}
        onCopyBlockToClipboard={t.setBlockClipboard}
        onCreateExercise={t.createCustomExercise}
        coachExerciseDefaults={t.coachExerciseDefaults}
        onSaveCoachDefaults={async (exerciseId, tokens) => {
          const res = await t.saveCoachExerciseDefaults(exerciseId, tokens);
          if (res.ok) onNotice?.("Saved default attributes.");
          return res;
        }}
        onResetCoachDefaults={async (exerciseId) => {
          const res = await t.resetCoachExerciseDefaults(exerciseId);
          if (res.ok) onNotice?.("Reset to bank default attributes.");
          return res;
        }}
        onNotice={onNotice}
      />
    </Modal>
  );
}
export function ProgramSetupModal({
  onClose,
  onStart,
}: {
  onClose: () => void;
  onStart: (draft: Program) => void;
}) {
  const [name, setName] = useState("");
  const [mesocycleLength, setMesocycleLength] = useState(DEFAULT_BLOCK_LENGTH);

  return (
    <Modal
      title="Build a program"
      description="Choose a program name and mesocycle length to begin building."
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const normalizedLength = normalizeBlockLength(mesocycleLength);
          onStart({
            id: crypto.randomUUID(),
            name: name.trim(),
            weeks: normalizedLength,
            blockLength: normalizedLength,
            category: "Strength",
            days: [],
          });
        }}
      >
        <Field label="Program name">
          <input
            className="input"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. Foundations of Strength"
          />
        </Field>
        <Field label="Mesocycle length">
          <select
            className="input"
            aria-label="Mesocycle length"
            value={mesocycleLength}
            onChange={(e) => setMesocycleLength(normalizeBlockLength(Number(e.target.value)))}
          >
            {BLOCK_LENGTH_OPTIONS.map((len) => (
              <option key={len} value={len}>
                {len} weeks{len === DEFAULT_BLOCK_LENGTH ? " (default)" : ""}
              </option>
            ))}
          </select>
        </Field>
        <div className="form-actions">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">
            Start
            <ArrowRight size={14} />
          </Button>
        </div>
      </form>
    </Modal>
  );
}

export function ProgramEditor({
  value,
  initialTab = "build",
  initialStage = "builder",
  onClose,
  onSave,
  onNotice,
}: {
  value: Program | "new";
  initialTab?: "build" | "zoom";
  initialStage?: "setup" | "builder";
  onClose: () => void;
  onSave: (p: Program) => void;
  onNotice?: (
    text: string,
    tone?: "success" | "error",
    action?: { label: string; onClick: () => void },
  ) => void;
}) {
  const t = useTraining();
  const [stage, setStage] = useState<"setup" | "builder">(() =>
    value === "new" ? initialStage : "builder",
  );
  const [form, setForm] = useState<Program>(() =>
    value === "new"
      ? {
          id: crypto.randomUUID(),
          name: "",
          weeks: DEFAULT_BLOCK_LENGTH,
          blockLength: DEFAULT_BLOCK_LENGTH,
          category: "Strength",
          days: [],
        }
      : structuredClone(value),
  );
  const [tab, setTab] = useState<"build" | "zoom">(initialTab);
  const [copyToAllWeeks, setCopyToAllWeeks] = useState(false);
  const [editingWorkout, setEditingWorkout] = useState<{
    value: Workout | "new";
    index: number | null;
    dayOffset: number;
  } | null>(null);

  if (stage === "setup") {
    return (
      <ProgramSetupModal
        onClose={onClose}
        onStart={(draft) => {
          setForm(draft);
          setStage("builder");
        }}
      />
    );
  }

  return (
    <div className="program-builder-screen" data-testid="program-builder-screen">
      <div className="program-builder-screen-bar">
        <div className="program-builder-bar-left">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            <ChevronLeft size={14} />
            Back
          </Button>
          <input
            className="input program-builder-name-input h-9 font-semibold"
            aria-label="Program name"
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
            placeholder="Program name (e.g. Foundations of Strength)"
          />
          <select
            className="input program-builder-length-select h-9"
            aria-label="Mesocycle length"
            value={form.blockLength}
            onChange={(e) => {
              const nextLength = normalizeBlockLength(Number(e.target.value));
              setForm({
                ...form,
                blockLength: nextLength,
                weeks: nextLength,
                days: form.days.filter((d) => d.day < nextLength * 7),
              });
            }}
          >
            {BLOCK_LENGTH_OPTIONS.map((len) => (
              <option key={len} value={len}>
                {len}-week mesocycle
              </option>
            ))}
          </select>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <Button type="button" variant="outline" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            size="sm"
            disabled={!form.days.length || !form.name.trim()}
            onClick={() => onSave({ ...form, name: form.name.trim() })}
          >
            <Check size={14} />
            Save program
          </Button>
        </div>
      </div>

      <ProgramBuilderWorkspace
        program={form}
        tab={tab === "build" ? "week" : "progression"}
        workouts={t.workouts}
        athletes={t.athletes}
        exercises={t.exercises}
        savedBlocks={t.savedBlocks}
        copyToAllWeeks={copyToAllWeeks}
        onChangeCopyToAllWeeks={setCopyToAllWeeks}
        onCreateExercise={t.createCustomExercise}
        coachExerciseDefaults={t.coachExerciseDefaults}
        onSaveCoachDefaults={async (exerciseId, tokens) => {
          const res = await t.saveCoachExerciseDefaults(exerciseId, tokens);
          if (res.ok) onNotice?.("Saved default attributes.");
          return res;
        }}
        onResetCoachDefaults={async (exerciseId) => {
          const res = await t.resetCoachExerciseDefaults(exerciseId);
          if (res.ok) onNotice?.("Reset to bank default attributes.");
          return res;
        }}
        onSaveBlockTemplate={t.saveBlockTemplate}
        onChangeTab={(next) => setTab(next === "week" ? "build" : "zoom")}
        onChangeProgram={setForm}
        onNotice={onNotice}
        onEditWorkout={setEditingWorkout}
      />

      {editingWorkout && (
        <WorkoutBuilder
          inProgram
          value={editingWorkout.value}
          onClose={() => setEditingWorkout(null)}
          onNotice={onNotice}
          onSave={(w) => {
            setForm((prev) => {
              const nextDays =
                editingWorkout.index === null
                  ? [...prev.days, { day: editingWorkout.dayOffset, workout: cloneWorkout(w) }]
                  : prev.days.map((d, i) =>
                      i === editingWorkout.index ? { ...d, workout: cloneWorkout(w) } : d,
                    );
              return {
                ...prev,
                days: copyToAllWeeks
                  ? syncDayAcrossWeeks(nextDays, editingWorkout.dayOffset, prev.weeks)
                  : nextDays,
              };
            });
            setEditingWorkout(null);
          }}
        />
      )}
    </div>
  );
}
export function AssignDialog({
  value,
  defaultAthleteId,
  onClose,
  onSave,
}: {
  value: Program;
  defaultAthleteId?: string;
  onClose: () => void;
  onSave: (p: Program, a: Athlete, date: string, dayMapping?: Record<number, number>) => void;
}) {
  const t = useTraining();
  const auth = useAuth();
  const orderedAthletes = [...t.athletes].sort((a, b) => {
    const aSelf = auth.user?.id === a.id || a.sport === "Self-coached" ? 0 : 1;
    const bSelf = auth.user?.id === b.id || b.sport === "Self-coached" ? 0 : 1;
    return aSelf - bSelf;
  });
  const [programId, setProgramId] = useState(value.id);
  const [athleteId, setAthleteId] = useState(defaultAthleteId ?? orderedAthletes[0]?.id ?? "");
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const [showDayMapping, setShowDayMapping] = useState(false);
  const [dayMapping, setDayMapping] = useState<Record<number, number>>({});
  const program = t.programs.find((p) => p.id === programId) ?? value;
  const athlete = orderedAthletes.find((a) => a.id === athleteId) ?? orderedAthletes[0];
  const activeDaySlots = program
    ? Array.from(new Set(program.days.map((d) => ((d.day % 7) + 7) % 7))).sort((a, b) => a - b)
    : [];
  const percentExercises = program
    ? Array.from(
        new Set(
          program.days.flatMap((d) =>
            d.workout.blocks.flatMap((b) => {
              if (isRestBlock(b)) return [];
              return blockItems(b)
                .filter(
                  (item) =>
                    !isRestBlockItem(item) &&
                    (item.percent !== null ||
                      item.sets.some((s) => s.percent !== undefined && s.percent !== null)),
                )
                .map((item) => item.exercise);
            }),
          ),
        ),
      )
    : [];
  const resolvedCount = athlete
    ? percentExercises.filter((name) => exerciseMax(athlete.maxes, name) !== undefined).length
    : 0;
  const openCount = Math.max(0, percentExercises.length - resolvedCount);
  const hasCustomMapping = activeDaySlots.some(
    (slot) => dayMapping[slot] !== undefined && dayMapping[slot] !== slot,
  );

  return (
    <Modal
      title="Assign a program"
      description="Clone this program onto your own or an athlete’s calendar with individualized working weights."
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (athlete && program)
            onSave(program, athlete, date, hasCustomMapping ? dayMapping : undefined);
        }}
      >
        <Field label="Program">
          <select
            className="input"
            value={programId}
            onChange={(e) => {
              setProgramId(e.target.value);
              setDayMapping({});
            }}
          >
            {t.programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Athlete">
          <select
            className="input"
            aria-label="Assign to athlete"
            value={athleteId}
            onChange={(e) => setAthleteId(e.target.value)}
          >
            {orderedAthletes.map((a) => {
              const isSelf = auth.user?.id === a.id || a.sport === "Self-coached";
              return (
                <option key={a.id} value={a.id}>
                  {isSelf ? `Myself (${a.name})` : a.name}
                </option>
              );
            })}
          </select>
        </Field>
        <Field label="Start date">
          <input
            className="input"
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        {activeDaySlots.length > 0 && (
          <div className="mt-4">
            <button
              type="button"
              className="text-xs font-semibold text-muted-foreground hover:text-foreground underline underline-offset-2"
              onClick={() => setShowDayMapping((prev) => !prev)}
            >
              {showDayMapping
                ? "Hide optional day mapping"
                : "Customize weekly day mapping (optional)"}
            </button>
            {showDayMapping && (
              <div className="assign-day-map-grid mt-2" data-testid="assign-day-mapping">
                {activeDaySlots.map((slot) => {
                  const mappedSlot = dayMapping[slot] ?? slot;
                  const offsetBadge = mappedSlot === 0 ? "Start day" : `+${mappedSlot}d`;
                  return (
                    <label key={slot} className="assign-day-map-item">
                      <span>Program Day {slot + 1}</span>
                      <select
                        aria-label={`Map Program Day ${slot + 1}`}
                        className="input h-8 text-xs"
                        value={mappedSlot}
                        onChange={(e) =>
                          setDayMapping((prev) => ({ ...prev, [slot]: Number(e.target.value) }))
                        }
                      >
                        {Array.from({ length: 7 }, (_, target) => (
                          <option key={target} value={target}>
                            Day {target + 1}
                            {date ? ` (${format(addDays(parseISO(date), target), "EEE")})` : ""}
                          </option>
                        ))}
                      </select>
                      <small className="text-[10px] text-muted-foreground tabular-nums">
                        {offsetBadge}
                      </small>
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        )}
        <p className="text-xs text-muted-foreground mt-4 tabular-nums">
          {program?.weeks} weeks · {program?.days.length} sessions
          {percentExercises.length > 0 && athlete
            ? ` · ${resolvedCount} %1RM lift${resolvedCount === 1 ? "" : "s"} resolved from ${athlete.name}’s maxes${openCount > 0 ? ` (${openCount} Open)` : ""}`
            : ""}
        </p>
        <div className="form-actions">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">
            <CalendarDays />
            Assign program
          </Button>
        </div>
      </form>
    </Modal>
  );
}
export function AssignWorkoutDialog({
  workout,
  defaultAthleteId,
  onClose,
  onSave,
}: {
  workout: Workout;
  defaultAthleteId?: string;
  onClose: () => void;
  onSave: (w: Workout, a: Athlete, date: string) => void;
}) {
  const t = useTraining();
  const auth = useAuth();
  const orderedAthletes = [...t.athletes].sort((a, b) => {
    const aSelf = auth.user?.id === a.id || a.sport === "Self-coached" ? 0 : 1;
    const bSelf = auth.user?.id === b.id || b.sport === "Self-coached" ? 0 : 1;
    return aSelf - bSelf;
  });
  const [athleteId, setAthleteId] = useState(defaultAthleteId ?? orderedAthletes[0]?.id ?? "");
  const [date, setDate] = useState(format(new Date(), "yyyy-MM-dd"));
  const athlete = orderedAthletes.find((a) => a.id === athleteId) ?? orderedAthletes[0];

  return (
    <Modal
      title="Assign saved workout"
      description="Create an independent scheduled copy on your own or an athlete’s calendar. The saved workout stays reusable in your library."
      onClose={onClose}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (athlete) onSave(workout, athlete, date);
        }}
      >
        <Field label="Saved workout">
          <input className="input" readOnly value={workout.name} />
        </Field>
        <Field label="Assign to">
          <select
            className="input"
            aria-label="Assign workout to athlete"
            value={athleteId}
            onChange={(e) => setAthleteId(e.target.value)}
          >
            {orderedAthletes.map((a) => {
              const isSelf = auth.user?.id === a.id || a.sport === "Self-coached";
              return (
                <option key={a.id} value={a.id}>
                  {isSelf ? `Myself (${a.name})` : a.name}
                </option>
              );
            })}
          </select>
        </Field>
        <Field label="Scheduled date">
          <input
            className="input"
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
          />
        </Field>
        <p className="text-xs text-muted-foreground mt-4 tabular-nums">
          {workout.blocks.length} blocks · {formatProjectedDuration(estimateWorkoutSeconds(workout))} · Copy-on-assign (library template unchanged)
        </p>
        <div className="form-actions">
          <Button type="button" variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit">
            <CalendarDays />
            Assign workout
          </Button>
        </div>
      </form>
    </Modal>
  );
}
function SessionDialog({
  value,
  onClose,
  onSave,
  onDiscard,
  onUpdate,
  onNotice,
}: {
  value: Scheduled;
  onClose: () => void;
  onSave: (w: Scheduled) => void;
  onDiscard: (w: Scheduled) => void;
  onUpdate: (w: Scheduled) => void;
  onNotice?: (text: string) => void;
}) {
  const t = useTraining();
  const [form, setForm] = useState(() => structuredClone(value));
  const [stage, setStage] = useState<"overview" | "active">(() =>
    value.completed || Boolean(t.timers[value.id]) ? "active" : "overview",
  );
  const [earlyScrollExerciseId, setEarlyScrollExerciseId] = useState<string | null>(null);
  const steps = sessionSteps(form);
  const timerState = t.timers[form.id];
  const isPaused = !form.completed && timerState !== undefined && timerState.pausedAt !== null;
  const activeStepIndex = timerState?.cursor ?? firstIncompleteStepIndex(form);
  const activeStep = steps[activeStepIndex];
  const sets = form.blocks.flatMap(blockAllSets);
  const completed = sets.filter((s) => s.done).length;
  const athlete = t.athletes.find((a) => a.id === value.athleteId);

  const syncCompletedOneRmUpdates = (prevWorkout: Scheduled | null, nextWorkout: Scheduled) => {
    if (!athlete) return;
    nextWorkout.blocks.forEach((blk, bIdx) => {
      if (isRestBlock(blk)) return;
      const prevBlk = prevWorkout?.blocks[bIdx];
      const nextItems = blockItems(blk);
      const prevItems = prevBlk && !isRestBlock(prevBlk) ? blockItems(prevBlk) : [];
      nextItems.forEach((item, iIdx) => {
        if (isRestBlockItem(item)) return;
        const prevItem = prevItems[iIdx];
        item.sets.forEach((s, sIdx) => {
          const prevSet = prevItem?.sets[sIdx];
          const changed =
            !prevWorkout ||
            !prevSet ||
            prevSet.done !== s.done ||
            prevSet.weight !== s.weight ||
            prevSet.reps !== s.reps ||
            prevSet.rir !== s.rir ||
            prevSet.rirManual !== s.rirManual ||
            prevSet.testMode !== s.testMode ||
            prevSet.isTestSet !== s.isTestSet;
          if (!changed) return;
          const sourceSetId = `${nextWorkout.id}:${blk.id}:${item.id}:${sIdx}`;
          const fallbackId = `rev-${athlete.id}-${nextWorkout.id}-${item.id}-${sIdx}`;
          if (!s.done) {
            if (prevSet && (prevSet.done || isTestSetModeActive(prevSet))) {
              t.removePendingOneRmReviewBySource(sourceSetId, fallbackId);
            }
            return;
          }
          const proposal = buildPendingOneRmProposal({
            athlete,
            workout: nextWorkout,
            blockId: blk.id,
            itemId: item.id,
            setIndex: sIdx,
            exercise: item.exercise,
            set: s,
          });
          if (proposal) {
            t.submitOneRmReviewProposal(proposal);
            onNotice?.(
              `Submitted ${athlete.name}'s ${proposal.exercise} test (${proposal.proposedOneRM} ${athlete.unit}) to Pending 1RM Reviews.`,
            );
          } else {
            t.removePendingOneRmReviewBySource(sourceSetId, fallbackId);
          }
        });
      });
    });
  };

  const handleCompleteSteps = (records: StepRestRecord[]) => {
    if (!records.length) return;
    const updated = records.reduce(
      (acc, rec) => applyCompletedStepToWorkout(acc, rec, athlete),
      form,
    );
    setForm(updated);
    syncCompletedOneRmUpdates(form, updated);
  };
  const handleStartWorkout = () => {
    const now = Date.now();
    t.setTimers((prev) => {
      if (prev[form.id]) return prev;
      if (form.savedTimer)
        return { ...prev, [form.id]: restoreSessionTimer(form.savedTimer, now, false) };
      return { ...prev, [form.id]: startTimer(now, firstIncompleteStepIndex(form)) };
    });
    setForm((prev) => ({ ...prev, status: "in_progress", savedTimer: null }));
    setStage("active");
  };
  const handleStartOver = () => {
    const now = Date.now();
    const reset = resetWorkoutProgress(form);
    setForm(reset);
    t.setTimers((prev) => ({ ...prev, [form.id]: startTimer(now, 0) }));
    onUpdate(reset);
    setStage("active");
  };
  const timedForm = () => {
    const timer = t.timers[form.id];
    return timer
      ? { ...form, sessionSeconds: Math.floor(timerElapsed(timer, Date.now()).total) }
      : form;
  };
  const save = (finish: boolean) => {
    const now = Date.now();
    const isComplete = finish || (completed === sets.length && sets.length > 0);
    const next: Scheduled = {
      ...timedForm(),
      completed: isComplete,
      completedAt: isComplete
        ? form.completed && form.completedAt
          ? form.completedAt
          : format(new Date(now), "yyyy-MM-dd'T'HH:mm:ssXXX")
        : null,
      status: isComplete ? "completed" : "in_progress",
      ...(isComplete ? { savedTimer: null } : {}),
    };
    if (next.completed) {
      t.setTimers((prev) => {
        const timer = prev[form.id];
        return timer ? { ...prev, [form.id]: { ...timer, endedAt: timer.endedAt ?? now } } : prev;
      });
      syncCompletedOneRmUpdates(null, next);
    }
    onSave(next);
  };
  const handleEndWorkout = () => {
    const { workout: ended, timer: endedTimer } = endWorkoutSession(
      form,
      t.timers[form.id],
      Date.now(),
    );
    if (endedTimer) {
      t.setTimers((prev) => ({ ...prev, [form.id]: endedTimer }));
    }
    syncCompletedOneRmUpdates(null, ended);
    onSave(ended);
  };
  const handleDiscardWorkout = () => {
    const discarded = discardWorkoutSession(form, t.timers[form.id], Date.now());
    t.setTimers((prev) => {
      if (!(form.id in prev)) return prev;
      const next = { ...prev };
      delete next[form.id];
      return next;
    });
    onDiscard(discarded);
  };
  const close = () => {
    if (stage === "active") {
      const next = timedForm();
      onUpdate(next.completed ? next : { ...next, status: "in_progress" });
    }
    onClose();
  };
  const related = t.scheduled.map((s) => (s.id === form.id ? form : s));
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent className="workout-player-dialog">
        <div className="workout-player-scroll">
          {stage === "overview" ? (
            <PreWorkoutOverview
              workout={form}
              athlete={athlete}
              exercises={t.exercises}
              coachExerciseDefaults={t.coachExerciseDefaults}
              sessions={related}
              onStart={handleStartWorkout}
              onStartOver={handleStartOver}
              onClose={close}
            />
          ) : (
            <>
              <SessionTimer
                workout={form}
                steps={steps}
                activeStep={activeStep}
                onCompleteSteps={handleCompleteSteps}
                onEndWorkout={handleEndWorkout}
                onDiscardWorkout={handleDiscardWorkout}
                onEarlyScrollTarget={setEarlyScrollExerciseId}
              />
              <div className="player-topbar">
                <div className="player-topbar-meta">
                  <DialogTitle className="player-topbar-title truncate">{form.name}</DialogTitle>
                  <DialogDescription className="player-topbar-sub truncate">
                    {athlete?.name ?? ""}
                    {athlete ? " · " : ""}
                    {format(parseISO(form.date), "EEE, MMM d")}
                    {" · "}
                    <span className="session-origin-inline">
                      {sessionSourceLabel(
                        classifyScheduledSession(form, {
                          id: form.athleteId,
                          role: "athlete",
                          coachId: form.programId ? "external" : null,
                        }),
                      )}
                    </span>
                  </DialogDescription>
                </div>
                <Button
                  variant="ghost"
                  size="icon"
                  className="player-close"
                  aria-label="Close workout"
                  onClick={close}
                >
                  <X />
                </Button>
              </div>
              <SessionBlocks
                workout={form}
                athlete={athlete}
                exercises={t.exercises}
                coachExerciseDefaults={t.coachExerciseDefaults}
                steps={steps}
                activeStepIndex={activeStepIndex}
                onChangeWorkout={(next) => {
                  syncCompletedOneRmUpdates(form, next);
                  setForm(next);
                }}
                onSetCheckOff={() => {
                  const active = steps[activeStepIndex];
                  if (active && (active.intervalKind === "none" || active.timerMode === "off")) {
                    const now = Date.now();
                    t.setTimers((prev) => {
                      const current = prev[form.id];
                      if (!current || current.endedAt !== null) return prev;
                      return { ...prev, [form.id]: resetTimerPhase(current, now) };
                    });
                  }
                }}
                onToggleBlockTimer={(bIdx) => {
                  const next = structuredClone(form);
                  const blk = next.blocks[bIdx];
                  if (blk && !isRestBlock(blk)) {
                    blk.timerEnabled = blk.timerEnabled === false ? true : false;
                    setForm(next);
                  }
                }}
                paused={isPaused}
                earlyScrollExerciseId={earlyScrollExerciseId}
              />
              <div className="player-footer">
                <div className="flex items-center justify-between text-xs">
                  <span>
                    {completed} of {sets.length} sets completed
                  </span>
                  <span className="text-muted-foreground">{form.category}</span>
                </div>
                <div className="session-progress">
                  {sets.map((s, i) => (
                    <i key={i} className={s.done ? "" : "opacity-0"} />
                  ))}
                </div>
                {athlete && <WorkoutStress workout={form} athlete={athlete} />}
              </div>
              {!isPaused && (
                <div className="player-footer form-actions">
                  <Button variant="outline" onClick={() => save(false)}>
                    Save progress
                  </Button>
                  <Button
                    disabled={completed !== sets.length || sets.length === 0}
                    onClick={() => save(true)}
                  >
                    <CheckCheck />
                    Finish workout
                  </Button>
                </div>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
