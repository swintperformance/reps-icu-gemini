import { exerciseMax } from './training';

export type EffortMode = "ME" | "RE" | "DE";
export type DeSubType = "DE_loaded" | "DE_plyo" | "DE_ballistic";
export type ViewerRole = "coach" | "athlete";

export type FormZone =
  | "fresh_recovery"
  | "low_stress_adaptive"
  | "high_stress_adaptive"
  | "high_structural_load";

export interface FormZoneMetadata {
  key: FormZone;
  label: string;
  shortLabel: string;
  description: string;
}

export const FORM_ZONE_METADATA: Record<FormZone, FormZoneMetadata> = {
  fresh_recovery: {
    key: "fresh_recovery",
    label: "Fresh / Recovery",
    shortLabel: "Fresh",
    description:
      "Acute fatigue has cleared below chronic capacity; primed for testing, speed/power expression, or starting a fresh block.",
  },
  low_stress_adaptive: {
    key: "low_stress_adaptive",
    label: "Low-Stress Adaptive Zone",
    shortLabel: "Low-Stress Adaptive",
    description:
      "Moderate training load supporting steady adaptation with manageable recovery demand.",
  },
  high_stress_adaptive: {
    key: "high_stress_adaptive",
    label: "High-Stress Adaptive Zone",
    shortLabel: "High-Stress Adaptive",
    description:
      "Elevated training demand (common early in a block or with limited training history) driving adaptation while requiring close recovery attention.",
  },
  high_structural_load: {
    key: "high_structural_load",
    label: "High Structural Load",
    shortLabel: "High Structural Load",
    description:
      "High mechanical/structural demand relative to chronic tissue tolerance; monitor joint, tendon, and connective-tissue recovery.",
  },
};

export interface ExerciseMetadata {
  name: string;
  eTier: number;
  mTier: number;
  isUnilateral: boolean;
  defaultEffortMode: EffortMode;
  deSubType?: DeSubType | null;
  defaultPlyoRating?: number | null;
}

export interface SetLoadInput {
  exerciseName?: string;
  effortMode: EffortMode;
  deSubType?: DeSubType;
  eTier: number;
  mTier: number;
  isUnilateral?: boolean;
  reps: number;
  percent1RM?: number | null;
  prescribedWeight?: number | null;
  externalLoad?: number;
  athleteBodyweight?: number;
  plyoRating?: number;
  rirEnd?: number;
  restMinutes?: number;
}

const REP_EFFORT_TABLE: Record<number, Record<number, number>> = {
  1: { 4: 0.45, 3: 0.65, 2: 0.85, 1: 1.1, 0: 1.4 },
  2: { 4: 0.7, 3: 1.1, 2: 1.5, 1: 1.95, 0: 2.5 },
  3: { 4: 0.95, 3: 1.35, 2: 1.95, 1: 2.6, 0: 3.35 },
  4: { 4: 1.2, 3: 1.6, 2: 2.2, 1: 3.05, 0: 4.0 },
  5: { 4: 1.45, 3: 1.85, 2: 2.45, 1: 3.3, 0: 4.45 },
};

export function cumulativeRepEffort(reps: number, rirEnd = 4): number {
  const clampedRir = Math.max(0, Math.min(4, Math.round(rirEnd)));
  if (reps <= 5) {
    const row = REP_EFFORT_TABLE[Math.max(1, reps)] ?? REP_EFFORT_TABLE[5];
    return row?.[clampedRir] ?? 0;
  }
  return (REP_EFFORT_TABLE[5]?.[clampedRir] ?? 0) + (reps - 5) * 0.25;
}

export function restDensityFactor(restMinutes = 1.5): number {
  const dt = Math.max(0, restMinutes);
  return 1 + 1.0 / (dt + 0.5);
}

