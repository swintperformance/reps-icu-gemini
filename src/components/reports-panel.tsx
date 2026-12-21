import { useMemo, useState } from "react";
import { format, parseISO } from "date-fns";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  CheckCheck,
  Clock3,
  Dumbbell,
  ShieldAlert,
  TrendingUp,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { PendingOneRmReviewsPanel } from "@/components/pending-reviews-panel";
import { useTraining } from "@/components/training-context";
import { WorkloadPanel } from "@/components/workload-panel";
import {
  buildAthleteReport,
  buildCoachComparisonRows,
  type PeriodTotals,
  type ReportWeekBucket,
  type ReportWindowOption,
} from "@/lib/reports-analytics";
import { CALIBRATED_V2_CONSTANTS } from "@/lib/strengthWorkload";
import type { Athlete, PendingOneRmReview } from "@/lib/training";

const WINDOW_OPTIONS: { value: ReportWindowOption; label: string }[] = [
  { value: 14, label: "14D" },
  { value: 28, label: "28D" },
  { value: 42, label: "42D" },
  { value: 84, label: "84D" },
  { value: "all", label: "All" },
];

const CHART_TOOLTIP_STYLE = {
  background: "var(--pmc-surface)",
  color: "var(--pmc-text)",
  border: "1px solid var(--pmc-grid)",
  borderRadius: 6,
  fontSize: 11,
};

function formatShortDate(iso: string): string {
  try {
    return format(parseISO(iso), "MMM d");
  } catch {
    return iso;
  }
}

function formatRangeLabel(startDate: string, endDate: string): string {
  return `${formatShortDate(startDate)} – ${formatShortDate(endDate)}, ${endDate.slice(0, 4)}`;
}

function formatVolume(value: number, unit: "lb" | "kg"): string {
  if (!Number.isFinite(value) || value <= 0) return `0 ${unit}`;
  return `${Math.round(value).toLocaleString()} ${unit}`;
}

function testModeBadge(mode: "none" | "rep_out" | "rep_max"): string {
  if (mode === "rep_out") return "Reps";
  if (mode === "rep_max") return "Load";
  return "NT";
}

function WindowSelector({
  value,
  onChange,
  range,
}: {
  value: ReportWindowOption;
  onChange: (next: ReportWindowOption) => void;
  range: { startDate: string; endDate: string };
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <div className="pmc-ranges flex items-center gap-1" role="group" aria-label="Report date range">
        {WINDOW_OPTIONS.map((opt) => (
          <Button
            key={String(opt.value)}
            type="button"
            size="sm"
            variant={value === opt.value ? "default" : "outline"}
            aria-pressed={value === opt.value}
            onClick={() => onChange(opt.value)}
          >
            {opt.label}
          </Button>
        ))}
      </div>
      <span
        className="text-xs text-muted-foreground tabular-nums px-2 py-1 rounded border border-border bg-card"
        data-testid="report-date-range"
      >
        {formatRangeLabel(range.startDate, range.endDate)}
      </span>
    </div>
  );
}

function ReportKpiCard({
  label,
  value,
  detail,
  icon,
  testId,
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ReactNode;
  testId?: string;
}) {
  return (
    <div className="stat" data-testid={testId}>
      <div className="stat-top">
        <span>{label}</span>
        <div className="stat-icon">{icon}</div>
      </div>
      <div className="stat-value tabular-nums">{value}</div>
      <p className="stat-note tabular-nums">{detail}</p>
    </div>
  );
}

