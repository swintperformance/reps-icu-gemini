import { useEffect, useRef, useState } from "react";
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { addDays, format, parseISO } from "date-fns";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Switch } from "@/components/ui/switch";
import { useTraining } from "./training-context";
import {
  buildThreeStressPmcSeries,
  FORM_ZONE_METADATA,
  DEFAULT_FORM_ZONE_THRESHOLDS,
  evaluateMechanicalGraphVisibility,
  canViewMechanicalGraph,
  toggleAthleteMechanicalGraph,
  type ThreeStressPmcPoint,
  type FormZone,
  type ViewerRole,
} from "@/lib/strengthWorkload";
import {
  buildDailyStressInputs,
  buildPlannedDailyStressInputs,
  calculateWorkload,
  completedTrainingDays,
  dayIndex,
  sessionCompletionDate,
} from "@/lib/strength-workload-adapter";
import type { Athlete, Scheduled } from "@/lib/training";

export function WorkoutStress({ workout, athlete }: { workout: Scheduled; athlete: Athlete }) {
  const t = useTraining();
  const planned = calculateWorkload(workout, athlete, "planned", t.exercises);
  const completed = calculateWorkload(workout, athlete, "completed", t.exercises);
  return (
    <div className="workout-stress" aria-label="Workout workload">
      <div>
        <small>Mechanical · completed / planned</small>
        <strong>
          {completed.S_mech.toFixed(1)} / {planned.S_mech.toFixed(1)}
        </strong>
      </div>
      <div>
        <small>Neuromuscular · completed / planned</small>
        <strong>
          {completed.S_neuro.toFixed(1)} / {planned.S_neuro.toFixed(1)}
        </strong>
      </div>
      <div>
        <small>Metabolic · completed / planned</small>
        <strong>
          {completed.S_met.toFixed(1)} / {planned.S_met.toFixed(1)}
        </strong>
      </div>
      <div>
        <small>Rest density · actual / planned</small>
        <strong>
          {completed.normalizedLoads.length > 0
            ? `${completed.restDensityFactor.toFixed(2)}×`
            : "—"}{" "}
          / {planned.restDensityFactor.toFixed(2)}×
        </strong>
      </div>
      {planned.unknownLoads > 0 && (
        <p className="text-xs text-muted-foreground col-span-full">
          {planned.unknownLoads} sets without normalized loads
        </p>
      )}
    </div>
  );
}

const zoneColors: Record<FormZone, string> = {
  fresh_recovery: "var(--pmc-fresh)",
  low_stress_adaptive: "var(--pmc-low)",
  high_stress_adaptive: "var(--pmc-high)",
  high_structural_load: "var(--pmc-structural)",
};
const chartTooltip = {
  background: "var(--pmc-surface)",
  color: "var(--pmc-text)",
  border: "1px solid var(--pmc-grid)",
  borderRadius: 6,
  fontSize: 11,
};
const tickStyle = { fill: "var(--pmc-muted)", fontSize: 10 };
const shiftDate = (date: string, days: number) =>
  format(addDays(parseISO(date), days), "yyyy-MM-dd");

const SSR_ANCHOR_DATE = "2026-11-25";

type Track = "metabolic" | "neuromuscular" | "mechanical";

const TRACK_META: Record<
  Track,
  {
    title: string;
    subtitle: string;
    defaultWindow: number;
    toleranceKey: "met" | "neuro" | "mech";
    normScale: number;
  }
> = {
  metabolic: {
    title: "Metabolic",
    subtitle: "42-day fitness · 1.2-day fatigue (norm 180)",
    defaultWindow: 42,
    toleranceKey: "met",
    normScale: 180,
  },
  neuromuscular: {
    title: "Neuromuscular",
    subtitle: "28-day fitness · 3.5-day fatigue (norm 20)",
    defaultWindow: 28,
    toleranceKey: "neuro",
    normScale: 20,
  },
  mechanical: {
    title: "Mechanical",
    subtitle: "84-day fitness · 6.0-day fatigue (norm 100)",
    defaultWindow: 84,
    toleranceKey: "mech",
    normScale: 100,
  },
};