export function calcSetMechanicalStress(set: SetLoadInput): number {
  const u = set.isUnilateral ? 1.7 : 1.0;
  const r = Math.max(0, set.percent1RM ?? 0);
  const bw = set.athleteBodyweight && set.athleteBodyweight > 0 ? set.athleteBodyweight : null;
  const wExt = Math.max(0, set.externalLoad ?? 0);

  let iEff = 0;
  let cEff = 0;

  if (set.effortMode === "ME") {
    iEff = Math.pow(r, 3);
    cEff = cumulativeRepEffort(set.reps, set.rirEnd ?? 3);
  } else if (set.effortMode === "RE") {
    iEff = Math.pow(r, 3);
    cEff = 0.25 * set.reps;
  } else {
    const subType: DeSubType = set.deSubType ?? (r > 0 ? "DE_loaded" : "DE_plyo");
    if (subType === "DE_loaded") {
      iEff = Math.max(Math.pow(r, 3), 0.7 * Math.pow(r, 1.5)) * 1.35;
    } else if (subType === "DE_plyo") {
      const pBase = set.plyoRating ?? 0.5;
      const rSys = bw ? 1 + wExt / bw : 1 + (wExt > 0 ? 0.15 : 0);
      iEff = Math.pow(pBase * rSys, 1.8);
    } else {
      const pThrow = set.plyoRating ?? 0.35;
      const throwScale = bw ? 1 + 0.5 * (wExt / bw) : 1;
      iEff = Math.pow(pThrow * throwScale, 1.8);
    }
    cEff = 0.65 * set.reps;
  }

  return set.eTier * u * iEff * cEff;
}

export function calcSetMetabolicStress(set: SetLoadInput): number {
  const r = Math.max(0, set.percent1RM ?? 0.5);
  const fRest = restDensityFactor(set.restMinutes ?? 1.5);
  return set.mTier * set.reps * (0.5 + 0.5 * r) * fRest;
}

export function calcSessionFatigueIndex(
  rawMechStress: number,
  rawMetStress: number,
  refMech = 20,
  refMet = 180
): { normMech: number; normMet: number; fatigueIndex: number } {
  const normMech = rawMechStress / refMech;
  const normMet = rawMetStress / refMet;
  const fatigueIndex = 100 * (0.65 * normMech + 0.35 * normMet);
  return { normMech, normMet, fatigueIndex };
}

export interface DatedNormalizedLoad {
  dayIndex: number;
  normMech: number;
  normMet: number;
}

/**
 * Staggered acute residual fatigue decay:
 * - Mechanical stress decays more slowly (tauMech = 2.5 days)
 * - Metabolic stress decays faster (tauMet = 1.2 days)
 */
export function calcStaggeredFatigueOnDay(
  sessions: DatedNormalizedLoad[],
  targetDay: number,
  tauMech = 2.5,
  tauMet = 1.2
): { rMech: number; rMet: number; dailyFatigueIndex: number } {
  let rMech = 0;
  let rMet = 0;

  for (const s of sessions) {
    if (s.dayIndex <= targetDay) {
      const dt = targetDay - s.dayIndex;
      rMech += s.normMech * Math.exp(-dt / tauMech);
      rMet += s.normMet * Math.exp(-dt / tauMet);
    }
  }

  const dailyFatigueIndex = 100 * (0.65 * rMech + 0.35 * rMet);
  return { rMech, rMet, dailyFatigueIndex };
}

// --- Dual-Track PMC (Fitness / Fatigue / Form & Adaptive Zones) ---

export interface DailyLoadInput {
  date: string; // e.g. "2026-11-28"
  dayIndex: number;
  normMech: number;
  normMet: number;
  isProjected?: boolean; // false = completed (solid line), true = projected (dashed line)
}

export interface TrackPmcPoint {
  date: string;
  dayIndex: number;
  fitness: number;
  fatigue: number;
  form: number;
  zone: FormZone;
  zoneLabel: string;
  isProjected: boolean;
}

export interface DualPmcPoint {
  date: string;
  dayIndex: number;
  isProjected: boolean;
  mechanical: TrackPmcPoint;
  metabolic: TrackPmcPoint;
}

export interface FormZoneThresholds {
  freshThreshold: number; // form >= freshThreshold -> "fresh_recovery"
  lowStressAdaptiveFloor: number; // >= lowStressAdaptiveFloor -> "low_stress_adaptive"
  highStressAdaptiveFloor: number; // >= highStressAdaptiveFloor -> "high_stress_adaptive"; below -> "high_structural_load"
}

