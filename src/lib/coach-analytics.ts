import {
  format,
  startOfDay,
  startOfMonth,
  startOfYear,
  subDays,
  subMonths,
  subYears,
} from "date-fns";
import {
  DEFAULT_MEMBERSHIP_TIERS,
  athleteMatchesTierFilter,
  isStrictlyCompletedSession,
  normalizeTierLabel,
  resolveAthleteTier,
  type MembershipBreakdownRow,
  type MembershipTier,
  type RosterMovementMetrics,
} from "./coach-crm";
import { calculateWorkload } from "./strength-workload-adapter";
import {
  blockWorkItems,
  isRestBlock,
  type Athlete,
  type Exercise,
  type PendingOneRmReview,
  type Scheduled,
  type Workout,
} from "./training";

export type AnalyticsTab = "billing" | "compliance" | "performance";
export type AnalyticsScopeMode = "all" | "tier" | "athlete";
export type BillingSubView = "ytd" | "annual" | "quarterly" | "monthly";
export type ComplianceWindowKey = "ytd" | "7d" | "30d" | "3m" | "6m" | "12m" | "24m";
export type PerformanceRangePreset = "30d" | "90d" | "180d" | "ytd" | "12m";

export const BILLING_SUB_VIEWS: readonly { id: BillingSubView; label: string }[] = [
  { id: "ytd", label: "YTD" },
  { id: "annual", label: "Annual" },
  { id: "quarterly", label: "Quarterly" },
  { id: "monthly", label: "Monthly" },
];

export const COMPLIANCE_WINDOWS: readonly { id: ComplianceWindowKey; label: string }[] = [
  { id: "ytd", label: "YTD" },
  { id: "7d", label: "7d" },
  { id: "30d", label: "30d" },
  { id: "3m", label: "3m" },
  { id: "6m", label: "6m" },
  { id: "12m", label: "12m" },
  { id: "24m", label: "24m" },
];

export const PERFORMANCE_PRESETS: readonly { id: PerformanceRangePreset; label: string }[] = [
  { id: "30d", label: "30d" },
  { id: "90d", label: "90d" },
  { id: "180d", label: "180d" },
  { id: "ytd", label: "YTD" },
  { id: "12m", label: "12m" },
];

export interface AnalyticsGlobalFilter {
  scope: AnalyticsScopeMode;
  tierFilter: string;
  athleteId: string;
  exercise: string; // "All" or exact exercise name
}

export interface BillingSeriesPoint {
  label: string;
  shadowTotal: number;
  priorTotal: number;
  activeCount: number;
  arpu: number;
}

export interface BillingAnalytics {
  subView: BillingSubView;
  periodLabel: string;
  shadowMrr: number;
  periodTotal: number;
  priorPeriodTotal: number;
  arpu: number;
  deltaPct: number;
  activeClients: number;
  isProjectedShadow: boolean;
  series: BillingSeriesPoint[];
  tierBreakdown: MembershipBreakdownRow[];
  roster: RosterMovementMetrics;
}

export interface ComplianceWindowRow {
  window: ComplianceWindowKey;
  label: string;
  startDate: string;
  endDate: string;
  scheduled: number;
  completed: number;
  excludedPartial: number;
  completionRate: number;
}

export interface PerformanceExerciseRow {
  exercise: string;
  oneRmChangePct: number | null;
  oneRmDeltaAbs: number | null;
  workload: number;
  stress: number;
  sessions: number;
  unit: "lb" | "kg";
}

export interface PerformanceAnalytics {
  startDate: string;
  endDate: string;
  avgOneRmDeltaPct: number | null;
  totalWorkload: number;
  totalMechanicalStress: number;
  exerciseRows: PerformanceExerciseRow[];
}

export interface CoachAnalyticsV1Payload {
  source: "rpc" | "computed";
  billing: BillingAnalytics;
  compliance: {
    windows: ComplianceWindowRow[];
  };
  performance: PerformanceAnalytics;
}

function toNum(raw: unknown, fallback = 0): number {
  const n = Number(raw);
  return Number.isFinite(n) ? n : fallback;
}