function PillarBalanceCard({
  totals,
  showMechanical = true,
}: {
  totals: PeriodTotals;
  showMechanical?: boolean;
}) {
  const rows = [
    ...(showMechanical
      ? [
          {
            key: "mech",
            label: "Mechanical",
            planned: totals.plannedStress.mech,
            completed: totals.completedStress.mech,
            norm: CALIBRATED_V2_CONSTANTS.normalizers.mech,
            planPct: totals.pillarPlanned.mechPct,
            compPct: totals.pillarCompleted.mechPct,
          },
        ]
      : []),
    {
      key: "neuro",
      label: "Neuromuscular",
      planned: totals.plannedStress.neuro,
      completed: totals.completedStress.neuro,
      norm: CALIBRATED_V2_CONSTANTS.normalizers.neuro,
      planPct: totals.pillarPlanned.neuroPct,
      compPct: totals.pillarCompleted.neuroPct,
    },
    {
      key: "met",
      label: "Metabolic",
      planned: totals.plannedStress.met,
      completed: totals.completedStress.met,
      norm: CALIBRATED_V2_CONSTANTS.normalizers.met,
      planPct: totals.pillarPlanned.metPct,
      compPct: totals.pillarCompleted.metPct,
    },
  ];

  const chartData = rows.map((r) => ({
    pillar: r.label,
    Planned: Number(((r.planned / r.norm) * 100).toFixed(1)),
    Completed: Number(((r.completed / r.norm) * 100).toFixed(1)),
  }));

  return (
    <section
      className="pmc-panel rounded-lg mt-0"
      aria-label="Three-pillar workload balance"
      data-testid="reports-pillar-balance"
    >
      <header className="pmc-track-heading mb-4">
        <div>
          <h3 className="text-base font-bold">Projected vs. Completed Pillar Balance</h3>
          <p>
            Calibrated v2 normalized stress ×100 (Mech /{CALIBRATED_V2_CONSTANTS.normalizers.mech},
            Neuro /{CALIBRATED_V2_CONSTANTS.normalizers.neuro}, Met /
            {CALIBRATED_V2_CONSTANTS.normalizers.met})
          </p>
        </div>
      </header>

      <div className="grid gap-5 md:grid-cols-[1.2fr_1fr] items-center">
        <div className="h-56 w-full" role="img" aria-label="Normalized planned vs completed bar chart">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={chartData} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
              <CartesianGrid stroke="var(--pmc-grid)" strokeDasharray="2 4" vertical={false} />
              <XAxis
                dataKey="pillar"
                tick={{ fill: "var(--pmc-muted)", fontSize: 11 }}
                axisLine={false}
                tickLine={false}
              />
              <YAxis
                tick={{ fill: "var(--pmc-muted)", fontSize: 10 }}
                axisLine={false}
                tickLine={false}
              />
              <Tooltip
                contentStyle={CHART_TOOLTIP_STYLE}
                formatter={(v: number, name: string) => [`${v.toFixed(1)}`, name]}
              />
              <Legend wrapperStyle={{ fontSize: 11, color: "var(--pmc-muted)" }} />
              <Bar
                dataKey="Planned"
                fill="var(--pmc-fitness)"
                fillOpacity={0.45}
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
              <Bar
                dataKey="Completed"
                fill="var(--pmc-low)"
                radius={[4, 4, 0, 0]}
                isAnimationActive={false}
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className="grid gap-3">
          {rows.map((r) => (
            <div
              key={r.key}
              className="rounded-md border p-3"
              style={{ borderColor: "var(--pmc-grid)", background: "var(--pmc-surface)" }}
            >
              <div className="flex items-center justify-between text-xs font-semibold">
                <span>{r.label}</span>
                <span className="tabular-nums" style={{ color: "var(--pmc-muted)" }}>
                  Share: {r.compPct.toFixed(0)}% actual / {r.planPct.toFixed(0)}% plan
                </span>
              </div>
              <div className="mt-1.5 flex items-baseline justify-between text-xs tabular-nums">
                <span>
                  Completed: <strong>{r.completed.toFixed(1)}</strong>
                </span>
                <span style={{ color: "var(--pmc-muted)" }}>
                  Planned: {r.planned.toFixed(1)}
                </span>
              </div>
            </div>
          ))}
          {!showMechanical && (
            <p className="text-[11px]" style={{ color: "var(--pmc-muted)" }}>
              Mechanical stress track unlocks automatically after &gt;1.5 training days/week over 42
              days or when enabled by your coach.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}

function AlignedWeekProgressionSection({
  weeks,
  unit,
  showMechanical = true,
}: {
  weeks: ReportWeekBucket[];
  unit: "lb" | "kg";
  showMechanical?: boolean;
}) {
  const [tab, setTab] = useState<"week" | "progression">("week");
  const [selectedWeekIndex, setSelectedWeekIndex] = useState(() =>
    Math.max(0, weeks.length - 1),
  );
  const activeWeek = weeks[Math.min(selectedWeekIndex, Math.max(0, weeks.length - 1))];

  const rangeStart = weeks[0]?.startDate ?? "";
  const rangeEnd = weeks.at(-1)?.endDate ?? "";

  const grandPlannedMech = weeks.reduce((s, w) => s + w.totals.plannedStress.mech, 0);
  const grandCompletedMech = weeks.reduce((s, w) => s + w.totals.completedStress.mech, 0);
  const grandPlannedNeuro = weeks.reduce((s, w) => s + w.totals.plannedStress.neuro, 0);
  const grandCompletedNeuro = weeks.reduce((s, w) => s + w.totals.completedStress.neuro, 0);
  const grandPlannedMet = weeks.reduce((s, w) => s + w.totals.plannedStress.met, 0);
  const grandCompletedMet = weeks.reduce((s, w) => s + w.totals.completedStress.met, 0);
  const grandPlannedVol = weeks.reduce((s, w) => s + w.totals.plannedVolume, 0);
  const grandCompletedVol = weeks.reduce((s, w) => s + w.totals.completedVolume, 0);

  return (
    <section
      className="rounded-lg border border-border bg-card p-5"
      aria-label="Weekly and Load Progression breakdown"
      data-testid="reports-aligned-breakdown"
    >
      <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
        <div>
          <h3 className="text-base font-bold">Projected vs. Completed Breakdown</h3>
          <p className="text-xs text-muted-foreground tabular-nums mt-0.5">
            {rangeStart && rangeEnd ? formatRangeLabel(rangeStart, rangeEnd) : "No dates"} ·{" "}
            {showMechanical
              ? `Mech ${grandCompletedMech.toFixed(1)}/${grandPlannedMech.toFixed(1)} · `
              : ""}
            Neuro {grandCompletedNeuro.toFixed(1)}/{grandPlannedNeuro.toFixed(1)} · Met{" "}
            {grandCompletedMet.toFixed(1)}/{grandPlannedMet.toFixed(1)} · Vol{" "}
            {formatVolume(grandCompletedVol, unit)} / {formatVolume(grandPlannedVol, unit)}
          </p>
        </div>
        <div
          className="coach-shell-segmented"
          role="tablist"
          aria-label="Report breakdown view mode"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === "week"}
            className={`coach-shell-tab ${tab === "week" ? "active" : ""}`}
            onClick={() => setTab("week")}
          >
            WEEK VIEW
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === "progression"}
            className={`coach-shell-tab ${tab === "progression" ? "active" : ""}`}
            onClick={() => setTab("progression")}
          >
            LOAD PROGRESSION VIEW
          </button>
        </div>
      </div>

      {weeks.length === 0 ? (
        <div className="empty-state">
          <BarChart3 />
          <h3>No scheduled sessions in this window</h3>
          Assign workouts or widen the date range to inspect weekly totals.
        </div>
      ) : tab === "week" && activeWeek ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Select report week">
            {weeks.map((wk, idx) => (
              <Button
                key={wk.weekIndex}
                type="button"
                size="sm"
                variant={activeWeek.weekIndex === wk.weekIndex ? "default" : "outline"}
                aria-pressed={activeWeek.weekIndex === wk.weekIndex}
                onClick={() => setSelectedWeekIndex(idx)}
              >
                Wk {wk.weekNumber}
              </Button>
            ))}
            <span className="ml-auto text-xs text-muted-foreground tabular-nums">
              {formatRangeLabel(activeWeek.startDate, activeWeek.endDate)} ·{" "}
              {activeWeek.totals.completedSessions}/{activeWeek.totals.scheduledSessions} done ·{" "}
              {activeWeek.totals.stressAdherencePct.toFixed(0)}% stress adherence
            </span>
          </div>

          <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-7">
            {activeWeek.days.map((day) => {
              const hasSessions = day.sessions.length > 0;
              return (
                <div
                  key={day.date}
                  className={`rounded-md border p-3 flex flex-col gap-1.5 ${
                    hasSessions ? "border-border bg-background" : "border-border/50 bg-muted/20"
                  }`}
                >
                  <div className="flex items-center justify-between text-xs font-semibold">
                    <span>{day.label}</span>
                    <span className="text-[10px] text-muted-foreground tabular-nums">
                      {formatShortDate(day.date)}
                    </span>
                  </div>
                  {!hasSessions ? (
                    <p className="text-[11px] text-muted-foreground">Rest / unscheduled</p>
                  ) : (
                    <>
                      <div className="space-y-1">
                        {day.sessions.map((s) => (
                          <div key={s.id} className="text-[11px]">
                            <div className="font-medium truncate">{s.title}</div>
                            <span
                              className={`text-[10px] uppercase tracking-wide ${
                                s.status === "completed"
                                  ? "text-success"
                                  : s.status === "partial"
                                    ? "text-warning"
                                    : "text-muted-foreground"
                              }`}
                            >
                              {s.status}
                            </span>
                          </div>
                        ))}
                      </div>
                      <div className="mt-auto pt-2 border-t border-border/60 text-[10px] space-y-0.5 tabular-nums text-muted-foreground">
                        {showMechanical && (
                          <div>
                            Mech: {day.totals.completedStress.mech.toFixed(1)}/
                            {day.totals.plannedStress.mech.toFixed(1)}
                          </div>
                        )}
                        <div>
                          Neuro: {day.totals.completedStress.neuro.toFixed(1)}/
                          {day.totals.plannedStress.neuro.toFixed(1)}
                        </div>
                        <div>
                          Met: {day.totals.completedStress.met.toFixed(1)}/
                          {day.totals.plannedStress.met.toFixed(1)}
                        </div>
                        <div>
                          Vol: {formatVolume(day.totals.completedVolume, unit)}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="athlete-table" data-testid="reports-progression-table">
            <thead>
              <tr>
                <th>Week</th>
                <th>Dates</th>
                <th>Sessions</th>
                {showMechanical && <th>Mech (C / P)</th>}
                <th>Neuro (C / P)</th>
                <th>Met (C / P)</th>
                <th>Volume (C / P)</th>
                <th>Adherence</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {weeks.map((wk) => (
                <tr key={wk.weekIndex}>
                  <td className="font-semibold">Week {wk.weekNumber}</td>
                  <td className="text-xs text-muted-foreground">
                    {formatShortDate(wk.startDate)} – {formatShortDate(wk.endDate)}
                  </td>
                  <td>
                    {wk.totals.completedSessions}/{wk.totals.scheduledSessions}
                    {wk.totals.partialSessions > 0 && (
                      <small className="block text-[10px] text-muted-foreground">
                        {wk.totals.partialSessions} partial
                      </small>
                    )}
                  </td>
                  {showMechanical && (
                    <td>
                      {wk.totals.completedStress.mech.toFixed(1)} /{" "}
                      {wk.totals.plannedStress.mech.toFixed(1)}
                    </td>
                  )}
                  <td>
                    {wk.totals.completedStress.neuro.toFixed(1)} /{" "}
                    {wk.totals.plannedStress.neuro.toFixed(1)}
                  </td>
                  <td>
                    {wk.totals.completedStress.met.toFixed(1)} /{" "}
                    {wk.totals.plannedStress.met.toFixed(1)}
                  </td>
                  <td>
                    {formatVolume(wk.totals.completedVolume, unit)} /{" "}
                    {formatVolume(wk.totals.plannedVolume, unit)}
                  </td>
                  <td>
                    <span className="font-semibold">
                      {wk.totals.stressAdherencePct.toFixed(0)}%
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function DailyStressComparisonChart({
  data,
}: {
  data: {
    date: string;
    plannedComposite: number;
    completedComposite: number;
  }[];
}) {
  return (
    <section
      className="pmc-panel rounded-lg mt-0"
      aria-label="Daily projected vs completed stress"
      data-testid="reports-daily-chart"
    >
      <header className="pmc-track-heading mb-4">
        <div>
          <h3 className="text-base font-bold">Daily Composite Stress Index</h3>
          <p>Projected (Planned) vs. Completed · 40% Mech · 35% Neuro · 25% Met</p>
        </div>
      </header>
      <div className="h-56 w-full" role="img" aria-label="Daily planned vs completed composite stress chart">
        <ResponsiveContainer width="100%" height="100%">
          <BarChart data={data} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
            <CartesianGrid stroke="var(--pmc-grid)" strokeDasharray="2 4" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={formatShortDate}
              minTickGap={24}
              tick={{ fill: "var(--pmc-muted)", fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              tick={{ fill: "var(--pmc-muted)", fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={CHART_TOOLTIP_STYLE}
              labelFormatter={(v) => formatShortDate(String(v))}
              formatter={(v: number, name: string) => [v.toFixed(1), name]}
            />
            <Legend wrapperStyle={{ fontSize: 11, color: "var(--pmc-muted)" }} />
            <Bar
              dataKey="plannedComposite"
              name="Planned"
              fill="var(--pmc-fitness)"
              fillOpacity={0.45}
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
            <Bar
              dataKey="completedComposite"
              name="Completed"
              fill="var(--pmc-low)"
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}

function AthletePendingReviewsList({ reviews }: { reviews: PendingOneRmReview[] }) {
  return (
    <section
      className="rounded-lg border border-border bg-card p-5"
      aria-label="Pending 1RM review submissions"
      data-testid="athlete-pending-reviews"
    >
      <div className="flex items-center justify-between gap-2 mb-3">
        <h3 className="text-base font-bold flex items-center gap-2">
          <ShieldAlert size={16} className="text-primary" />
          Pending 1RM Reviews
        </h3>
        <span className="text-xs text-muted-foreground tabular-nums">{reviews.length} pending</span>
      </div>
      {reviews.length === 0 ? (
        <p className="text-xs text-muted-foreground">
          No pending 1RM review requests. Sets logged in <strong>Reps</strong> or{" "}
          <strong>Load</strong> test mode appear here until your coach approves them.
        </p>
      ) : (
        <div className="space-y-2">
          {reviews.map((rev) => (
            <div
              key={rev.id}
              className="rounded-md border border-border bg-background p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
            >
              <div>
                <strong>{rev.exercise}</strong>{" "}
                <span className="text-muted-foreground">
                  ({rev.testMode === "rep_out" ? "Reps · AMRAP" : "Load · Rep-Max"})
                </span>
                {rev.warnings.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-1">
                    {rev.warnings.map((w) => (
                      <span
                        key={`${rev.id}-${w.code}`}
                        className="inline-flex items-center gap-1 text-[10px] text-warning"
                      >
                        <AlertTriangle size={10} />
                        {w.message}
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div className="tabular-nums text-right">
                <div className="font-semibold">
                  Proposed {rev.proposedOneRM} {rev.unit}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Current:{" "}
                  {rev.previousOneRM !== null ? `${rev.previousOneRM} ${rev.unit}` : "Unset"}
                  {rev.deltaPercent !== null
                    ? ` (${rev.deltaPercent >= 0 ? "+" : ""}${rev.deltaPercent}%)`
                    : ""}
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function CoachReportsView({
  today,
  onNotice,
}: {
  today: string;
  onNotice: (message: string) => void;
}) {
  const t = useTraining();
  const [windowOption, setWindowOption] = useState<ReportWindowOption>(28);
  const [selectedAthleteId, setSelectedAthleteId] = useState<string>(
    () => t.athletes[0]?.id ?? "",
  );

  const activeAthlete =
    t.athletes.find((a) => a.id === selectedAthleteId) ?? t.athletes[0] ?? null;

  const comparisonRows = useMemo(
    () =>
      buildCoachComparisonRows({
        athletes: t.athletes,
        sessions: t.scheduled,
        exercises: t.exercises,
        reviews: t.pendingOneRmReviews,
        today,
        window: windowOption,
      }),
    [t.athletes, t.scheduled, t.exercises, t.pendingOneRmReviews, today, windowOption],
  );

  const report = useMemo(() => {
    if (!activeAthlete) return null;
    return buildAthleteReport({
      athlete: activeAthlete,
      sessions: t.scheduled,
      exercises: t.exercises,
      reviews: t.pendingOneRmReviews,
      today,
      window: windowOption,
      mechanicalOverride: t.mechanicalOverrides[activeAthlete.id] ?? null,
    });
  }, [
    activeAthlete,
    t.scheduled,
    t.exercises,
    t.pendingOneRmReviews,
    t.mechanicalOverrides,
    today,
    windowOption,
  ]);

  if (!activeAthlete || !report) {
    return (
      <div className="empty-state">
        <BarChart3 />
        <h3>No athletes in workspace yet</h3>
        Add or link an athlete to compare projected vs. completed training reports.
      </div>
    );
  }

  return (
    <div className="space-y-6" data-testid="coach-reports-view">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card p-4">
        <div className="flex items-center gap-3 flex-wrap">
          <label className="text-xs font-semibold text-muted-foreground" htmlFor="coach-report-athlete">
            Athlete
          </label>
          <select
            id="coach-report-athlete"
            className="input w-auto min-w-52"
            aria-label="Select athlete for reports"
            value={activeAthlete.id}
            onChange={(e) => setSelectedAthleteId(e.target.value)}
          >
            {t.athletes.map((a) => (
              <option key={a.id} value={a.id}>
                {a.name} ({a.program})
              </option>
            ))}
          </select>
        </div>
        <WindowSelector
          value={windowOption}
          onChange={setWindowOption}
          range={report.range}
        />
      </div>

      {report.totals.missingMaxCount > 0 && (
        <div
          role="status"
          className="rounded-md border border-border bg-card px-4 py-2.5 text-xs flex items-center gap-2 text-muted-foreground"
        >
          <AlertTriangle size={14} className="text-warning shrink-0" />
          <span>
            {report.totals.missingMaxCount} prescribed %1RM{" "}
            {report.totals.missingMaxCount === 1 ? "set has" : "sets have"} no saved 1RM for{" "}
            <strong>{activeAthlete.name}</strong>; stress falls back safely to Calibrated v2 effort
            baselines without generating invalid numbers.
          </span>
        </div>
      )}

      <div className="stats-grid">
        <ReportKpiCard
          testId="report-kpi-stress"
          icon={<TrendingUp size={15} />}
          label="Stress Adherence"
          value={`${report.totals.stressAdherencePct.toFixed(0)}%`}
          detail={`${report.totals.completedCompositeIndex.toFixed(1)} actual / ${report.totals.plannedCompositeIndex.toFixed(1)} planned`}
        />
        <ReportKpiCard
          testId="report-kpi-volume"
          icon={<Dumbbell size={15} />}
          label="Projected vs Completed Vol"
          value={formatVolume(report.totals.completedVolume, activeAthlete.unit)}
          detail={`of ${formatVolume(report.totals.plannedVolume, activeAthlete.unit)} (${report.totals.volumeAdherencePct.toFixed(0)}%)`}
        />
        <ReportKpiCard
          testId="report-kpi-adherence"
          icon={<CheckCheck size={15} />}
          label="Session Adherence"
          value={`${report.totals.sessionAdherencePct.toFixed(0)}%`}
          detail={`${report.totals.completedSessions}/${report.totals.scheduledSessions} done · ${report.totals.partialSessions} partial · ${report.totals.unloggedSessions} unlogged`}
        />
        <ReportKpiCard
          testId="report-kpi-pending"
          icon={<ShieldAlert size={15} />}
          label="Pending 1RM Reviews"
          value={`${report.pendingReviews.length}`}
          detail={`of ${t.pendingOneRmReviews.filter((r) => r.status === "pending").length} total across athletes`}
        />
      </div>

      <section className="rounded-lg border border-border bg-card p-5" aria-label="Linked athletes comparison">
        <div className="flex items-center justify-between gap-2 mb-3">
          <div>
            <h3 className="text-base font-bold">Athlete Comparison</h3>
            <p className="text-xs text-muted-foreground">
              {formatRangeLabel(report.range.startDate, report.range.endDate)} · select any row to
              inspect trends and approvals.
            </p>
          </div>
          <span className="text-xs text-muted-foreground tabular-nums">
            {comparisonRows.length} athletes
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="athlete-table" data-testid="coach-comparison-table">
            <thead>
              <tr>
                <th>Athlete</th>
                <th>Sessions</th>
                <th>Stress (C / P)</th>
                <th>Volume (C / P)</th>
                <th>Fitness / Fatigue</th>
                <th>Pending 1RMs</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {comparisonRows.map((row) => {
                const isSelected = row.athleteId === activeAthlete.id;
                const fit = row.latestPmc ? (row.latestPmc.mechanical.fitness * 100).toFixed(1) : "0.0";
                const fat = row.latestPmc ? (row.latestPmc.mechanical.fatigue * 100).toFixed(1) : "0.0";
                return (
                  <tr
                    key={row.athleteId}
                    className={isSelected ? "bg-muted/40" : ""}
                  >
                    <td>
                      <button
                        type="button"
                        className="text-left font-semibold hover:underline"
                        onClick={() => setSelectedAthleteId(row.athleteId)}
                      >
                        {row.athleteName}
                        <small className="block text-[10px] font-normal text-muted-foreground">
                          {row.program}
                        </small>
                      </button>
                    </td>
                    <td>
                      {row.totals.completedSessions}/{row.totals.scheduledSessions} (
                      {row.totals.sessionAdherencePct.toFixed(0)}%)
                    </td>
                    <td>
                      {row.totals.completedCompositeIndex.toFixed(1)} /{" "}
                      {row.totals.plannedCompositeIndex.toFixed(1)}
                    </td>
                    <td>
                      {formatVolume(row.totals.completedVolume, row.unit)} /{" "}
                      {formatVolume(row.totals.plannedVolume, row.unit)}
                    </td>
                    <td>
                      {fit} / {fat}
                    </td>
                    <td>{row.pendingReviewsCount}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="grid gap-5 xl:grid-cols-2">
        <PillarBalanceCard totals={report.totals} showMechanical />
        <DailyStressComparisonChart data={report.dailyComparison} />
      </div>

      <AlignedWeekProgressionSection
        weeks={report.progressionWeeks}
        unit={activeAthlete.unit}
        showMechanical
      />

      <PendingOneRmReviewsPanel
        reviews={t.pendingOneRmReviews}
        onApprove={(reviewId, overrideOneRM) => {
          const review = t.pendingOneRmReviews.find((r) => r.id === reviewId);
          t.approveOneRmReview(reviewId, overrideOneRM);
          if (review) {
            const finalVal = overrideOneRM ?? review.proposedOneRM;
            onNotice(
              `Approved ${review.athleteName}'s ${review.exercise} 1RM (${Math.round(finalVal * 10) / 10} ${review.unit}).`,
            );
          }
        }}
        onDismiss={(reviewId) => {
          t.dismissOneRmReview(reviewId);
          onNotice("Dismissed 1RM review without changing saved maxes.");
        }}
      />

      <WorkloadPanel
        athlete={activeAthlete}
        sessions={t.scheduled}
        anchor={report.range.endDate}
        viewerRole="coach"
      />
    </div>
  );
}

export function AthleteReportsView({
  athlete,
  today,
}: {
  athlete: Athlete;
  today: string;
}) {
  const t = useTraining();
  const [windowOption, setWindowOption] = useState<ReportWindowOption>(28);

  const report = useMemo(
    () =>
      buildAthleteReport({
        athlete,
        sessions: t.scheduled,
        exercises: t.exercises,
        reviews: t.pendingOneRmReviews,
        today,
        window: windowOption,
        mechanicalOverride: t.mechanicalOverrides[athlete.id] ?? null,
      }),
    [
      athlete,
      t.scheduled,
      t.exercises,
      t.pendingOneRmReviews,
      t.mechanicalOverrides,
      today,
      windowOption,
    ],
  );

  const showMechanical = report.mechanicalVisibility.visibleToAthlete;

  return (
    <section
      id="athlete-reports"
      className="space-y-5 mt-8 pt-6 border-t border-border"
      aria-label="My training reports"
      data-testid="athlete-reports-view"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold flex items-center gap-2">
            <Activity size={17} className="text-primary" />
            Projected vs. Completed Reports
          </h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Track workload, adherence, current e1RMs, pending 1RM reviews, and recent sets.
          </p>
        </div>
        <WindowSelector
          value={windowOption}
          onChange={setWindowOption}
          range={report.range}
        />
      </div>

      <div className="stats-grid">
        <ReportKpiCard
          testId="athlete-kpi-stress"
          icon={<TrendingUp size={15} />}
          label="Stress Adherence"
          value={`${report.totals.stressAdherencePct.toFixed(0)}%`}
          detail={`${report.totals.completedCompositeIndex.toFixed(1)} actual / ${report.totals.plannedCompositeIndex.toFixed(1)} planned`}
        />
        <ReportKpiCard
          testId="athlete-kpi-volume"
          icon={<Dumbbell size={15} />}
          label="Volume (C / P)"
          value={formatVolume(report.totals.completedVolume, athlete.unit)}
          detail={`of ${formatVolume(report.totals.plannedVolume, athlete.unit)} (${report.totals.volumeAdherencePct.toFixed(0)}%)`}
        />
        <ReportKpiCard
          testId="athlete-kpi-adherence"
          icon={<CheckCheck size={15} />}
          label="Session Adherence"
          value={`${report.totals.sessionAdherencePct.toFixed(0)}%`}
          detail={`${report.totals.completedSessions}/${report.totals.scheduledSessions} done · ${report.totals.partialSessions} partial`}
        />
        <ReportKpiCard
          testId="athlete-kpi-pending"
          icon={<Clock3 size={15} />}
          label="Pending 1RM Reviews"
          value={`${report.pendingReviews.length}`}
          detail={`${report.currentMaxes.length} current saved e1RMs`}
        />
      </div>

      <div className="grid gap-5 xl:grid-cols-2">
        <PillarBalanceCard totals={report.totals} showMechanical={showMechanical} />
        <DailyStressComparisonChart data={report.dailyComparison} />
      </div>

      <AlignedWeekProgressionSection
        weeks={report.weeks}
        unit={athlete.unit}
        showMechanical={showMechanical}
      />

      <div className="grid gap-5 lg:grid-cols-2">
        <section
          className="rounded-lg border border-border bg-card p-5"
          aria-label="Current estimated 1RMs"
          data-testid="athlete-current-maxes"
        >
          <h3 className="text-base font-bold mb-3">Current e1RMs</h3>
          {report.currentMaxes.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              No saved 1RMs yet. Weight inputs stay open for manual logging until a test set is
              approved by your coach.
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="athlete-table">
                <thead>
                  <tr>
                    <th>Exercise</th>
                    <th className="text-right">e1RM</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {report.currentMaxes.map((row) => (
                    <tr key={row.exercise}>
                      <td className="font-medium">{row.exercise}</td>
                      <td className="text-right font-semibold">
                        {row.oneRm} {row.unit}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <AthletePendingReviewsList reviews={report.pendingReviews} />
      </div>

      <section
        className="rounded-lg border border-border bg-card p-5"
        aria-label="Recent logged sets"
        data-testid="athlete-recent-sets"
      >
        <h3 className="text-base font-bold mb-3">Recent Logged Sets</h3>
        {report.recentSets.length === 0 ? (
          <p className="text-xs text-muted-foreground">
            Complete a set in a scheduled workout to see your recent training log here.
          </p>
        ) : (
          <div className="overflow-x-auto">
            <table className="athlete-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Exercise</th>
                  <th>Workout</th>
                  <th>Weight</th>
                  <th>Reps</th>
                  <th>RIR</th>
                  <th>Test</th>
                  <th>e1RM</th>
                </tr>
              </thead>
              <tbody className="tabular-nums">
                {report.recentSets.map((row) => (
                  <tr key={row.id}>
                    <td className="text-xs text-muted-foreground">{formatShortDate(row.date)}</td>
                    <td className="font-medium">{row.exercise}</td>
                    <td className="text-xs text-muted-foreground">{row.workoutName}</td>
                    <td
                      title={
                        row.implementCount === 2 ? "Per-implement weight (2× implement)" : undefined
                      }
                    >
                      {row.weight !== null && Number.isFinite(row.weight)
                        ? `${row.weight} ${row.unit}${row.implementCount === 2 ? " ea" : ""}`
                        : "—"}
                    </td>
                    <td>{row.reps}</td>
                    <td>{row.rir !== null ? row.rir : "—"}</td>
                    <td>
                      <span className="text-[11px] font-semibold uppercase">
                        {testModeBadge(row.testMode)}
                      </span>
                    </td>
                    <td>{row.e1rm !== null ? `${row.e1rm} ${row.unit}` : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </section>
  );
}