export const DEFAULT_FORM_ZONE_THRESHOLDS: FormZoneThresholds = {
  freshThreshold: 0.05,
  lowStressAdaptiveFloor: -0.2,
  highStressAdaptiveFloor: -0.5,
};

export interface PmcConfig {
  // Mechanical track: 88-day chronic structural window + slower fatigue decay
  mechFitnessTauDays?: number; // default 88 days
  mechFatigueTauDays?: number; // default 7 days (acute residual decay = 2.5d)
  mechToleranceMultiplier?: number; // default 1.0
  initialMechFitness?: number; // default 0

  // Metabolic track: standard 42-day endurance-style baseline + faster decay
  metFitnessTauDays?: number; // default 42 days
  metFatigueTauDays?: number; // default 3.5 days (acute residual decay = 1.2d)
  metToleranceMultiplier?: number; // default 1.0
  initialMetFitness?: number; // default 0

  zoneThresholds?: Partial<FormZoneThresholds>;
}

export function classifyFormZone(
  form: number,
  thresholds: FormZoneThresholds = DEFAULT_FORM_ZONE_THRESHOLDS
): FormZone {
  if (form >= thresholds.freshThreshold) return "fresh_recovery";
  if (form >= thresholds.lowStressAdaptiveFloor) return "low_stress_adaptive";
  if (form >= thresholds.highStressAdaptiveFloor) return "high_stress_adaptive";
  return "high_structural_load";
}

export function buildDualStressPmcSeries(
  dailyInputs: DailyLoadInput[],
  config: PmcConfig = {}
): DualPmcPoint[] {
  const mechFitTau = config.mechFitnessTauDays ?? 88;
  const mechFatTau = config.mechFatigueTauDays ?? 7;
  const mechTol = config.mechToleranceMultiplier ?? 1.0;

  const metFitTau = config.metFitnessTauDays ?? 42;
  const metFatTau = config.metFatigueTauDays ?? 3.5;
  const metTol = config.metToleranceMultiplier ?? 1.0;

  const thresholds: FormZoneThresholds = {
    ...DEFAULT_FORM_ZONE_THRESHOLDS,
    ...config.zoneThresholds,
  };

  if (dailyInputs.length === 0) return [];

  const sorted = [...dailyInputs].sort((a, b) => a.dayIndex - b.dayIndex);
  const byDay = new Map<number, DailyLoadInput>();
  for (const item of sorted) {
    byDay.set(item.dayIndex, item);
  }

  const first = sorted[0];
  const last = sorted.at(-1);
  if (!first || !last) return [];
  const startDay = first.dayIndex;
  const endDay = last.dayIndex;

  let mechFitness = config.initialMechFitness ?? 0;
  let mechFatigue = config.initialMechFitness ?? 0;
  let metFitness = config.initialMetFitness ?? 0;
  let metFatigue = config.initialMetFitness ?? 0;

  const mechFitAlpha = 1 - Math.exp(-1 / mechFitTau);
  const mechFatAlpha = 1 - Math.exp(-1 / mechFatTau);
  const metFitAlpha = 1 - Math.exp(-1 / metFitTau);
  const metFatAlpha = 1 - Math.exp(-1 / metFatTau);

  const series: DualPmcPoint[] = [];

  for (let d = startDay; d <= endDay; d++) {
    const entry = byDay.get(d);

    const mechLoad = (entry?.normMech ?? 0) / mechTol;
    const metLoad = (entry?.normMet ?? 0) / metTol;

    mechFitness = mechFitness + mechFitAlpha * (mechLoad - mechFitness);
    mechFatigue = mechFatigue + mechFatAlpha * (mechLoad - mechFatigue);
    const mechForm = mechFitness - mechFatigue;
    const mechZone = classifyFormZone(mechForm, thresholds);

    metFitness = metFitness + metFitAlpha * (metLoad - metFitness);
    metFatigue = metFatigue + metFatAlpha * (metLoad - metFatigue);
    const metForm = metFitness - metFatigue;
    const metZone = classifyFormZone(metForm, thresholds);

    const dateStr =
      entry?.date ??
      new Date(Date.parse(first.date) + (d - startDay) * 86400000)
        .toISOString()
        .slice(0, 10);

    series.push({
      date: dateStr,
      dayIndex: d,
      isProjected: entry?.isProjected ?? false,
      mechanical: {
        date: dateStr,
        dayIndex: d,
        fitness: Number(mechFitness.toFixed(3)),
        fatigue: Number(mechFatigue.toFixed(3)),
        form: Number(mechForm.toFixed(3)),
        zone: mechZone,
        zoneLabel: FORM_ZONE_METADATA[mechZone].label,
        isProjected: entry?.isProjected ?? false,
      },
      metabolic: {
        date: dateStr,
        dayIndex: d,
        fitness: Number(metFitness.toFixed(3)),
        fatigue: Number(metFatigue.toFixed(3)),
        form: Number(metForm.toFixed(3)),
        zone: metZone,
        zoneLabel: FORM_ZONE_METADATA[metZone].label,
        isProjected: entry?.isProjected ?? false,
      },
    });
  }

  return series;
}