function round1(n: number): number {
  return Math.round(n * 10) / 10;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function normalizeExerciseKey(name: string | undefined | null): string {
  return (name ?? "").trim().toLowerCase();
}

export function getPerformancePresetRange(
  preset: PerformanceRangePreset,
  referenceDate: Date,
): { startDate: string; endDate: string } {
  const today = startOfDay(referenceDate);
  const endDate = format(today, "yyyy-MM-dd");
  switch (preset) {
    case "30d":
      return { startDate: format(subDays(today, 29), "yyyy-MM-dd"), endDate };
    case "90d":
      return { startDate: format(subDays(today, 89), "yyyy-MM-dd"), endDate };
    case "180d":
      return { startDate: format(subDays(today, 179), "yyyy-MM-dd"), endDate };
    case "ytd":
      return { startDate: format(startOfYear(today), "yyyy-MM-dd"), endDate };
    case "12m":
      return { startDate: format(subMonths(today, 12), "yyyy-MM-dd"), endDate };
  }
}

export function getDefaultPerformanceRange(referenceDate: Date): {
  startDate: string;
  endDate: string;
} {
  return getPerformancePresetRange("90d", referenceDate);
}

export function filterAthletesByAnalyticsScope(
  athletes: readonly Athlete[],
  filter: Pick<AnalyticsGlobalFilter, "scope" | "tierFilter" | "athleteId">,
  tiers: readonly MembershipTier[],
): Athlete[] {
  const activeTiers = tiers.length > 0 ? tiers : DEFAULT_MEMBERSHIP_TIERS;
  if (filter.scope === "athlete") {
    if (!filter.athleteId) return [...athletes];
    return athletes.filter((a) => a.id === filter.athleteId);
  }
  if (filter.scope === "tier") {
    if (!filter.tierFilter || filter.tierFilter === "All") return [...athletes];
    return athletes.filter((a) => athleteMatchesTierFilter(a, filter.tierFilter, activeTiers));
  }
  return [...athletes];
}

export function extractAvailableExercises(params: {
  scheduled: readonly Scheduled[];
  athletes: readonly Athlete[];
  pendingReviews: readonly PendingOneRmReview[];
  library?: readonly Exercise[];
}): string[] {
  const seen = new Map<string, string>();
  const register = (raw: string | null | undefined) => {
    const clean = (raw ?? "").trim();
    if (!clean) return;
    const key = normalizeExerciseKey(clean);
    if (!seen.has(key)) seen.set(key, clean);
  };

  for (const s of params.scheduled) {
    const sourceBlocks =
      s.loggedBlocks && s.loggedBlocks.length > 0 ? s.loggedBlocks : s.blocks;
    for (const block of sourceBlocks) {
      if (isRestBlock(block)) continue;
      for (const item of blockWorkItems(block)) {
        register(item.exercise);
      }
    }
  }
  for (const r of params.pendingReviews) register(r.exercise);
  for (const a of params.athletes) {
    for (const key of Object.keys(a.maxes ?? {})) register(key);
  }
  for (const ex of params.library ?? []) register(ex.name);

  return [...seen.values()].sort((a, b) => a.localeCompare(b));
}

function emptyAthleteStub(): Athlete {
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

function isAthleteActiveAtMonthEnd(athlete: Athlete, monthEndIso: string): boolean {
  if (athlete.isActive === false) {
    // Exclude inactive athletes from shadow billing unless we only look at current state.
    return false;
  }
  const created = athlete.createdAt ? athlete.createdAt.slice(0, 10) : "";
  if (created && created > monthEndIso) return false;
  return true;
}

function monthlyShadowTotalForDate(
  athletes: readonly Athlete[],
  tiers: readonly MembershipTier[],
  dateIso: string,
): { total: number; count: number } {
  let total = 0;
  let count = 0;
  for (const a of athletes) {
    if (!isAthleteActiveAtMonthEnd(a, dateIso)) continue;
    count += 1;
    const tier = resolveAthleteTier(a, tiers);
    total += tier?.listPriceMonthly ?? 0;
  }
  return { total: round2(total), count };
}

export function computeFallbackBillingAnalytics(params: {
  athletes: readonly Athlete[];
  tiers: readonly MembershipTier[];
  filter: AnalyticsGlobalFilter;
  subView: BillingSubView;
  referenceDate?: Date;
}): BillingAnalytics {
  const { athletes, filter, subView, referenceDate = new Date() } = params;
  const activeTiers = params.tiers.length > 0 ? params.tiers : DEFAULT_MEMBERSHIP_TIERS;
  const scoped = filterAthletesByAnalyticsScope(athletes, filter, activeTiers);
  const today = startOfDay(referenceDate);
  const refYear = today.getFullYear();
  const prevYear = refYear - 1;
  const refMonthIndex = today.getMonth(); // 0..11

  const countByTier = new Map<string, number>();
  for (const a of scoped) {
    if (a.isActive === false) continue;
    const t = resolveAthleteTier(a, activeTiers);
    const key = t ? t.id : "unassigned";
    countByTier.set(key, (countByTier.get(key) ?? 0) + 1);
  }

  const tierBreakdown: MembershipBreakdownRow[] = activeTiers
    .filter((t) => {
      if (filter.scope === "tier" && filter.tierFilter !== "All") {
        return athleteMatchesTierFilter(
          { ...emptyAthleteStub(), membershipTierId: t.id, membershipTierName: t.name },
          filter.tierFilter,
          activeTiers,
        );
      }
      if (filter.scope === "athlete") {
        return (countByTier.get(t.id) ?? 0) > 0;
      }
      return true;
    })
    .map((t) => {
      const activeCount = countByTier.get(t.id) ?? 0;
      return {
        tierId: t.id,
        tierName: t.name,
        activeCount,
        listPriceMonthly: t.listPriceMonthly,
        shadowMrr: round2(activeCount * t.listPriceMonthly),
      };
    });

  const unassignedCount = countByTier.get("unassigned") ?? 0;
  if (unassignedCount > 0 && filter.scope !== "tier") {
    tierBreakdown.push({
      tierId: "unassigned",
      tierName: "Unassigned",
      activeCount: unassignedCount,
      listPriceMonthly: 0,
      shadowMrr: 0,
    });
  }

  const shadowMrr = round2(tierBreakdown.reduce((sum, r) => sum + r.shadowMrr, 0));
  const activeClients = tierBreakdown.reduce((sum, r) => sum + r.activeCount, 0);
  const arpu = activeClients > 0 ? round2(shadowMrr / activeClients) : 0;

  // Roster movement snapshot
  const thisMonthPrefix = format(today, "yyyy-MM");
  let activeThisMonth = 0;
  let newThisMonth = 0;
  let reactivated = 0;
  let totalLastMonth = 0;
  for (const a of scoped) {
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

  const series: BillingSeriesPoint[] = [];
  let periodTotal = shadowMrr;
  let priorPeriodTotal = 0;
  let periodLabel = "";

  if (subView === "ytd") {
    periodLabel = `${refYear} YTD vs ${prevYear} YTD`;
    let curSum = 0;
    let prevSum = 0;
    for (let m = 0; m <= refMonthIndex; m += 1) {
      const curDate = new Date(refYear, m, 28);
      const prevDate = new Date(prevYear, m, 28);
      const cur = monthlyShadowTotalForDate(scoped, activeTiers, format(curDate, "yyyy-MM-dd"));
      const prev = monthlyShadowTotalForDate(scoped, activeTiers, format(prevDate, "yyyy-MM-dd"));
      curSum += cur.total;
      prevSum += prev.total;
      series.push({
        label: format(curDate, "MMM"),
        shadowTotal: cur.total,
        priorTotal: prev.total,
        activeCount: cur.count,
        arpu: cur.count > 0 ? round2(cur.total / cur.count) : 0,
      });
    }
    periodTotal = round2(curSum);
    priorPeriodTotal = round2(prevSum);
  } else if (subView === "annual") {
    periodLabel = `Annual Run-Rate (${prevYear - 1}–${refYear})`;
    for (const yr of [refYear - 2, refYear - 1, refYear]) {
      let yrSum = 0;
      let priorYrSum = 0;
      let lastCount = 0;
      for (let m = 0; m < 12; m += 1) {
        const dt = format(new Date(yr, m, 28), "yyyy-MM-dd");
        const prevDt = format(new Date(yr - 1, m, 28), "yyyy-MM-dd");
        const cur = monthlyShadowTotalForDate(scoped, activeTiers, dt);
        const prev = monthlyShadowTotalForDate(scoped, activeTiers, prevDt);
        yrSum += cur.total;
        priorYrSum += prev.total;
        lastCount = cur.count;
      }
      series.push({
        label: String(yr),
        shadowTotal: round2(yrSum),
        priorTotal: round2(priorYrSum),
        activeCount: lastCount,
        arpu: lastCount > 0 ? round2(yrSum / 12 / lastCount) : 0,
      });
    }
    periodTotal = series[series.length - 1]?.shadowTotal ?? 0;
    priorPeriodTotal = series[series.length - 2]?.shadowTotal ?? 0;
  } else if (subView === "quarterly") {
    periodLabel = `Quarterly (${refYear} vs ${prevYear})`;
    for (let q = 0; q < 4; q += 1) {
      let qSum = 0;
      let prevQSum = 0;
      let endCount = 0;
      for (let offset = 0; offset < 3; offset += 1) {
        const m = q * 3 + offset;
        const cur = monthlyShadowTotalForDate(
          scoped,
          activeTiers,
          format(new Date(refYear, m, 28), "yyyy-MM-dd"),
        );
        const prev = monthlyShadowTotalForDate(
          scoped,
          activeTiers,
          format(new Date(prevYear, m, 28), "yyyy-MM-dd"),
        );
        qSum += cur.total;
        prevQSum += prev.total;
        endCount = cur.count;
      }
      series.push({
        label: `Q${q + 1}`,
        shadowTotal: round2(qSum),
        priorTotal: round2(prevQSum),
        activeCount: endCount,
        arpu: endCount > 0 ? round2(qSum / 3 / endCount) : 0,
      });
    }
    const currentQuarterIdx = Math.floor(refMonthIndex / 3);
    periodTotal = series[currentQuarterIdx]?.shadowTotal ?? 0;
    priorPeriodTotal = series[currentQuarterIdx]?.priorTotal ?? 0;
  } else {
    periodLabel = "Monthly (Last 6 Months)";
    for (let i = 5; i >= 0; i -= 1) {
      const mDate = startOfMonth(subMonths(today, i));
      const pDate = startOfMonth(subYears(mDate, 1));
      const cur = monthlyShadowTotalForDate(
        scoped,
        activeTiers,
        format(new Date(mDate.getFullYear(), mDate.getMonth(), 28), "yyyy-MM-dd"),
      );
      const prev = monthlyShadowTotalForDate(
        scoped,
        activeTiers,
        format(new Date(pDate.getFullYear(), pDate.getMonth(), 28), "yyyy-MM-dd"),
      );
      series.push({
        label: format(mDate, "MMM yy"),
        shadowTotal: cur.total,
        priorTotal: prev.total,
        activeCount: cur.count,
        arpu: cur.count > 0 ? round2(cur.total / cur.count) : 0,
      });
    }
    periodTotal = series[series.length - 1]?.shadowTotal ?? shadowMrr;
    priorPeriodTotal = series[series.length - 2]?.shadowTotal ?? 0;
  }

  const deltaPct =
    priorPeriodTotal > 0
      ? round1(((periodTotal - priorPeriodTotal) / priorPeriodTotal) * 100)
      : periodTotal > 0
        ? 100
        : 0;

  return {
    subView,
    periodLabel,
    shadowMrr,
    periodTotal,
    priorPeriodTotal,
    arpu,
    deltaPct,
    activeClients,
    isProjectedShadow: true,
    series,
    tierBreakdown,
    roster: {
      totalThisMonth: activeThisMonth,
      totalLastMonth,
      newThisMonth,
      returningCarriedOver,
      reactivated,
    },
  };
}

function getComplianceRange(
  windowKey: ComplianceWindowKey,
  referenceDate: Date,
): { startDate: string; endDate: string } {
  const today = startOfDay(referenceDate);
  const endDate = format(today, "yyyy-MM-dd");
  switch (windowKey) {
    case "ytd":
      return { startDate: format(startOfYear(today), "yyyy-MM-dd"), endDate };
    case "7d":
      return { startDate: format(subDays(today, 6), "yyyy-MM-dd"), endDate };
    case "30d":
      return { startDate: format(subDays(today, 29), "yyyy-MM-dd"), endDate };
    case "3m":
      return { startDate: format(subMonths(today, 3), "yyyy-MM-dd"), endDate };
    case "6m":
      return { startDate: format(subMonths(today, 6), "yyyy-MM-dd"), endDate };
    case "12m":
      return { startDate: format(subMonths(today, 12), "yyyy-MM-dd"), endDate };
    case "24m":
      return { startDate: format(subMonths(today, 24), "yyyy-MM-dd"), endDate };
  }
}

export function computeFallbackComplianceAnalytics(params: {
  athletes: readonly Athlete[];
  scheduled: readonly Scheduled[];
  tiers: readonly MembershipTier[];
  filter: AnalyticsGlobalFilter;
  referenceDate?: Date;
}): { windows: ComplianceWindowRow[] } {
  const { athletes, scheduled, filter, referenceDate = new Date() } = params;
  const activeTiers = params.tiers.length > 0 ? params.tiers : DEFAULT_MEMBERSHIP_TIERS;
  const scoped = filterAthletesByAnalyticsScope(athletes, filter, activeTiers);
  const allowedIds = new Set(scoped.map((a) => a.id));
  const sessions = scheduled.filter((s) => allowedIds.has(s.athleteId));

  const windows: ComplianceWindowRow[] = COMPLIANCE_WINDOWS.map(({ id, label }) => {
    const { startDate, endDate } = getComplianceRange(id, referenceDate);
    let countScheduled = 0;
    let countCompleted = 0;
    let excludedPartial = 0;
    for (const s of sessions) {
      const d = s.date ? s.date.slice(0, 10) : "";
      if (!d || d < startDate || d > endDate) continue;
      countScheduled += 1;
      if (isStrictlyCompletedSession(s)) {
        countCompleted += 1;
      } else if (
        s.status === "partial" ||
        s.status === "in_progress" ||
        (s.completed && s.status !== "completed")
      ) {
        excludedPartial += 1;
      }
    }
    const completionRate =
      countScheduled > 0 ? round1((countCompleted / countScheduled) * 100) : 0;
    return {
      window: id,
      label,
      startDate,
      endDate,
      scheduled: countScheduled,
      completed: countCompleted,
      excludedPartial,
      completionRate,
    };
  });

  return { windows };
}

export function computeFallbackPerformanceAnalytics(params: {
  athletes: readonly Athlete[];
  scheduled: readonly Scheduled[];
  pendingReviews: readonly PendingOneRmReview[];
  tiers: readonly MembershipTier[];
  library?: readonly Exercise[];
  filter: AnalyticsGlobalFilter;
  startDate: string;
  endDate: string;
}): PerformanceAnalytics {
  const { athletes, scheduled, pendingReviews, filter, startDate, endDate } = params;
  const library = params.library ? [...params.library] : [];
  const activeTiers = params.tiers.length > 0 ? params.tiers : DEFAULT_MEMBERSHIP_TIERS;
  const scoped = filterAthletesByAnalyticsScope(athletes, filter, activeTiers);
  const athleteById = new Map(scoped.map((a) => [a.id, a]));
  const exerciseFilterKey =
    filter.exercise && filter.exercise !== "All" ? normalizeExerciseKey(filter.exercise) : null;

  interface Acc {
    displayName: string;
    workload: number;
    stress: number;
    sessionIds: Set<string>;
    unit: "lb" | "kg";
    deltaPcts: number[];
    deltaAbs: number[];
  }
  const byExercise = new Map<string, Acc>();
  const ensure = (name: string, unit: "lb" | "kg"): Acc => {
    const key = normalizeExerciseKey(name);
    let existing = byExercise.get(key);
    if (!existing) {
      existing = {
        displayName: name.trim(),
        workload: 0,
        stress: 0,
        sessionIds: new Set(),
        unit,
        deltaPcts: [],
        deltaAbs: [],
      };
      byExercise.set(key, existing);
    }
    return existing;
  };

  for (const s of scheduled) {
    const athlete = athleteById.get(s.athleteId);
    if (!athlete) continue;
    const d = s.date ? s.date.slice(0, 10) : "";
    if (!d || d < startDate || d > endDate) continue;

    const blocks = s.loggedBlocks && s.loggedBlocks.length > 0 ? s.loggedBlocks : s.blocks;
    for (const block of blocks) {
      if (isRestBlock(block)) continue;
      for (const item of blockWorkItems(block)) {
        if (!item.exercise?.trim()) continue;
        const exKey = normalizeExerciseKey(item.exercise);
        if (exerciseFilterKey && exKey !== exerciseFilterKey) continue;

        const doneSets = item.sets.filter((set) => set.done);
        const useSets =
          doneSets.length > 0 ? doneSets : isStrictlyCompletedSession(s) ? item.sets : [];
        if (useSets.length === 0) continue;

        const itemWorkload = useSets.reduce((sum, set) => {
          const w = set.weight !== null && Number.isFinite(set.weight) ? Math.max(0, set.weight) : 0;
          const r = Number.isFinite(set.reps) ? Math.max(0, set.reps) : 0;
          return sum + w * r;
        }, 0);

        const syntheticWorkout: Workout = {
          id: s.id,
          name: s.name,
          category: s.category,
          blocks: [
            {
              id: block.id,
              ...(block.blockType ? { blockType: block.blockType } : {}),
              exercise: item.exercise,
              effort: item.effort,
              percent: item.percent,
              ...(item.effortMode ? { effortMode: item.effortMode } : {}),
              ...(item.deSubType ? { deSubType: item.deSubType } : {}),
              ...(item.eTier !== undefined ? { eTier: item.eTier } : {}),
              ...(item.fStruct !== undefined ? { fStruct: item.fStruct } : {}),
              ...(item.mTier !== undefined ? { mTier: item.mTier } : {}),
              ...(item.isUnilateral !== undefined ? { isUnilateral: item.isUnilateral } : {}),
              ...(item.implementCount ? { implementCount: item.implementCount } : {}),
              ...(item.plyoRating !== undefined ? { plyoRating: item.plyoRating } : {}),
              ...(item.side_mode ? { side_mode: item.side_mode } : {}),
              ...(block.roundInterval !== undefined ? { roundInterval: block.roundInterval } : {}),
              sets: useSets.map((set) => ({ ...set, done: true })),
            },
          ],
        };
        const wl = calculateWorkload(syntheticWorkout, athlete, "completed", library);
        const acc = ensure(item.exercise, athlete.unit);
        acc.workload += itemWorkload;
        acc.stress += wl.S_mech;
        acc.sessionIds.add(s.id);
      }
    }
  }

  for (const rev of pendingReviews) {
    const athlete = athleteById.get(rev.athleteId);
    if (!athlete) continue;
    const revDate = (rev.workoutDate || rev.submittedAt || "").slice(0, 10);
    if (revDate && (revDate < startDate || revDate > endDate)) continue;
    const exKey = normalizeExerciseKey(rev.exercise);
    if (exerciseFilterKey && exKey !== exerciseFilterKey) continue;
    if (rev.status === "dismissed") continue;

    const prev = rev.previousOneRM ?? rev.currentOneRm;
    const next = rev.proposedOneRM ?? rev.suggestedOneRm;
    if (prev !== null && prev !== undefined && prev > 0 && next > 0) {
      const pct = ((next - prev) / prev) * 100;
      const acc = ensure(rev.exercise, rev.unit);
      acc.deltaPcts.push(pct);
      acc.deltaAbs.push(next - prev);
    }
  }

  const exerciseRows: PerformanceExerciseRow[] = [...byExercise.values()]
    .map((acc) => ({
      exercise: acc.displayName,
      oneRmChangePct:
        acc.deltaPcts.length > 0
          ? round1(acc.deltaPcts.reduce((a, b) => a + b, 0) / acc.deltaPcts.length)
          : null,
      oneRmDeltaAbs:
        acc.deltaAbs.length > 0
          ? round1(acc.deltaAbs.reduce((a, b) => a + b, 0) / acc.deltaAbs.length)
          : null,
      workload: Math.round(acc.workload),
      stress: round1(acc.stress),
      sessions: acc.sessionIds.size,
      unit: acc.unit,
    }))
    .sort((a, b) => b.workload - a.workload || b.stress - a.stress);

  const allDeltas = exerciseRows
    .map((r) => r.oneRmChangePct)
    .filter((v): v is number => v !== null);
  const avgOneRmDeltaPct =
    allDeltas.length > 0 ? round1(allDeltas.reduce((a, b) => a + b, 0) / allDeltas.length) : null;
  const totalWorkload = Math.round(exerciseRows.reduce((sum, r) => sum + r.workload, 0));
  const totalMechanicalStress = round1(exerciseRows.reduce((sum, r) => sum + r.stress, 0));

  return {
    startDate,
    endDate,
    avgOneRmDeltaPct,
    totalWorkload,
    totalMechanicalStress,
    exerciseRows,
  };
}

export function computeFallbackCoachAnalytics(params: {
  athletes: readonly Athlete[];
  scheduled: readonly Scheduled[];
  pendingReviews: readonly PendingOneRmReview[];
  tiers: readonly MembershipTier[];
  library?: readonly Exercise[];
  filter: AnalyticsGlobalFilter;
  billingSubView: BillingSubView;
  startDate: string;
  endDate: string;
  referenceDate?: Date;
}): CoachAnalyticsV1Payload {
  const referenceDate = params.referenceDate ?? new Date();
  return {
    source: "computed",
    billing: computeFallbackBillingAnalytics({
      athletes: params.athletes,
      tiers: params.tiers,
      filter: params.filter,
      subView: params.billingSubView,
      referenceDate,
    }),
    compliance: computeFallbackComplianceAnalytics({
      athletes: params.athletes,
      scheduled: params.scheduled,
      tiers: params.tiers,
      filter: params.filter,
      referenceDate,
    }),
    performance: computeFallbackPerformanceAnalytics({
      athletes: params.athletes,
      scheduled: params.scheduled,
      pendingReviews: params.pendingReviews,
      tiers: params.tiers,
      ...(params.library ? { library: params.library } : {}),
      filter: params.filter,
      startDate: params.startDate,
      endDate: params.endDate,
    }),
  };
}

function parseBillingSeries(raw: unknown): BillingSeriesPoint[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.map((entry, idx) => {
    const r = (entry ?? {}) as Record<string, unknown>;
    const shadowTotal = toNum(
      r["shadow_total"] ?? r["shadowTotal"] ?? r["mrr"] ?? r["shadow_mrr"] ?? r["total"] ?? 0,
    );
    const priorTotal = toNum(
      r["prior_total"] ?? r["priorTotal"] ?? r["previous_total"] ?? r["prior_mrr"] ?? 0,
    );
    const activeCount = toNum(r["active_count"] ?? r["activeCount"] ?? r["clients"] ?? 0);
    const arpu =
      r["arpu"] !== undefined
        ? toNum(r["arpu"])
        : activeCount > 0
          ? round2(shadowTotal / activeCount)
          : 0;
    return {
      label: String(r["label"] ?? r["period"] ?? r["month"] ?? `P${idx + 1}`),
      shadowTotal: round2(shadowTotal),
      priorTotal: round2(priorTotal),
      activeCount,
      arpu: round2(arpu),
    };
  });
}

function parseTierBreakdown(raw: unknown): MembershipBreakdownRow[] | null {
  if (!Array.isArray(raw)) return null;
  return raw.map((entry, idx) => {
    const r = (entry ?? {}) as Record<string, unknown>;
    const activeCount = toNum(r["active_count"] ?? r["activeCount"] ?? r["count"] ?? 0);
    const listPriceMonthly = toNum(
      r["list_price_monthly"] ??
        r["listPriceMonthly"] ??
        (r["list_price_cents"] !== undefined ? toNum(r["list_price_cents"]) / 100 : 0),
    );
    const shadowMrr =
      r["shadow_mrr"] !== undefined || r["shadowMrr"] !== undefined
        ? toNum(r["shadow_mrr"] ?? r["shadowMrr"])
        : round2(activeCount * listPriceMonthly);
    return {
      tierId: String(r["tier_id"] ?? r["tierId"] ?? r["id"] ?? `tier-${idx}`),
      tierName: String(r["tier_name"] ?? r["tierName"] ?? r["name"] ?? "Tier"),
      activeCount,
      listPriceMonthly: round2(listPriceMonthly),
      shadowMrr: round2(shadowMrr),
    };
  });
}

export function normalizeCoachAnalyticsV1Response(
  raw: unknown,
  fallback: CoachAnalyticsV1Payload,
): CoachAnalyticsV1Payload {
  if (!raw || typeof raw !== "object") return fallback;
  const root = raw as Record<string, unknown>;
  const hasAnySection =
    root["billing"] !== undefined ||
    root["compliance"] !== undefined ||
    root["performance"] !== undefined;
  if (!hasAnySection) return fallback;

  // 1. Billing (`coach_analytics_v1.billing`)
  let billing = fallback.billing;
  if (root["billing"] && typeof root["billing"] === "object") {
    const bRoot = root["billing"] as Record<string, unknown>;
    const subKey = fallback.billing.subView;
    const subViews = (bRoot["sub_views"] ?? bRoot["subViews"] ?? bRoot["views"]) as
      | Record<string, unknown>
      | undefined;
    const b =
      subViews && subViews[subKey] && typeof subViews[subKey] === "object"
        ? (subViews[subKey] as Record<string, unknown>)
        : bRoot;

    const series =
      parseBillingSeries(b["series"] ?? b["points"] ?? b["periods"] ?? bRoot["series"]) ??
      fallback.billing.series;
    const tierBreakdown =
      parseTierBreakdown(
        b["tier_breakdown"] ??
          b["tierBreakdown"] ??
          b["breakdown"] ??
          bRoot["tier_breakdown"] ??
          bRoot["membership_breakdown"],
      ) ?? fallback.billing.tierBreakdown;

    const rosterObj = (b["roster"] ?? bRoot["roster"] ?? {}) as Record<string, unknown>;

    billing = {
      subView: fallback.billing.subView,
      periodLabel: String(b["period_label"] ?? b["periodLabel"] ?? fallback.billing.periodLabel),
      shadowMrr: round2(
        toNum(
          b["shadow_mrr"] ?? b["shadowMrr"] ?? b["mrr"] ?? bRoot["shadow_mrr"],
          fallback.billing.shadowMrr,
        ),
      ),
      periodTotal: round2(
        toNum(
          b["period_total"] ?? b["periodTotal"] ?? b["shadow_total"] ?? b["total"],
          fallback.billing.periodTotal,
        ),
      ),
      priorPeriodTotal: round2(
        toNum(
          b["prior_period_total"] ?? b["priorPeriodTotal"] ?? b["previous_total"],
          fallback.billing.priorPeriodTotal,
        ),
      ),
      arpu: round2(toNum(b["arpu"] ?? bRoot["arpu"], fallback.billing.arpu)),
      deltaPct: round1(
        toNum(
          b["delta_pct"] ?? b["deltaPct"] ?? b["yoy_delta_pct"] ?? b["yoyDeltaPct"],
          fallback.billing.deltaPct,
        ),
      ),
      activeClients: toNum(
        b["active_clients"] ?? b["activeClients"] ?? bRoot["active_clients"],
        fallback.billing.activeClients,
      ),
      isProjectedShadow:
        b["is_projected_shadow"] !== undefined
          ? Boolean(b["is_projected_shadow"])
          : b["projected"] !== undefined
            ? Boolean(b["projected"])
            : true,
      series,
      tierBreakdown,
      roster: {
        totalThisMonth: toNum(
          rosterObj["total_this_month"] ?? rosterObj["totalThisMonth"],
          fallback.billing.roster.totalThisMonth,
        ),
        totalLastMonth: toNum(
          rosterObj["total_last_month"] ?? rosterObj["totalLastMonth"],
          fallback.billing.roster.totalLastMonth,
        ),
        newThisMonth: toNum(
          rosterObj["new_this_month"] ?? rosterObj["newThisMonth"],
          fallback.billing.roster.newThisMonth,
        ),
        returningCarriedOver: toNum(
          rosterObj["returning_carried_over"] ?? rosterObj["returningCarriedOver"],
          fallback.billing.roster.returningCarriedOver,
        ),
        reactivated: toNum(
          rosterObj["reactivated"],
          fallback.billing.roster.reactivated,
        ),
      },
    };
  }

  // 2. Compliance (`coach_analytics_v1.compliance`)
  let compliance = fallback.compliance;
  if (root["compliance"] && typeof root["compliance"] === "object") {
    const cRoot = root["compliance"] as Record<string, unknown>;
    const rawWindows = cRoot["windows"];
    if (Array.isArray(rawWindows)) {
      const byKey = new Map<string, Record<string, unknown>>();
      for (const item of rawWindows) {
        if (item && typeof item === "object") {
          const obj = item as Record<string, unknown>;
          const key = normalizeTierLabel(String(obj["window"] ?? obj["key"] ?? obj["id"] ?? ""));
          if (key) byKey.set(key, obj);
        }
      }
      compliance = {
        windows: fallback.compliance.windows.map((fb) => {
          const match = byKey.get(normalizeTierLabel(fb.window));
          if (!match) return fb;
          const scheduled = toNum(match["scheduled"] ?? match["programmed"], fb.scheduled);
          const completed = toNum(match["completed"] ?? match["strictly_completed"], fb.completed);
          const rateRaw = match["completion_rate"] ?? match["completionRate"] ?? match["rate"];
          const completionRate =
            rateRaw !== undefined && rateRaw !== null
              ? round1(toNum(rateRaw, fb.completionRate))
              : scheduled > 0
                ? round1((completed / scheduled) * 100)
                : 0;
          return {
            ...fb,
            scheduled,
            completed,
            excludedPartial: toNum(
              match["excluded_partial"] ?? match["excludedPartial"],
              fb.excludedPartial,
            ),
            completionRate,
          };
        }),
      };
    }
  }

  // 3. Performance (`coach_analytics_v1.performance`)
  let performance = fallback.performance;
  if (root["performance"] && typeof root["performance"] === "object") {
    const pRoot = root["performance"] as Record<string, unknown>;
    const rawExercises = pRoot["exercises"] ?? pRoot["exercise_breakdown"] ?? pRoot["rows"];
    const exerciseRows: PerformanceExerciseRow[] = Array.isArray(rawExercises)
      ? rawExercises.map((entry, idx) => {
          const r = (entry ?? {}) as Record<string, unknown>;
          const changePctRaw = r["one_rm_change_pct"] ?? r["oneRmChangePct"] ?? r["delta_pct"];
          const deltaAbsRaw = r["one_rm_delta_abs"] ?? r["oneRmDeltaAbs"] ?? r["delta_abs"];
          return {
            exercise: String(r["exercise"] ?? r["name"] ?? `Exercise ${idx + 1}`),
            oneRmChangePct:
              changePctRaw !== undefined && changePctRaw !== null
                ? round1(toNum(changePctRaw))
                : null,
            oneRmDeltaAbs:
              deltaAbsRaw !== undefined && deltaAbsRaw !== null
                ? round1(toNum(deltaAbsRaw))
                : null,
            workload: Math.round(toNum(r["workload"] ?? r["total_workload"] ?? 0)),
            stress: round1(toNum(r["stress"] ?? r["mechanical_stress"] ?? 0)),
            sessions: toNum(r["sessions"] ?? 0),
            unit: r["unit"] === "kg" ? "kg" : "lb",
          };
        })
      : fallback.performance.exerciseRows;

    const avgRaw =
      pRoot["avg_1rm_delta_pct"] ?? pRoot["avgOneRmDeltaPct"] ?? pRoot["avg_one_rm_delta_pct"];
    performance = {
      startDate: String(pRoot["start_date"] ?? fallback.performance.startDate),
      endDate: String(pRoot["end_date"] ?? fallback.performance.endDate),
      avgOneRmDeltaPct:
        avgRaw !== undefined && avgRaw !== null
          ? round1(toNum(avgRaw))
          : fallback.performance.avgOneRmDeltaPct,
      totalWorkload: Math.round(
        toNum(
          pRoot["total_workload"] ?? pRoot["totalWorkload"],
          fallback.performance.totalWorkload,
        ),
      ),
      totalMechanicalStress: round1(
        toNum(
          pRoot["total_mechanical_stress"] ??
            pRoot["totalMechanicalStress"] ??
            pRoot["total_stress"],
          fallback.performance.totalMechanicalStress,
        ),
      ),
      exerciseRows,
    };
  }

  return {
    source: "rpc",
    billing,
    compliance,
    performance,
  };
}
