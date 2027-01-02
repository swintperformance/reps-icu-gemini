import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  Activity,
  ArrowUpRight,
  CheckCircle2,
  DollarSign,
  Filter,
  TrendingUp,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  BILLING_SUB_VIEWS,
  PERFORMANCE_PRESETS,
  computeFallbackCoachAnalytics,
  extractAvailableExercises,
  getDefaultPerformanceRange,
  getPerformancePresetRange,
  type AnalyticsGlobalFilter,
  type AnalyticsScopeMode,
  type AnalyticsTab,
  type BillingSubView,
  type CoachAnalyticsV1Payload,
  type PerformanceRangePreset,
} from "@/lib/coach-analytics";
import {
  TIER_FILTER_OPTIONS,
  formatCurrency,
  formatPercent,
  type MembershipTier,
} from "@/lib/coach-crm";
import { fetchCoachAnalyticsV1 } from "@/lib/supabase-crm";
import type { Athlete, Exercise, PendingOneRmReview, Scheduled } from "@/lib/training";

interface CoachAnalyticsSectionProps {
  athletes: Athlete[];
  scheduled: Scheduled[];
  pendingReviews: PendingOneRmReview[];
  tiers: MembershipTier[];
  exercises?: Exercise[];
  referenceDate: Date;
}

function formatSignedPct(value: number | null): string {
  if (value === null || !Number.isFinite(value)) return "—";
  return `${value > 0 ? "+" : ""}${Math.round(value * 10) / 10}%`;
}

function formatNumber(value: number): string {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: 1 }).format(
    Number.isFinite(value) ? value : 0,
  );
}

const TAB_ITEMS: readonly { id: AnalyticsTab; label: string; icon: typeof DollarSign }[] = [
  { id: "billing", label: "Billing Metrics", icon: DollarSign },
  { id: "compliance", label: "Compliance Metrics", icon: CheckCircle2 },
  { id: "performance", label: "Performance Metrics", icon: Activity },
];