// --- Mechanical Graph Consistency Gate & Coach/Athlete Toggle ---

export interface MechanicalVisibilityState {
  meetsConsistencyGate: boolean; // > 1.5 training days/week across trailing 42 days
  trailingWindowDays: number;
  activeDaysInWindow: number;
  avgDaysPerWeek: number;
  visibleToCoach: boolean;
  visibleToAthlete: boolean;
  isCoachOverridden: boolean;
  effectiveAthleteToggle: boolean;
  statusMessage: string;
}

/**
 * Evaluates mechanical graph visibility:
 * - Always visible to coach.
 * - Hidden from athlete by default unless they average > 1.5 training days/week
 *   over the trailing 42 days, or the coach explicitly overrides visibility.
 */
export function evaluateMechanicalGraphVisibility(params: {
  completedSessionDayIndices: number[];
  currentDayIndex: number;
  coachAthleteToggleOverride?: boolean | null; // null/undefined = auto gate, true = show, false = hide
  windowDays?: number; // default 42
  minDaysPerWeek?: number; // default 1.5
}): MechanicalVisibilityState {
  const windowDays = params.windowDays ?? 42;
  const minDaysPerWeek = params.minDaysPerWeek ?? 1.5;
  const windowStart = params.currentDayIndex - (windowDays - 1);

  const uniqueDaysInWindow = new Set(
    params.completedSessionDayIndices.filter(
      (d) => d >= windowStart && d <= params.currentDayIndex
    )
  );

  const activeDaysInWindow = uniqueDaysInWindow.size;
  const avgDaysPerWeek = activeDaysInWindow / (windowDays / 7);
  const meetsConsistencyGate =
    activeDaysInWindow > 0 && avgDaysPerWeek > minDaysPerWeek;

  const isCoachOverridden =
    params.coachAthleteToggleOverride !== undefined &&
    params.coachAthleteToggleOverride !== null;

  const visibleToAthlete = isCoachOverridden
    ? Boolean(params.coachAthleteToggleOverride)
    : meetsConsistencyGate;

  const statusMessage = meetsConsistencyGate
    ? `Unlocked (${activeDaysInWindow} training days in last ${windowDays}d = ${avgDaysPerWeek.toFixed(2)} days/wk).`
    : `Athlete view gated until >${minDaysPerWeek} days/wk over ${windowDays}d (${activeDaysInWindow} days = ${avgDaysPerWeek.toFixed(2)} days/wk).`;

  return {
    meetsConsistencyGate,
    trailingWindowDays: windowDays,
    activeDaysInWindow,
    avgDaysPerWeek: Number(avgDaysPerWeek.toFixed(2)),
    visibleToCoach: true,
    visibleToAthlete,
    isCoachOverridden,
    effectiveAthleteToggle: visibleToAthlete,
    statusMessage,
  };
}

export function canViewMechanicalGraph(
  role: ViewerRole,
  visibility: MechanicalVisibilityState
): boolean {
  return role === "coach" ? visibility.visibleToCoach : visibility.visibleToAthlete;
}

