import {
  differenceInCalendarDays,
  endOfMonth,
  endOfWeek,
  format,
  parseISO,
  startOfDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
  subDays,
  subMonths,
  subYears,
  endOfYear,
} from "date-fns";
import {
  formatDaysLeftLabel,
  type Athlete,
  type AthleteProgrammingStatus,
  type AthleteProgrammingStatusKind,
  type CoachTodoQueue,
  type PendingOneRmReview,
  type Scheduled,
} from "./training";

export interface MembershipTier {
  id: string;
  slug: string;
  name: string;
  listPriceMonthly: number;
  sortOrder: number;
}

export const TIER_FILTER_OPTIONS = [
  "All",
  "Comped",
  "Trial",
  "Self-Coached",
  "Paid Tier A",
  "Paid Tier B",
] as const;

export type TierFilterOption = (typeof TIER_FILTER_OPTIONS)[number];

export const DEFAULT_MEMBERSHIP_TIERS: MembershipTier[] = [
  { id: "tier-comped", slug: "comped", name: "Comped", listPriceMonthly: 0, sortOrder: 1 },
  { id: "tier-trial", slug: "trial", name: "Trial", listPriceMonthly: 0, sortOrder: 2 },
  {
    id: "tier-self-coached",
    slug: "self_coached",
    name: "Self-Coached",
    listPriceMonthly: 29,
    sortOrder: 3,
  },
  {
    id: "tier-paid-a",
    slug: "paid_tier_a",
    name: "Paid Tier A",
    listPriceMonthly: 99,
    sortOrder: 4,
  },
  {
    id: "tier-paid-b",
    slug: "paid_tier_b",
    name: "Paid Tier B",
    listPriceMonthly: 199,
    sortOrder: 5,
  },
];

export interface AthleteProgramAssignment {
  id: string;
  athleteId: string;
  programId: string | null;
  programTitle: string;
  startDate: string | null;
  endDate: string | null;
  status: string;
}

export interface PeriodStats {
  programmed: number;
  completed: number;
  completionRate: number;
}

export interface PeriodComparison {
  id: "week" | "month" | "ytd" | "calendar_year";
  title: string;
  currentLabel: string;
  previousLabel: string;
  current: PeriodStats;
  previous: PeriodStats;
}

export interface RosterMovementMetrics {
  totalThisMonth: number;
  totalLastMonth: number;
  newThisMonth: number;
  returningCarriedOver: number;
  reactivated: number;
}

export interface MembershipBreakdownRow {
  tierId: string;
  tierName: string;
  activeCount: number;
  listPriceMonthly: number;
  shadowMrr: number;
}

export interface CoachDashboardMetrics {
  source: "rpc" | "computed";
  referenceYear: number;
  priorYear: number;
  week: PeriodComparison;
  month: PeriodComparison;
  ytd: PeriodComparison;
  calendarYear: PeriodComparison;
  roster: RosterMovementMetrics;
  shadowMrr: number;
  arpu: number;
  membershipBreakdown: MembershipBreakdownRow[];
}

export function normalizeTierLabel(name: string | null | undefined): string {
  return (name ?? "").trim().toLowerCase().replace(/[\s_-]+/g, "");
}

export function resolveAthleteTier(
  athlete: Athlete,
  tiers: readonly MembershipTier[],
): MembershipTier | null {
  if (athlete.membershipTierId) {
    const byId = tiers.find((t) => t.id === athlete.membershipTierId);
    if (byId) return byId;
  }
  if (athlete.membershipTierName) {
    const target = normalizeTierLabel(athlete.membershipTierName);
    const byName = tiers.find(
      (t) => normalizeTierLabel(t.name) === target || normalizeTierLabel(t.slug) === target,
    );
    if (byName) return byName;
  }
  if (normalizeTierLabel(athlete.sport) === "selfcoached") {
    return tiers.find((t) => normalizeTierLabel(t.name) === "selfcoached") ?? null;
  }
  return null;
}

export function athleteMatchesTierFilter(
  athlete: Athlete,
  filter: TierFilterOption | string,
  tiers: readonly MembershipTier[],
): boolean {
  if (!filter || filter === "All") return true;
  const target = normalizeTierLabel(filter);
  const resolved = resolveAthleteTier(athlete, tiers);
  if (resolved) {
    return (
      resolved.id === filter ||
      normalizeTierLabel(resolved.name) === target ||
      normalizeTierLabel(resolved.slug) === target
    );
  }
  if (athlete.membershipTierName) {
    return normalizeTierLabel(athlete.membershipTierName) === target;
  }
  return false;
}