export function CoachAnalyticsSection({
  athletes,
  scheduled,
  pendingReviews,
  tiers,
  exercises,
  referenceDate,
}: CoachAnalyticsSectionProps) {
  const defaultRange = useMemo(
    () => getDefaultPerformanceRange(referenceDate),
    [referenceDate],
  );

  const [activeTab, setActiveTab] = useState<AnalyticsTab>("billing");
  const [scope, setScope] = useState<AnalyticsScopeMode>("all");
  const [tierFilter, setTierFilter] = useState<string>("All");
  const [athleteId, setAthleteId] = useState<string>(() => athletes[0]?.id ?? "");
  const [exerciseFilter, setExerciseFilter] = useState<string>("All");
  const [billingSubView, setBillingSubView] = useState<BillingSubView>("ytd");
  const [perfStartDate, setPerfStartDate] = useState<string>(defaultRange.startDate);
  const [perfEndDate, setPerfEndDate] = useState<string>(defaultRange.endDate);
  const [activePreset, setActivePreset] = useState<PerformanceRangePreset | "custom">("90d");
  const [loading, setLoading] = useState(false);

  // Keep athlete selection valid when roster loads or changes.
  useEffect(() => {
    if (athletes.length > 0 && !athletes.some((a) => a.id === athleteId)) {
      setAthleteId(athletes[0]!.id);
    }
  }, [athletes, athleteId]);

  const filter: AnalyticsGlobalFilter = useMemo(
    () => ({
      scope,
      tierFilter,
      athleteId,
      exercise: exerciseFilter,
    }),
    [scope, tierFilter, athleteId, exerciseFilter],
  );

  const availableExercises = useMemo(
    () =>
      extractAvailableExercises({
        scheduled,
        athletes,
        pendingReviews,
        ...(exercises ? { library: exercises } : {}),
      }),
    [scheduled, athletes, pendingReviews, exercises],
  );

  const fallbackPayload = useMemo(
    () =>
      computeFallbackCoachAnalytics({
        athletes,
        scheduled,
        pendingReviews,
        tiers,
        ...(exercises ? { library: exercises } : {}),
        filter,
        billingSubView,
        startDate: perfStartDate,
        endDate: perfEndDate,
        referenceDate,
      }),
    [
      athletes,
      scheduled,
      pendingReviews,
      tiers,
      exercises,
      filter,
      billingSubView,
      perfStartDate,
      perfEndDate,
      referenceDate,
    ],
  );

  const [analytics, setAnalytics] = useState<CoachAnalyticsV1Payload>(fallbackPayload);

  useEffect(() => {
    let cancelled = false;
    setAnalytics(fallbackPayload);
    const matchedTier =
      scope === "tier" && tierFilter !== "All"
        ? (tiers.find((t) => t.name.toLowerCase() === tierFilter.toLowerCase())?.id ?? null)
        : null;

    setLoading(true);
    void fetchCoachAnalyticsV1({
      filter,
      tierId: matchedTier,
      billingSubView,
      startDate: perfStartDate,
      endDate: perfEndDate,
      fallback: fallbackPayload,
    }).then((res) => {
      if (cancelled) return;
      setAnalytics(res.analytics);
      setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [fallbackPayload, filter, scope, tierFilter, tiers, billingSubView, perfStartDate, perfEndDate]);

  const scopeSummaryLabel = useMemo(() => {
    if (scope === "tier") {
      return tierFilter === "All" ? "All tiers" : tierFilter;
    }
    if (scope === "athlete") {
      return athletes.find((a) => a.id === athleteId)?.name ?? "Selected athlete";
    }
    return "All Clients";
  }, [scope, tierFilter, athleteId, athletes]);

  const handleApplyPreset = (preset: PerformanceRangePreset) => {
    const range = getPerformancePresetRange(preset, referenceDate);
    setPerfStartDate(range.startDate);
    setPerfEndDate(range.endDate);
    setActivePreset(preset);
  };

  const tierSelectOptions = useMemo(
    () => TIER_FILTER_OPTIONS.filter((opt) => opt !== "All"),
    [],
  );

  const { billing, compliance, performance } = analytics;
  const totalExcludedPartial = useMemo(
    () => compliance.windows.find((w) => w.window === "ytd")?.excludedPartial ?? 0,
    [compliance.windows],
  );

  return (
    <section
      className="crm-section analytics-shell"
      aria-label="Coach analytics"
      data-testid="coach-metrics-section"
    >
      <div className="crm-section-head">
        <div>
          <h2 className="inline-flex items-center gap-2">
            <TrendingUp size={16} className="text-primary" />
            Analytics
          </h2>
          <p>
            Scope: <strong>{scopeSummaryLabel}</strong>
            {exerciseFilter !== "All" && activeTab === "performance"
              ? ` · Exercise: ${exerciseFilter}`
              : ""}
            {loading ? " · Updating…" : ""}
          </p>
        </div>
        <span className="text-[10px] font-semibold text-muted-foreground uppercase tracking-wide">
          {analytics.source === "rpc" ? "coach_analytics_v1" : "Live workspace view"}
        </span>
      </div>

      {/* Shared Global Filter Bar */}
      <div
        className="analytics-global-bar"
        data-testid="analytics-global-filters"
        aria-label="Global analytics filters"
      >
        <div className="analytics-filter-label">
          <Filter size={13} className="text-primary" />
          <span>Global Filters</span>
        </div>

        <label className="analytics-filter-field">
          <span>Scope</span>
          <select
            className="input h-8 text-xs"
            aria-label="Analytics scope"
            data-testid="analytics-scope-select"
            value={scope}
            onChange={(e) => {
              const next = e.target.value as AnalyticsScopeMode;
              setScope(next);
              if (next === "tier" && tierFilter === "All") {
                setTierFilter("Paid Tier A");
              }
            }}
          >
            <option value="all">All Clients</option>
            <option value="tier">Membership Tier</option>
            <option value="athlete">Specific Athlete</option>
          </select>
        </label>

        {scope === "tier" && (
          <label className="analytics-filter-field">
            <span>Tier</span>
            <select
              className="input h-8 text-xs"
              aria-label="Analytics membership tier"
              data-testid="analytics-tier-select"
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value)}
            >
              {tierSelectOptions.map((opt) => (
                <option key={opt} value={opt}>
                  {opt}
                </option>
              ))}
            </select>
          </label>
        )}

        {scope === "athlete" && (
          <label className="analytics-filter-field">
            <span>Athlete</span>
            <select
              className="input h-8 text-xs"
              aria-label="Analytics athlete"
              data-testid="analytics-athlete-select"
              value={athleteId}
              onChange={(e) => setAthleteId(e.target.value)}
            >
              {athletes.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                </option>
              ))}
            </select>
          </label>
        )}

        <label
          className={`analytics-filter-field ${activeTab !== "performance" ? "is-muted" : ""}`}
        >
          <span>
            Exercise{activeTab !== "performance" ? " (Performance)" : ""}
          </span>
          <select
            className="input h-8 text-xs"
            aria-label="Analytics exercise filter"
            data-testid="analytics-exercise-select"
            value={exerciseFilter}
            disabled={activeTab !== "performance"}
            onChange={(e) => setExerciseFilter(e.target.value)}
          >
            <option value="All">All exercises</option>
            {availableExercises.map((ex) => (
              <option key={ex} value={ex}>
                {ex}
              </option>
            ))}
          </select>
        </label>
      </div>

      {/* 3-Tab Navigation */}
      <div className="analytics-tablist" role="tablist" aria-label="Coach analytics tabs">
        {TAB_ITEMS.map(({ id, label, icon: Icon }) => {
          const isActive = activeTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              id={`analytics-tab-${id}`}
              aria-selected={isActive}
              aria-controls={`analytics-panel-${id}`}
              data-testid={`analytics-tab-${id}`}
              className={`analytics-tab ${isActive ? "is-active" : ""}`}
              onClick={() => setActiveTab(id)}
            >
              <Icon size={14} />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: BILLING METRICS */}
      {activeTab === "billing" && (
        <div
          role="tabpanel"
          id="analytics-panel-billing"
          aria-labelledby="analytics-tab-billing"
          className="analytics-panel"
          data-testid="shadow-revenue-card"
        >
          <div className="analytics-panel-toolbar">
            <div className="flex items-center gap-2 flex-wrap">
              <span className="crm-shadow-badge" data-testid="billing-shadow-badge">
                Projected / Unbilled (Shadow Tiers)
              </span>
              <span className="text-[11px] text-muted-foreground">{billing.periodLabel}</span>
            </div>
            <div className="analytics-subview-group" role="group" aria-label="Billing period view">
              {BILLING_SUB_VIEWS.map((view) => (
                <button
                  key={view.id}
                  type="button"
                  aria-pressed={billingSubView === view.id}
                  data-testid={`billing-subview-${view.id}`}
                  className={`analytics-subview-btn ${billingSubView === view.id ? "is-active" : ""}`}
                  onClick={() => setBillingSubView(view.id)}
                >
                  {view.label}
                </button>
              ))}
            </div>
          </div>

          <div className="analytics-kpi-grid is-3">
            <article className="analytics-kpi-card">
              <span>Current Shadow MRR</span>
              <strong className="tabular-nums">{formatCurrency(billing.shadowMrr)}</strong>
              <small className="tabular-nums">
                Period total: {formatCurrency(billing.periodTotal)} · {billing.activeClients}{" "}
                active
              </small>
            </article>
            <article className="analytics-kpi-card">
              <span>ARPU</span>
              <strong className="tabular-nums">{formatCurrency(billing.arpu)}</strong>
              <small>Average per active athlete / mo</small>
            </article>
            <article className="analytics-kpi-card is-accent">
              <span>YoY / Period Delta</span>
              <strong
                className={`tabular-nums ${
                  billing.deltaPct > 0
                    ? "text-primary"
                    : billing.deltaPct < 0
                      ? "text-destructive"
                      : ""
                }`}
              >
                {formatSignedPct(billing.deltaPct)}
              </strong>
              <small className="tabular-nums">
                vs {formatCurrency(billing.priorPeriodTotal)} prior period
              </small>
            </article>
          </div>

          <div className="analytics-split-grid">
            <div className="crm-panel analytics-chart-card">
              <div className="crm-panel-head">
                <h3>Shadow Revenue Trend ({billingSubView.toUpperCase()})</h3>
                <span className="text-[11px] text-muted-foreground">Current vs Prior</span>
              </div>
              <div className="analytics-chart-wrap" style={{ width: "100%", height: 240 }}>
                <ResponsiveContainer width="100%" height={240}>
                  <BarChart
                    data={billing.series}
                    margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      axisLine={{ stroke: "var(--border)" }}
                      tickLine={false}
                    />
                    <YAxis
                      tickFormatter={(v) => `$${v}`}
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      axisLine={false}
                      tickLine={false}
                      width={52}
                    />
                    <Tooltip
                      formatter={(val: number, name: string) => [
                        formatCurrency(val),
                        name === "shadowTotal" ? "Current (Shadow)" : "Prior Period",
                      ]}
                      contentStyle={{
                        background: "var(--card)",
                        border: "1px solid var(--border)",
                        borderRadius: 6,
                        fontSize: 11,
                      }}
                    />
                    <Bar
                      dataKey="priorTotal"
                      name="priorTotal"
                      fill="color-mix(in oklch, var(--muted-foreground) 32%, transparent)"
                      radius={[4, 4, 0, 0]}
                    />
                    <Bar
                      dataKey="shadowTotal"
                      name="shadowTotal"
                      fill="var(--primary)"
                      radius={[4, 4, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="crm-panel">
              <div className="crm-panel-head">
                <h3>Tier Breakdown</h3>
                <span className="text-[11px] text-muted-foreground tabular-nums">
                  {billing.roster.totalThisMonth} active · {billing.roster.newThisMonth} new ·{" "}
                  {billing.roster.returningCarriedOver} returning
                </span>
              </div>
              <div className="table-wrap">
                <table className="athlete-table crm-breakdown-table">
                  <thead>
                    <tr>
                      <th>Tier</th>
                      <th>List Price</th>
                      <th>Active</th>
                      <th className="text-right">Shadow MRR</th>
                    </tr>
                  </thead>
                  <tbody>
                    {billing.tierBreakdown.map((row) => (
                      <tr key={row.tierId}>
                        <td className="font-semibold">{row.tierName}</td>
                        <td className="tabular-nums">
                          {formatCurrency(row.listPriceMonthly)}/mo
                        </td>
                        <td className="tabular-nums">{row.activeCount}</td>
                        <td className="text-right font-semibold tabular-nums">
                          {formatCurrency(row.shadowMrr)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div
                className="analytics-roster-strip"
                data-testid="roster-movement-card"
                aria-label="Roster movement summary"
              >
                <span>
                  Last mo: <strong className="tabular-nums">{billing.roster.totalLastMonth}</strong>
                </span>
                <span>
                  Carried over:{" "}
                  <strong className="tabular-nums">{billing.roster.returningCarriedOver}</strong>
                </span>
                <span>
                  Reactivated:{" "}
                  <strong className="tabular-nums">{billing.roster.reactivated}</strong>
                </span>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: COMPLIANCE METRICS */}
      {activeTab === "compliance" && (
        <div
          role="tabpanel"
          id="analytics-panel-compliance"
          aria-labelledby="analytics-tab-compliance"
          className="analytics-panel"
          data-testid="compliance-metrics-panel"
        >
          <div className="analytics-panel-toolbar">
            <p className="text-[11px] text-muted-foreground">
              Strict full completions only — partial, in-progress, and skipped workouts are
              excluded
              {totalExcludedPartial > 0 ? ` (${totalExcludedPartial} partial/incomplete YTD)` : ""}.
            </p>
          </div>

          <div className="analytics-compliance-cards">
            {compliance.windows.map((row) => (
              <article
                key={row.window}
                className="analytics-compliance-card"
                data-testid={`compliance-card-${row.window}`}
              >
                <span className="analytics-compliance-label">{row.label}</span>
                <strong className="analytics-compliance-rate tabular-nums">
                  {formatPercent(row.completionRate)}
                </strong>
                <small className="tabular-nums">
                  {row.completed} / {row.scheduled} full
                </small>
              </article>
            ))}
          </div>

          <div className="analytics-split-grid">
            <div className="crm-panel analytics-chart-card">
              <div className="crm-panel-head">
                <h3>Completion Rate Trend</h3>
                <span className="text-[11px] text-muted-foreground">YTD through 24m</span>
              </div>
              <div className="analytics-chart-wrap" style={{ width: "100%", height: 240 }}>
                <ResponsiveContainer width="100%" height={240}>
                  <LineChart
                    data={compliance.windows}
                    margin={{ top: 8, right: 12, left: 0, bottom: 0 }}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border)" vertical={false} />
                    <XAxis
                      dataKey="label"
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      axisLine={{ stroke: "var(--border)" }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tickFormatter={(v) => `${v}%`}
                      tick={{ fontSize: 11, fill: "var(--muted-foreground)" }}
                      axisLine={false}
                      tickLine={false}
                      width={42}
                    />
                    <Tooltip
                      formatter={(val: number) => [formatPercent(val), "Completion Rate"]}
                      contentStyle={{
                        background: "var(--card)",
                        border: "1px solid var(--border)",
                        borderRadius: 6,
                        fontSize: 11,
                      }}
                    />
                    <Line
                      type="monotone"
                      dataKey="completionRate"
                      stroke="var(--primary)"
                      strokeWidth={2.5}
                      dot={{ r: 4, fill: "var(--primary)" }}
                      activeDot={{ r: 6 }}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="crm-panel">
              <div className="crm-panel-head">
                <h3>Compliance Breakdown</h3>
                <span className="text-[11px] text-muted-foreground">Strict full sessions</span>
              </div>
              <div className="table-wrap">
                <table
                  className="athlete-table crm-breakdown-table"
                  data-testid="compliance-breakdown-table"
                >
                  <thead>
                    <tr>
                      <th>Window</th>
                      <th className="text-right">Scheduled</th>
                      <th className="text-right">Completed</th>
                      <th className="text-right">Completion Rate %</th>
                    </tr>
                  </thead>
                  <tbody>
                    {compliance.windows.map((row) => (
                      <tr key={row.window}>
                        <td className="font-semibold">{row.label}</td>
                        <td className="text-right tabular-nums">{row.scheduled}</td>
                        <td className="text-right tabular-nums">{row.completed}</td>
                        <td className="text-right font-semibold tabular-nums">
                          {formatPercent(row.completionRate)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: PERFORMANCE METRICS */}
      {activeTab === "performance" && (
        <div
          role="tabpanel"
          id="analytics-panel-performance"
          aria-labelledby="analytics-tab-performance"
          className="analytics-panel"
          data-testid="performance-metrics-panel"
        >
          <div className="analytics-panel-toolbar">
            <div className="analytics-date-controls">
              <div
                className="analytics-subview-group"
                role="group"
                aria-label="Performance date presets"
              >
                {PERFORMANCE_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    aria-pressed={activePreset === p.id}
                    data-testid={`perf-preset-${p.id}`}
                    className={`analytics-subview-btn ${activePreset === p.id ? "is-active" : ""}`}
                    onClick={() => handleApplyPreset(p.id)}
                  >
                    {p.label}
                  </button>
                ))}
              </div>
              <div className="analytics-date-inputs">
                <label className="analytics-inline-date">
                  <span>From</span>
                  <input
                    type="date"
                    className="input h-8 text-xs tabular-nums"
                    aria-label="Performance start date"
                    value={perfStartDate}
                    onChange={(e) => {
                      setPerfStartDate(e.target.value);
                      setActivePreset("custom");
                    }}
                  />
                </label>
                <label className="analytics-inline-date">
                  <span>To</span>
                  <input
                    type="date"
                    className="input h-8 text-xs tabular-nums"
                    aria-label="Performance end date"
                    value={perfEndDate}
                    onChange={(e) => {
                      setPerfEndDate(e.target.value);
                      setActivePreset("custom");
                    }}
                  />
                </label>
              </div>
            </div>

            <Link
              to="/reports"
              className="analytics-report-link"
              data-testid="stress-tolerance-report-link"
            >
              <span>Stress &amp; Tolerance Report</span>
              <ArrowUpRight size={13} />
            </Link>
          </div>

          <div className="analytics-kpi-grid is-3">
            <article className="analytics-kpi-card">
              <span>Avg 1RM Delta</span>
              <strong
                className={`tabular-nums ${
                  performance.avgOneRmDeltaPct !== null && performance.avgOneRmDeltaPct > 0
                    ? "text-primary"
                    : ""
                }`}
              >
                {formatSignedPct(performance.avgOneRmDeltaPct)}
              </strong>
              <small>Across logged 1RM updates in range</small>
            </article>
            <article className="analytics-kpi-card">
              <span>Total Workload</span>
              <strong className="tabular-nums">
                {formatNumber(performance.totalWorkload)}
              </strong>
              <small>Volume load (weight × reps)</small>
            </article>
            <article className="analytics-kpi-card is-accent">
              <span>Total Mechanical Stress</span>
              <strong className="tabular-nums">
                {formatNumber(performance.totalMechanicalStress)}
              </strong>
              <small>Calibrated mechanical stress (S_mech)</small>
            </article>
          </div>

          <div className="crm-panel">
            <div className="crm-panel-head">
              <h3>Exercise Breakdown</h3>
              <span className="text-[11px] text-muted-foreground tabular-nums">
                {perfStartDate} → {perfEndDate} · {performance.exerciseRows.length} exercises
              </span>
            </div>
            <div className="table-wrap">
              <table
                className="athlete-table crm-breakdown-table"
                data-testid="performance-exercise-table"
              >
                <thead>
                  <tr>
                    <th>Exercise</th>
                    <th className="text-right">1RM Change</th>
                    <th className="text-right">Workload</th>
                    <th className="text-right">Stress</th>
                  </tr>
                </thead>
                <tbody>
                  {performance.exerciseRows.map((row) => (
                    <tr key={row.exercise}>
                      <td className="font-semibold">{row.exercise}</td>
                      <td className="text-right tabular-nums">
                        {row.oneRmChangePct !== null ? (
                          <span className={row.oneRmChangePct > 0 ? "text-primary font-semibold" : ""}>
                            {formatSignedPct(row.oneRmChangePct)}
                            {row.oneRmDeltaAbs !== null
                              ? ` (${row.oneRmDeltaAbs > 0 ? "+" : ""}${row.oneRmDeltaAbs} ${row.unit})`
                              : ""}
                          </span>
                        ) : (
                          "—"
                        )}
                      </td>
                      <td className="text-right tabular-nums">{formatNumber(row.workload)}</td>
                      <td className="text-right font-semibold tabular-nums">
                        {formatNumber(row.stress)}
                      </td>
                    </tr>
                  ))}
                  {performance.exerciseRows.length === 0 && (
                    <tr>
                      <td colSpan={4} className="text-center text-xs text-muted-foreground py-6">
                        No completed exercise sets or 1RM updates found in this date range.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