/**
 * Returns the next boolean override value when a coach clicks the
 * "Show Mechanical Graph to Athlete" toggle in the UI.
 */
export function toggleAthleteMechanicalGraph(
  currentOverride: boolean | null | undefined,
  meetsConsistencyGate: boolean
): boolean {
  const currentlyShownToAthlete =
    currentOverride !== undefined && currentOverride !== null
      ? currentOverride
      : meetsConsistencyGate;
  return !currentlyShownToAthlete;
}

// --- Exercise Classifier & Workout Text Parser ---

export function inferExerciseMetadata(
  rawName: string,
  library: ExerciseMetadata[] = []
): ExerciseMetadata {
  const clean = rawName.trim().toLowerCase();
  const matched = library.find((ex) => ex.name.trim().toLowerCase() === clean);
  if (matched) return matched;

  const isUnilateral =
    /\b(ea|each|single[- ]leg|single[- ]arm|sl|sa|split squat|lunge|step[- ]up)\b/i.test(
      clean
    );

  if (/\b(jump|bound|hop|plyo)\b/i.test(clean)) {
    return {
      name: rawName.trim(),
      eTier: 1.2,
      mTier: 1.0,
      isUnilateral,
      defaultEffortMode: "DE",
      deSubType: "DE_plyo",
      defaultPlyoRating: 0.55,
    };
  }
  if (/\b(throw|slam|toss|ballistic)\b/i.test(clean)) {
    return {
      name: rawName.trim(),
      eTier: 0.85,
      mTier: 0.85,
      isUnilateral,
      defaultEffortMode: "DE",
      deSubType: "DE_ballistic",
      defaultPlyoRating: 0.38,
    };
  }
  if (/\b(squat|deadlift|rdl|romanian|good morning|clean|snatch)\b/i.test(clean)) {
    return {
      name: rawName.trim(),
      eTier: isUnilateral ? 1.2 : 1.4,
      mTier: isUnilateral ? 1.2 : 1.35,
      isUnilateral,
      defaultEffortMode: /\b(clean|snatch)\b/i.test(clean) ? "DE" : "ME",
      deSubType: /\b(clean|snatch)\b/i.test(clean) ? "DE_loaded" : null,
    };
  }
  if (/\b(lunge|split squat|step[- ]up)\b/i.test(clean)) {
    return {
      name: rawName.trim(),
      eTier: 1.2,
      mTier: 1.2,
      isUnilateral: true,
      defaultEffortMode: "RE",
    };
  }
  if (/\b(bench|incline|pulldown|chest[- ]supported|machine|3[- ]point)\b/i.test(clean)) {
    return {
      name: rawName.trim(),
      eTier: 0.85,
      mTier: 0.85,
      isUnilateral,
      defaultEffortMode: "ME",
    };
  }
  if (/\b(press|pull[- ]up|chin[- ]up|row|push[- ]up|dip)\b/i.test(clean)) {
    return {
      name: rawName.trim(),
      eTier: 1.0,
      mTier: 1.0,
      isUnilateral,
      defaultEffortMode: "ME",
    };
  }
  if (/\b(leg curl|leg extension|calf|hamstring curl)\b/i.test(clean)) {
    return {
      name: rawName.trim(),
      eTier: 0.6,
      mTier: 0.65,
      isUnilateral,
      defaultEffortMode: "RE",
    };
  }
  if (/\b(plank|pallof|crunch|ab|carry|core|dead bug|bird dog)\b/i.test(clean)) {
    return {
      name: rawName.trim(),
      eTier: 0.4,
      mTier: 0.2,
      isUnilateral,
      defaultEffortMode: "RE",
    };
  }
  return {
    name: rawName.trim(),
    eTier: 0.45,
    mTier: 0.45,
    isUnilateral,
    defaultEffortMode: "RE",
  };
}

export function roundToIncrement(weight: number, increment = 5): number {
  const step = increment > 0 ? increment : 5;
  return Math.round(weight / step) * step;
}