function StressTrack({
  track,
  series,
  plannedSeries,
  today,
  initialDate,
  athleteId,
}: {
  track: Track;
  series: ThreeStressPmcPoint[];
  plannedSeries: ThreeStressPmcPoint[];
  today: string;
  initialDate: string;
  athleteId: string;
}) {
  const t = useTraining();
  const meta = TRACK_META[track];
  const [selectedDate, setSelectedDate] = useState(initialDate);
  const prevInitialRef = useRef(initialDate);
  useEffect(() => {
    if (prevInitialRef.current !== initialDate) {
      setSelectedDate((prev) => (prev === prevInitialRef.current ? initialDate : prev));
      prevInitialRef.current = initialDate;
    }
  }, [initialDate]);
  const [windowDays, setWindowDays] = useState(meta.defaultWindow);
  const [futureDays, setFutureDays] = useState(14);
  const [showPlannedComparison, setShowPlannedComparison] = useState(true);
  const [showThreshold, setShowThreshold] = useState(false);

  const key = meta.toleranceKey;
  const tolerance = t.tolerances[athleteId] ?? { mech: null, neuro: null, met: null };
  const plannedByDate = new Map(plannedSeries.map((p) => [p.date, p[track]]));

  const current = series.find((p) => p.date === selectedDate)?.[track];
  const currentPlanned = plannedByDate.get(selectedDate);
  const start = shiftDate(selectedDate, -(windowDays - 1));
  const end = shiftDate(selectedDate, futureDays);
  const visible = series.filter((p) => p.date >= start && p.date <= end);
  const firstProjected = visible.findIndex((p) => p.isProjected);
  const data = visible.map((p, i) => {
    const point = p[track];
    const planPoint = plannedByDate.get(p.date);
    // Repeat the final historical point in the projected segment for a seamless join.
    const projected = p.isProjected || (firstProjected > 0 && i === firstProjected - 1);
    return {
      date: p.date,
      fitness: point.fitness * 100,
      fatigue: point.fatigue * 100,
      form: point.form * 100,
      actualFitness: p.isProjected ? null : point.fitness * 100,
      actualFatigue: p.isProjected ? null : point.fatigue * 100,
      actualForm: p.isProjected ? null : point.form * 100,
      projectedFitness: projected ? point.fitness * 100 : null,
      projectedFatigue: projected ? point.fatigue * 100 : null,
      projectedForm: projected ? point.form * 100 : null,
      plannedFitness: planPoint ? planPoint.fitness * 100 : null,
      plannedFatigue: planPoint ? planPoint.fatigue * 100 : null,
      plannedForm: planPoint ? planPoint.form * 100 : null,
      zone: point.zoneLabel,
    };
  });
  const formMin = Math.min(-60, ...data.map((p) => Math.min(p.form, p.plannedForm ?? p.form) - 5));
  const formMax = Math.max(15, ...data.map((p) => Math.max(p.form, p.plannedForm ?? p.form) + 5));
  const thresholds = DEFAULT_FORM_ZONE_THRESHOLDS;
  const zones = [
    { zone: "fresh_recovery" as const, from: thresholds.freshThreshold * 100, to: formMax },
    {
      zone: "low_stress_adaptive" as const,
      from: thresholds.lowStressAdaptiveFloor * 100,
      to: thresholds.freshThreshold * 100,
    },
    {
      zone: "high_stress_adaptive" as const,
      from: thresholds.highStressAdaptiveFloor * 100,
      to: thresholds.lowStressAdaptiveFloor * 100,
    },
    {
      zone: "high_structural_load" as const,
      from: formMin,
      to: thresholds.highStressAdaptiveFloor * 100,
    },
  ];
  const selectChartDay = (state: { activeLabel?: string | number } | null) => {
    if (typeof state?.activeLabel === "string") setSelectedDate(state.activeLabel);
  };

  return (
    <section
      className="pmc-track"
      data-testid={`pmc-track-${track}`}
      aria-label={`${meta.title} Fitness Fatigue Form`}
    >
      <header className="pmc-track-heading">
        <div>
          <h3>{meta.title}</h3>
          <p>{meta.subtitle}</p>
        </div>
        <span className="pmc-date">{format(parseISO(selectedDate), "EEE, MMM d, yyyy")}</span>
      </header>
      <div className="pmc-zone-title" data-zone={current?.zone ?? "low_stress_adaptive"}>
        {current ? FORM_ZONE_METADATA[current.zone].label : "No training data"}
      </div>
      <div className="pmc-kpis" aria-label={`${track} daily metrics`}>
        {(["fitness", "fatigue", "form"] as const).map((metric) => {
          const compVal = (current?.[metric] ?? 0) * 100;
          const planVal = (currentPlanned?.[metric] ?? 0) * 100;
          return (
            <div key={metric} className={`pmc-kpi pmc-${metric}`}>
              <span>{metric.charAt(0).toUpperCase() + metric.slice(1)}</span>
              <strong>{compVal.toFixed(1)}</strong>
              <small className="pmc-kpi-plan">Plan {planVal.toFixed(1)}</small>
            </div>
          );
        })}
      </div>
      <div className="pmc-toolbar">
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Previous ${track} day`}
          title="Previous day"
          onClick={() => setSelectedDate(shiftDate(selectedDate, -1))}
        >
          <ChevronLeft />
        </Button>
        <input
          suppressHydrationWarning
          className="pmc-date-input"
          type="date"
          aria-label={`${track} chart date`}
          value={selectedDate}
          min={series[0]?.date}
          max={series.at(-1)?.date}
          onChange={(e) => {
            if (e.target.value) setSelectedDate(e.target.value);
          }}
        />
        <div className="pmc-ranges" role="group" aria-label={`${track} chart window`}>
          {[14, 28, 42, 84].map((days) => (
            <Button
              key={days}
              size="sm"
              variant="ghost"
              aria-pressed={windowDays === days}
              onClick={() => setWindowDays(days)}
            >
              {days}D
            </Button>
          ))}
        </div>
        <select
          className="pmc-future"
          aria-label={`${track} projected days`}
          value={futureDays}
          onChange={(e) => setFutureDays(Number(e.target.value))}
        >
          {[14, 28, 42].map((days) => (
            <option key={days} value={days}>
              +{days}d
            </option>
          ))}
        </select>
        <Button
          variant="ghost"
          size="icon"
          aria-label={`Next ${track} day`}
          title="Next day"
          onClick={() => setSelectedDate(shiftDate(selectedDate, 1))}
        >
          <ChevronRight />
        </Button>
        <Button variant="ghost" size="sm" onClick={() => setSelectedDate(today)}>
          Today
        </Button>
      </div>
      <div className="pmc-chart-legend">
        <span className="pmc-fitness">● Fitness</span>
        <span className="pmc-fatigue">● Fatigue</span>
        <span>Solid · completed</span>
        <span>Dashed · projected</span>
        {showPlannedComparison && <span className="pmc-planned-legend">Dotted · planned</span>}
      </div>
      <div className="pmc-chart" role="img" aria-label={`${track} fitness and fatigue chart`}>
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            onClick={selectChartDay}
            margin={{ left: 0, right: 6, top: 10, bottom: 0 }}
          >
            <CartesianGrid stroke="var(--pmc-grid)" strokeDasharray="2 4" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={(value) => format(parseISO(String(value)), "MMM d")}
              tick={tickStyle}
              minTickGap={45}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              orientation="right"
              width={42}
              tick={tickStyle}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip
              contentStyle={chartTooltip}
              labelFormatter={(value) => format(parseISO(String(value)), "MMM d, yyyy")}
              formatter={(value: number, name: string) => [value.toFixed(1), name]}
            />
            <Area
              type="linear"
              dataKey="fitness"
              stroke="none"
              fill="var(--pmc-fitness)"
              fillOpacity={0.15}
              tooltipType="none"
              isAnimationActive={false}
            />
            <Area
              type="linear"
              dataKey="fatigue"
              stroke="none"
              fill="var(--pmc-fatigue)"
              fillOpacity={0.12}
              tooltipType="none"
              isAnimationActive={false}
            />
            <Line
              dataKey="actualFitness"
              name="Fitness · completed"
              stroke="var(--pmc-fitness)"
              dot={false}
              strokeWidth={2}
              isAnimationActive={false}
            />
            <Line
              dataKey="actualFatigue"
              name="Fatigue · completed"
              stroke="var(--pmc-fatigue)"
              dot={false}
              strokeWidth={2}
              isAnimationActive={false}
            />
            <Line
              dataKey="projectedFitness"
              name="Fitness · projected"
              stroke="var(--pmc-fitness)"
              strokeDasharray="6 4"
              dot={false}
              strokeWidth={2}
              isAnimationActive={false}
            />
            <Line
              dataKey="projectedFatigue"
              name="Fatigue · projected"
              stroke="var(--pmc-fatigue)"
              strokeDasharray="6 4"
              dot={false}
              strokeWidth={2}
              isAnimationActive={false}
            />
            {showPlannedComparison && (
              <Line
                dataKey="plannedFitness"
                name="Fitness · planned"
                stroke="var(--pmc-fitness)"
                strokeOpacity={0.6}
                strokeDasharray="2 3"
                dot={false}
                strokeWidth={1.5}
                isAnimationActive={false}
              />
            )}
            {showPlannedComparison && (
              <Line
                dataKey="plannedFatigue"
                name="Fatigue · planned"
                stroke="var(--pmc-fatigue)"
                strokeOpacity={0.6}
                strokeDasharray="2 3"
                dot={false}
                strokeWidth={1.5}
                isAnimationActive={false}
              />
            )}
            <ReferenceLine x={today} stroke="var(--pmc-text)" strokeWidth={2} />
            {selectedDate !== today && (
              <ReferenceLine x={selectedDate} stroke="var(--pmc-muted)" strokeDasharray="3 3" />
            )}
            {showThreshold && tolerance[key] != null && (
              <ReferenceLine
                y={((tolerance[key] ?? 0) / meta.normScale) * 100}
                stroke="var(--pmc-muted)"
                strokeDasharray="3 3"
                ifOverflow="extendDomain"
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="pmc-chart-legend">
        <span>● Form</span>
        <span>Fitness − Fatigue</span>
        {showPlannedComparison && <span className="pmc-planned-legend">Dotted · planned Form</span>}
      </div>
      <div
        className="pmc-chart pmc-form-chart"
        role="img"
        aria-label={`${track} form chart and adaptive zones`}
      >
        <ResponsiveContainer width="100%" height="100%">
          <ComposedChart
            data={data}
            onClick={selectChartDay}
            margin={{ left: 0, right: 6, top: 10, bottom: 0 }}
          >
            <CartesianGrid stroke="var(--pmc-grid)" vertical={false} />
            <XAxis
              dataKey="date"
              tickFormatter={(value) => format(parseISO(String(value)), "MMM d")}
              tick={tickStyle}
              minTickGap={45}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              orientation="right"
              domain={[Math.floor(formMin), Math.ceil(formMax)]}
              width={42}
              tick={tickStyle}
              tickFormatter={(value) => `${Math.round(Number(value))}`}
              axisLine={false}
              tickLine={false}
            />
            {zones.map(({ zone, from, to }) => (
              <ReferenceArea
                key={zone}
                y1={from}
                y2={to}
                fill={zoneColors[zone]}
                fillOpacity={0.1}
                strokeOpacity={0}
              />
            ))}
            <ReferenceLine y={0} stroke="var(--pmc-muted)" strokeDasharray="2 4" />
            <Tooltip
              contentStyle={chartTooltip}
              labelFormatter={(value) => format(parseISO(String(value)), "MMM d, yyyy")}
              formatter={(value: number, name: string) => [value.toFixed(1), name]}
            />
            <Area
              type="linear"
              dataKey="form"
              stroke="none"
              fill="var(--pmc-form)"
              fillOpacity={0.1}
              tooltipType="none"
              isAnimationActive={false}
            />
            <Line
              dataKey="actualForm"
              name="Form · completed"
              stroke="var(--pmc-form)"
              dot={false}
              strokeWidth={2}
              isAnimationActive={false}
            />
            <Line
              dataKey="projectedForm"
              name="Form · projected"
              stroke="var(--pmc-form)"
              strokeDasharray="6 4"
              dot={false}
              strokeWidth={2}
              isAnimationActive={false}
            />
            {showPlannedComparison && (
              <Line
                dataKey="plannedForm"
                name="Form · planned"
                stroke="var(--pmc-form)"
                strokeOpacity={0.6}
                strokeDasharray="2 3"
                dot={false}
                strokeWidth={1.5}
                isAnimationActive={false}
              />
            )}
            <ReferenceLine x={today} stroke="var(--pmc-text)" strokeWidth={2} />
            {selectedDate !== today && (
              <ReferenceLine x={selectedDate} stroke="var(--pmc-muted)" strokeDasharray="3 3" />
            )}
          </ComposedChart>
        </ResponsiveContainer>
      </div>
      <div className="pmc-zones">
        {Object.values(FORM_ZONE_METADATA).map((zone) => (
          <span key={zone.key} data-zone={zone.key} title={zone.description}>
            <i />
            {zone.label}
          </span>
        ))}
      </div>
      <div className="pmc-threshold">
        <label>
          <Switch
            checked={showPlannedComparison}
            onCheckedChange={setShowPlannedComparison}
            aria-label={`${track} planned vs completed overlay`}
          />
          Planned vs Completed
        </label>
        <label>
          <Switch
            checked={showThreshold}
            onCheckedChange={setShowThreshold}
            aria-label={`${track} personal tolerance`}
          />
          Personal tolerance
        </label>
        {showThreshold && (
          <input
            type="number"
            min="0"
            step="0.1"
            placeholder="Unset"
            aria-label={`${track} tolerance stress units`}
            value={tolerance[key] ?? ""}
            onChange={(e) =>
              t.setTolerances((prev) => ({
                ...prev,
                [athleteId]: {
                  ...tolerance,
                  [key]: e.target.value === "" ? null : Math.max(0, Number(e.target.value)),
                },
              }))
            }
          />
        )}
      </div>
    </section>
  );
}

export function WorkloadPanel({
  athlete,
  sessions,
  anchor,
  viewerRole = "coach",
}: {
  athlete: Athlete;
  sessions: Scheduled[];
  anchor?: string;
  viewerRole?: ViewerRole;
}) {
  const t = useTraining();
  const [today, setToday] = useState(() => anchor ?? SSR_ANCHOR_DATE);
  useEffect(() => {
    setToday(format(new Date(), "yyyy-MM-dd"));
  }, []);
  const selectedDate = anchor ?? today;
  const own = sessions.filter((s) => s.athleteId === athlete.id);
  const ownDates = own.flatMap((s) => [s.date, sessionCompletionDate(s)]);
  const start =
    [shiftDate(selectedDate, -365), ...ownDates].sort()[0] ?? shiftDate(selectedDate, -365);
  const end =
    [shiftDate(selectedDate, 180), shiftDate(today, 180), ...ownDates].sort().at(-1) ?? today;

  const series = buildThreeStressPmcSeries(
    buildDailyStressInputs(sessions, athlete, start, end, today, t.exercises),
  );
  const plannedSeries = buildThreeStressPmcSeries(
    buildPlannedDailyStressInputs(sessions, athlete, start, end, t.exercises),
  );

  const override = t.mechanicalOverrides[athlete.id] ?? null;
  const visibility = evaluateMechanicalGraphVisibility({
    completedSessionDayIndices: completedTrainingDays(sessions, athlete.id),
    currentDayIndex: dayIndex(today),
    coachAthleteToggleOverride: override,
  });

  return (
    <section className="pmc-panel" aria-label="Fitness Fatigue Form stress charts">
      <header className="pmc-heading">
        <div>
          <h2>Fitness / Fatigue / Form</h2>
          <p>
            {athlete.name} · {own.filter((s) => s.completed).length} completed sessions
          </p>
        </div>
        {viewerRole === "coach" && (
          <div className="pmc-visibility">
            <label>
              <Switch
                aria-label="Show Mechanical Graph to Athlete"
                checked={visibility.visibleToAthlete}
                onCheckedChange={() =>
                  t.setMechanicalOverrides((prev) => ({
                    ...prev,
                    [athlete.id]: toggleAthleteMechanicalGraph(
                      override,
                      visibility.meetsConsistencyGate,
                    ),
                  }))
                }
              />
              Show Mechanical to athlete
            </label>
            <span>
              {visibility.avgDaysPerWeek.toFixed(2)} training days/week · trailing 42 days
            </span>
            {override !== null && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() =>
                  t.setMechanicalOverrides((prev) => ({ ...prev, [athlete.id]: null }))
                }
              >
                Reset to automatic
              </Button>
            )}
          </div>
        )}
      </header>
      <StressTrack
        key={`${athlete.id}-metabolic`}
        track="metabolic"
        series={series}
        plannedSeries={plannedSeries}
        today={today}
        initialDate={selectedDate}
        athleteId={athlete.id}
      />
      <StressTrack
        key={`${athlete.id}-neuromuscular`}
        track="neuromuscular"
        series={series}
        plannedSeries={plannedSeries}
        today={today}
        initialDate={selectedDate}
        athleteId={athlete.id}
      />
      {canViewMechanicalGraph(viewerRole, visibility) && (
        <StressTrack
          key={`${athlete.id}-mechanical`}
          track="mechanical"
          series={series}
          plannedSeries={plannedSeries}
          today={today}
          initialDate={selectedDate}
          athleteId={athlete.id}
        />
      )}
      <p className="pmc-footnote">
        Normalized stress ×100 (Met /180, Neuro /20, Mech /100) · Completed vs. Planned overlay ·
        Training estimates, not a medical readiness score.
      </p>
    </section>
  );
}