export function isStrictlyCompletedSession(session: Scheduled): boolean {
  if (!session.completed) return false;
  if (
    session.status === "in_progress" ||
    session.status === "partial" ||
    session.status === "skipped" ||
    session.status === "not_started"
  ) {
    return false;
  }
  return true;
}

export function computeAssignmentQueues(params: {
  athletes: readonly Athlete[];
  assignments: readonly AthleteProgramAssignment[];
  scheduled: readonly Scheduled[];
  pendingReviews: readonly PendingOneRmReview[];
  referenceDate?: Date;
}): CoachTodoQueue {
  const { athletes, assignments, scheduled, pendingReviews, referenceDate = new Date() } = params;
  const today = startOfDay(referenceDate);
  const pendingApprovals = pendingReviews.filter((r) => r.status === "pending");
  const noActiveProgram: AthleteProgrammingStatus[] = [];
  const expiringSoon: AthleteProgrammingStatus[] = [];
  const athleteStatuses: Record<string, AthleteProgrammingStatus> = {};

  const hasAssignmentsData = assignments.length > 0;

  for (const athlete of athletes) {
    if (athlete.isActive === false) {
      const inactiveEntry: AthleteProgrammingStatus = {
        athleteId: athlete.id,
        athleteName: athlete.name,
        status: "active",
        daysLeft: 0,
        lastSessionDate: null,
        label: `${athlete.name} (Inactive)`,
      };
      athleteStatuses[athlete.id] = inactiveEntry;
      continue;
    }

    let maxDate: string | null = null;
    if (hasAssignmentsData) {
      const athleteAssignments = assignments.filter(
        (a) =>
          a.athleteId === athlete.id &&
          a.status !== "cancelled" &&
          a.status !== "archived" &&
          a.status !== "removed",
      );
      for (const a of athleteAssignments) {
        if (!a.endDate) continue;
        const cleanDate = a.endDate.slice(0, 10);
        if (!maxDate || cleanDate > maxDate) maxDate = cleanDate;
      }
    }

    // Fall back to scheduled_workouts when no assignment rows exist for this athlete.
    if (!maxDate && !hasAssignmentsData) {
      const sessions = scheduled.filter((s) => s.athleteId === athlete.id);
      maxDate = sessions.reduce<string | null>((latest, s) => {
        if (!s.date) return latest;
        if (!latest || s.date > latest) return s.date;
        return latest;
      }, null);
    }

    let daysLeft = 0;
    if (maxDate) {
      const parsed = parseISO(maxDate);
      if (!Number.isNaN(parsed.getTime())) {
        daysLeft = Math.max(0, differenceInCalendarDays(parsed, today));
      }
    }

    let status: AthleteProgrammingStatusKind = "active";
    let label = formatDaysLeftLabel(athlete.name, daysLeft);
    if (!maxDate || daysLeft <= 0) {
      status = "no_program";
      daysLeft = 0;
      label = `${athlete.name} (No active program)`;
    } else if (daysLeft < 7) {
      status = "expiring_soon";
      label = formatDaysLeftLabel(athlete.name, daysLeft);
    }

    const entry: AthleteProgrammingStatus = {
      athleteId: athlete.id,
      athleteName: athlete.name,
      status,
      daysLeft,
      lastSessionDate: maxDate,
      label,
    };
    athleteStatuses[athlete.id] = entry;
    if (status === "no_program") noActiveProgram.push(entry);
    else if (status === "expiring_soon") expiringSoon.push(entry);
  }

  return {
    pendingApprovals,
    noActiveProgram,
    expiringSoon,
    athleteStatuses,
  };
}