export function parseWorkoutLineToSets(
  line: string,
  options: {
    library?: ExerciseMetadata[];
    oneRmMap?: Record<string, number | null | undefined>;
    roundingIncrement?: number;
    athleteBodyweight?: number;
  } = {}
): SetLoadInput[] {
  const parts = line.split("|").map((p) => p.trim());
  if (!parts[0]) return [];

  const bracketMatch = parts[0].match(/\[([^\]]+)\]/);
  const exerciseName = parts[0].replace(/\[[^\]]+\]/, "").trim();
  const meta = inferExerciseMetadata(exerciseName, options.library);

  let effortMode: EffortMode = meta.defaultEffortMode;
  let deSubType: DeSubType | undefined = meta.deSubType ?? undefined;
  let plyoRating: number | undefined = meta.defaultPlyoRating ?? undefined;
  let externalLoad: number | undefined;

  if (bracketMatch) {
    const tokens = (bracketMatch[1] ?? "").split(",").map((t) => t.trim());
    for (const tok of tokens) {
      if (tok === "ME" || tok === "RE" || tok === "DE") effortMode = tok;
      if (tok === "DE_loaded" || tok === "DE_plyo" || tok === "DE_ballistic") {
        effortMode = "DE";
        deSubType = tok;
      }
      const pMatch = tok.match(/^p\s*=\s*([0-9.]+)$/i);
      if (pMatch) plyoRating = parseFloat(pMatch[1] ?? "0");
      const wMatch = tok.match(/^([0-9.]+)\s*(lb|kg)?$/i);
      if (wMatch) externalLoad = parseFloat(wMatch[1] ?? "0");
    }
  }

  const scheme = parts.slice(1).join(" ");
  const srMatch = scheme.match(/(\d+)\s*[xX×]\s*(\d+)/);
  const setsCount = srMatch ? parseInt(srMatch[1] ?? "1", 10) : 1;
  const reps = srMatch ? parseInt(srMatch[2] ?? "1", 10) : 1;
  const isUnilateral = meta.isUnilateral || /\b(ea|each)\b/i.test(scheme);

  const pctMatch = scheme.match(/@\s*(\d+(?:\.\d+)?)\s*%/);
  const percent1RM = pctMatch ? parseFloat(pctMatch[1] ?? "0") / 100 : null;

  const rirMatch = scheme.match(/\((\d+)\s*RIR\)/i);
  const rirEnd = rirMatch ? parseInt(rirMatch[1] ?? "0", 10) : effortMode === "ME" ? 3 : 5;

  const restMatch = scheme.match(/rest\s*(\d+(?:\.\d+)?)\s*(m|min|s|sec)?/i);
  let restMinutes = effortMode === "ME" ? 2.0 : effortMode === "DE" ? 1.5 : 1.0;
  if (restMatch) {
    const val = parseFloat(restMatch[1] ?? "0");
    const unit = (restMatch[2] || "m").toLowerCase();
    restMinutes = unit.startsWith("s") ? val / 60 : val;
  }

  const maxes = Object.fromEntries(Object.entries(options.oneRmMap ?? {}).filter((entry): entry is [string, number] => typeof entry[1] === "number"));
  const stored1RM = exerciseMax(maxes, exerciseName) ?? null;
  const prescribedWeight =
    percent1RM !== null && stored1RM && stored1RM > 0
      ? roundToIncrement(stored1RM * percent1RM, options.roundingIncrement ?? 5)
      : null;

  const effectivePercent = percent1RM ?? (effortMode === "RE" ? 0.65 : null);

  return Array.from({ length: setsCount }, () => ({
    exerciseName,
    effortMode,
    ...(deSubType !== undefined ? { deSubType } : {}),
    eTier: meta.eTier,
    mTier: meta.mTier,
    isUnilateral,
    reps,
    percent1RM: effectivePercent,
    prescribedWeight,
    ...(externalLoad !== undefined ? { externalLoad } : {}),
    ...(options.athleteBodyweight !== undefined ? { athleteBodyweight: options.athleteBodyweight } : {}),
    ...(plyoRating !== undefined ? { plyoRating } : {}),
    rirEnd,
    restMinutes,
  }));
}