function toNumber(raw: unknown, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function buildPeriodStats(programmed: number, completed: number): PeriodStats {
  const safeProg = Math.max(0, programmed);
  const safeComp = Math.max(0, Math.min(completed, safeProg || completed));
  const rate = safeProg > 0 ? Math.round((safeComp / safeProg) * 1000) / 10 : 0;
  return { programmed: safeProg, completed: safeComp, completionRate: rate };
}

function sessionsInRange(
  sessions: readonly Scheduled[],
  startIso: string,
  endIso: string,
): PeriodStats {
  let programmed = 0;
  let completed = 0;
  for (const s of sessions) {
    const d = s.date ? s.date.slice(0, 10) : "";
    if (!d || d < startIso || d > endIso) continue;
    programmed += 1;
    if (isStrictlyCompletedSession(s)) completed += 1;
  }
  return buildPeriodStats(programmed, completed);
}

export function computeFallbackCoachMetrics(params: {
  athletes: readonly Athlete[];
  scheduled: readonly Scheduled[];
  tiers: readonly MembershipTier[];
  tierFilter: TierFilterOption | string;
  referenceDate?: Date;
}): CoachDashboardMetrics {
  const { athletes, scheduled, tiers, tierFilter, referenceDate = new Date() } = params;
  const activeTiers = tiers.length > 0 ? tiers : DEFAULT_MEMBERSHIP_TIERS;
  const filteredAthletes = athletes.filter((a) =>
    athleteMatchesTierFilter(a, tierFilter, activeTiers),
  );
  const allowedIds = new Set(filteredAthletes.map((a) => a.id));
  const filteredSessions = scheduled.filter((s) => allowedIds.has(s.athleteId));

  const today = startOfDay(referenceDate);
  const refYear = today.getFullYear();
  const prevYear = refYear - 1;

  const thisWeekStart = format(startOfWeek(today, { weekStartsOn: 1 }), "yyyy-MM-dd");
  const thisWeekEnd = format(endOfWeek(today, { weekStartsOn: 1 }), "yyyy-MM-dd");
  const lastWeekStart = format(subDays(startOfWeek(today, { weekStartsOn: 1 }), 7), "yyyy-MM-dd");
  const lastWeekEnd = format(subDays(endOfWeek(today, { weekStartsOn: 1 }), 7), "yyyy-MM-dd");

  const thisMonthStart = format(startOfMonth(today), "yyyy-MM-dd");
  const thisMonthEnd = format(endOfMonth(today), "yyyy-MM-dd");
  const lastMonthDate = subMonths(today, 1);
  const lastMonthStart = format(startOfMonth(lastMonthDate), "yyyy-MM-dd");
  const lastMonthEnd = format(endOfMonth(lastMonthDate), "yyyy-MM-dd");

  const ytdCurrentStart = format(startOfYear(today), "yyyy-MM-dd");
  const ytdCurrentEnd = format(today, "yyyy-MM-dd");
  const priorSameDay = subYears(today, 1);
  const ytdPrevStart = format(startOfYear(priorSameDay), "yyyy-MM-dd");
  const ytdPrevEnd = format(priorSameDay, "yyyy-MM-dd");

  const calCurrStart = format(startOfYear(today), "yyyy-MM-dd");
  const calCurrEnd = format(endOfYear(today), "yyyy-MM-dd");
  const calPrevStart = format(startOfYear(priorSameDay), "yyyy-MM-dd");
  const calPrevEnd = format(endOfYear(priorSameDay), "yyyy-MM-dd");

  const thisMonthPrefix = format(today, "yyyy-MM");
  let activeThisMonth = 0;
  let newThisMonth = 0;
  let reactivated = 0;
  let totalLastMonth = 0;
  for (const a of filteredAthletes) {
    const isAct = a.isActive !== false;
    const createdMonth = a.createdAt ? a.createdAt.slice(0, 7) : "";
    const reactMonth = a.reactivatedAt ? a.reactivatedAt.slice(0, 7) : "";
    if (isAct) activeThisMonth += 1;
    if (createdMonth === thisMonthPrefix) newThisMonth += 1;
    else if (createdMonth && createdMonth < thisMonthPrefix) totalLastMonth += 1;
    else if (!createdMonth && isAct) totalLastMonth += 1;
    if (isAct && reactMonth === thisMonthPrefix) reactivated += 1;
  }
  const returningCarriedOver = Math.max(0, activeThisMonth - newThisMonth - reactivated);

  const countByTier = new Map<string, number>();
  for (const a of filteredAthletes) {
    if (a.isActive === false) continue;
    const t = resolveAthleteTier(a, activeTiers);
    const key = t ? t.id : "unassigned";
    countByTier.set(key, (countByTier.get(key) ?? 0) + 1);
  }

  const membershipBreakdown: MembershipBreakdownRow[] = activeTiers
    .filter((t) => tierFilter === "All" || athleteMatchesTierFilter({ ...sampleEmptyAthlete(), membershipTierId: t.id, membershipTierName: t.name }, tierFilter, activeTiers))
    .map((t) => {
      const count = countByTier.get(t.id) ?? 0;
      const mrr = Math.round(count * t.listPriceMonthly * 100) / 100;
      return {
        tierId: t.id,
        tierName: t.name,
        activeCount: count,
        listPriceMonthly: t.listPriceMonthly,
        shadowMrr: mrr,
      };
    });

  const unassignedCount = countByTier.get("unassigned") ?? 0;
  if (unassignedCount > 0 && tierFilter === "All") {
    membershipBreakdown.push({
      tierId: "unassigned",
      tierName: "Unassigned",
      activeCount: unassignedCount,
      listPriceMonthly: 0,
      shadowMrr: 0,
    });
  }

  const shadowMrr =
    Math.round(membershipBreakdown.reduce((sum, r) => sum + r.shadowMrr, 0) * 100) / 100;
  const activeRosterTotal = membershipBreakdown.reduce((sum, r) => sum + r.activeCount, 0);
  const arpu = activeRosterTotal > 0 ? Math.round((shadowMrr / activeRosterTotal) * 100) / 100 : 0;

  return {
    source: "computed",
    referenceYear: refYear,
    priorYear: prevYear,
    week: {
      id: "week",
      title: "This Week vs Last Week",
      currentLabel: "This Week",
      previousLabel: "Last Week",
      current: sessionsInRange(filteredSessions, thisWeekStart, thisWeekEnd),
      previous: sessionsInRange(filteredSessions, lastWeekStart, lastWeekEnd),
    },
    month: {
      id: "month",
      title: "This Month vs Last Month",
      currentLabel: "This Month",
      previousLabel: "Last Month",
      current: sessionsInRange(filteredSessions, thisMonthStart, thisMonthEnd),
      previous: sessionsInRange(filteredSessions, lastMonthStart, lastMonthEnd),
    },
    ytd: {
      id: "ytd",
      title: `YTD (${refYear} vs ${prevYear})`,
      currentLabel: `${refYear} YTD`,
      previousLabel: `${prevYear} YTD`,
      current: sessionsInRange(filteredSessions, ytdCurrentStart, ytdCurrentEnd),
      previous: sessionsInRange(filteredSessions, ytdPrevStart, ytdPrevEnd),
    },
    calendarYear: {
      id: "calendar_year",
      title: `Calendar Year (${refYear} vs ${prevYear})`,
      currentLabel: `${refYear} Calendar`,
      previousLabel: `${prevYear} Calendar`,
      current: sessionsInRange(filteredSessions, calCurrStart, calCurrEnd),
      previous: sessionsInRange(filteredSessions, calPrevStart, calPrevEnd),
    },
    roster: {
      totalThisMonth: activeThisMonth,
      totalLastMonth,
      newThisMonth,
      returningCarriedOver,
      reactivated,
    },
    shadowMrr,
    arpu,
    membershipBreakdown,
  };
}

function sampleEmptyAthlete(): Athlete {
  return {
    id: "",
    name: "",
    initials: "",
    sport: "",
    dob: "",
    bodyweight: 0,
    unit: "lb",
    roundingIncrement: 5,
    program: "",
    maxes: {},
    color: "mint",
  };
}

function parsePeriodStats(raw: unknown, fallback: PeriodStats): PeriodStats {
  if (!raw || typeof raw !== "object") return fallback;
  const r = raw as Record<string, unknown>;
  const programmed = toNumber(
    r["programmed"] ?? r["sessions_programmed"] ?? r["total"] ?? fallback.programmed,
    fallback.programmed,
  );
  const completed = toNumber(
    r["completed"] ?? r["sessions_completed"] ?? r["strictly_completed"] ?? fallback.completed,
    fallback.completed,
  );
  const explicitRate = r["completion_rate"] ?? r["rate"];
  const completionRate =
    explicitRate !== undefined && explicitRate !== null
      ? Math.round(toNumber(explicitRate, fallback.completionRate) * 10) / 10
      : programmed > 0
        ? Math.round((completed / programmed) * 1000) / 10
        : 0;
  return { programmed, completed, completionRate };
}

export function normalizeRpcMetricsResponse(
  raw: unknown,
  fallback: CoachDashboardMetrics,
): CoachDashboardMetrics {
  if (!raw || typeof raw !== "object") return fallback;
  const r = raw as Record<string, unknown>;
  const periods = (r["periods"] ?? r) as Record<string, unknown>;

  const weekObj = (periods["week"] ?? {}) as Record<string, unknown>;
  const monthObj = (periods["month"] ?? {}) as Record<string, unknown>;
  const ytdObj = (periods["ytd"] ?? {}) as Record<string, unknown>;
  const calObj = (periods["calendar_year"] ?? periods["calendarYear"] ?? {}) as Record<
    string,
    unknown
  >;

  const rosterObj = (r["roster"] ?? r["roster_movement"] ?? {}) as Record<string, unknown>;
  const shadowObj = (r["shadow_revenue"] ?? r) as Record<string, unknown>;
  const rawBreakdown =
    shadowObj["membership_breakdown"] ?? r["membership_breakdown"] ?? r["tier_breakdown"];

  const membershipBreakdown: MembershipBreakdownRow[] = Array.isArray(rawBreakdown)
    ? rawBreakdown.map((item, idx) => {
        const b = (item ?? {}) as Record<string, unknown>;
        const activeCount = toNumber(b["active_count"] ?? b["count"] ?? 0);
        const listPriceMonthly = toNumber(
          b["list_price_monthly"] ??
            b["list_price"] ??
            (b["list_price_cents"] !== undefined ? toNumber(b["list_price_cents"]) / 100 : 0),
        );
        const shadowMrr =
          b["shadow_mrr"] !== undefined
            ? toNumber(b["shadow_mrr"])
            : Math.round(activeCount * listPriceMonthly * 100) / 100;
        return {
          tierId: String(b["tier_id"] ?? b["id"] ?? `tier-${idx}`),
          tierName: String(b["tier_name"] ?? b["name"] ?? "Tier"),
          activeCount,
          listPriceMonthly,
          shadowMrr,
        };
      })
    : fallback.membershipBreakdown;

  const shadowMrr =
    shadowObj["shadow_mrr"] !== undefined
      ? toNumber(shadowObj["shadow_mrr"], fallback.shadowMrr)
      : fallback.shadowMrr;
  const arpu =
    shadowObj["arpu"] !== undefined
      ? toNumber(shadowObj["arpu"], fallback.arpu)
      : fallback.arpu;

  return {
    source: "rpc",
    referenceYear: fallback.referenceYear,
    priorYear: fallback.priorYear,
    week: {
      ...fallback.week,
      current: parsePeriodStats(
        weekObj["current"] ?? r["this_week"],
        fallback.week.current,
      ),
      previous: parsePeriodStats(
        weekObj["previous"] ?? r["last_week"],
        fallback.week.previous,
      ),
    },
    month: {
      ...fallback.month,
      current: parsePeriodStats(
        monthObj["current"] ?? r["this_month"],
        fallback.month.current,
      ),
      previous: parsePeriodStats(
        monthObj["previous"] ?? r["last_month"],
        fallback.month.previous,
      ),
    },
    ytd: {
      ...fallback.ytd,
      current: parsePeriodStats(
        ytdObj["current"] ?? r["ytd_current"],
        fallback.ytd.current,
      ),
      previous: parsePeriodStats(
        ytdObj["previous"] ?? r["ytd_previous"],
        fallback.ytd.previous,
      ),
    },
    calendarYear: {
      ...fallback.calendarYear,
      current: parsePeriodStats(
        calObj["current"] ?? r["calendar_year_current"],
        fallback.calendarYear.current,
      ),
      previous: parsePeriodStats(
        calObj["previous"] ?? r["calendar_year_previous"],
        fallback.calendarYear.previous,
      ),
    },
    roster: {
      totalThisMonth: toNumber(
        rosterObj["total_this_month"] ?? rosterObj["total_current"],
        fallback.roster.totalThisMonth,
      ),
      totalLastMonth: toNumber(
        rosterObj["total_last_month"] ?? rosterObj["total_previous"],
        fallback.roster.totalLastMonth,
      ),
      newThisMonth: toNumber(
        rosterObj["new_this_month"] ?? rosterObj["new_count"],
        fallback.roster.newThisMonth,
      ),
      returningCarriedOver: toNumber(
        rosterObj["returning_carried_over"] ??
          rosterObj["returning"] ??
          rosterObj["carried_over"],
        fallback.roster.returningCarriedOver,
      ),
      reactivated: toNumber(
        rosterObj["reactivated"] ?? rosterObj["reactivated_count"],
        fallback.roster.reactivated,
      ),
    },
    shadowMrr,
    arpu,
    membershipBreakdown,
  };
}

export function formatCurrency(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    maximumFractionDigits: safe % 1 === 0 ? 0 : 2,
  }).format(safe);
}

export function formatPercent(value: number): string {
  const safe = Number.isFinite(value) ? value : 0;
  return `${Math.round(safe * 10) / 10}%`;
}
