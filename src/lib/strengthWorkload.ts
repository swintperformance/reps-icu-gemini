import { exerciseMax } from "./training";

export type EffortMode = "ME" | "RE" | "DE" | "MP";
export type DeSubType = "DE_loaded" | "DE_plyo" | "DE_ballistic";
export type ViewerRole = "coach" | "athlete";
/** Light structural factor used for loaded Movement Prep (MP) sets when no stronger fStruct is configured. */
export const MP_LIGHT_F_STRUCT = 0.2;

export type FormZone =
  "fresh_recovery" | "low_stress_adaptive" | "high_stress_adaptive" | "high_structural_load";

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
  fStruct?: number;
  mTier: number;
  isUnilateral: boolean;
  implementCount: 1 | 2;
  repMultiplier?: number;
  bodyweightFactor: number;
  defaultEffortMode: EffortMode;
  deSubType?: DeSubType | null;
  defaultPlyoRating?: number | null;
  isPrep?: boolean;
}

export interface SetLoadInput {
  exerciseName?: string;
  effortMode: EffortMode;
  deSubType?: DeSubType;
  eTier: number;
  fStruct?: number;
  mTier: number;
  isUnilateral?: boolean;
  /** True when one row represents both sides ("ea"), doubling volume for S_met and S_mech while applying U=1.70 on n_logged for S_neuro. False when explicit R/L rows exist. */
  unilateralEa?: boolean;
  implementCount?: 1 | 2;
  /** Multi-way bilateral rep multiplier (e.g., 2 for 2-Way raises, 3 for 3-Way raises). Applied to S_met and S_mech only; never triggers unilateral U=1.70. */
  repMultiplier?: number;
  bodyweightFactor?: number;
  weightUnit?: "lb" | "kg";
  isPrep?: boolean;
  reps: number;
  percent1RM?: number | null;
  baseIntensity?: number | null;
  prescribedWeight?: number | null;
  externalLoad?: number;
  athleteBodyweight?: number;
  plyoRating?: number;
  rirEnd?: number;
  restMinutes?: number;
  durationMinutes?: number;
  workSeconds?: number;
}

export function baseIntensityForEffort(effortMode: EffortMode): number {
  if (effortMode === "ME") return 0.75;
  if (effortMode === "DE") return 0.55;
  if (effortMode === "MP") return 0.35;
  return 0.65;
}

export function defaultRirForEffort(effortMode: EffortMode): number {
  if (effortMode === "ME") return 3;
  return 5;
}

export function estimateSetRirWithDrift(params: {
  percent1RM: number | null; // 0..100 scale
  reps: number;
  effortMode: EffortMode;
  setIndex?: number;
}): number {
  const { percent1RM, reps, effortMode, setIndex = 0 } = params;
  const safeReps = Math.max(1, reps);
  const safeIndex = Math.max(0, setIndex);

  if (effortMode === "MP") {
    return 5;
  }

  if (effortMode === "DE") {
    const base =
      percent1RM !== null && Number.isFinite(percent1RM)
        ? percent1RM >= 80
          ? 2
          : percent1RM >= 65
            ? 3
            : 4
        : 5;
    const drifted = Math.max(1, base - 0.25 * safeIndex);
    return Math.round(drifted * 2) / 2;
  }

  if (percent1RM === null || !Number.isFinite(percent1RM) || percent1RM <= 0) {
    const fallback = defaultRirForEffort(effortMode);
    if (effortMode === "ME") {
      return Math.round(Math.max(0, fallback - 0.5 * safeIndex) * 2) / 2;
    }
    return fallback;
  }

  const repsToFailure = percent1RM >= 100 ? 1 : Math.max(1, (100 / percent1RM - 1) * 30 + 1);
  const rawBase = repsToFailure - safeReps;
  const baseRir = Math.max(0, Math.min(4, rawBase));
  const drifted = Math.max(0, baseRir - 0.5 * safeIndex);
  return Math.round(drifted * 2) / 2;
}

export function estimateSession1RMFromSetRir(
  weight: number,
  reps: number,
  rir = 0,
  roundingIncrement?: number,
): number | null {
  if (!Number.isFinite(weight) || weight <= 0 || !Number.isFinite(reps) || reps < 1) {
    return null;
  }
  const effectiveReps = Math.max(1, reps + Math.max(0, Number.isFinite(rir) ? rir : 0));
  const raw = effectiveReps <= 1 ? weight : weight * (1 + effectiveReps / 30);
  if (roundingIncrement && Number.isFinite(roundingIncrement) && roundingIncrement > 0) {
    return Math.round(raw / roundingIncrement) * roundingIncrement;
  }
  return Number(raw.toFixed(2));
}

export function repRirWeight(rir: number): number {
  const clamped = Math.max(0, rir);
  const low = Math.floor(clamped);
  const high = Math.ceil(clamped);
  const weightAtInt = (r: number): number => {
    if (r <= 0) return 1.4;
    if (r === 1) return 1.1;
    if (r === 2) return 0.85;
    if (r === 3) return 0.65;
    if (r === 4) return 0.45;
    return 0.25;
  };
  if (low === high) return weightAtInt(low);
  const frac = clamped - low;
  return weightAtInt(low) * (1 - frac) + weightAtInt(high) * frac;
}

export function cumulativeRepEffort(reps: number, rirEnd = 4): number {
  const n = Math.max(0, Math.round(reps));
  if (n <= 0) return 0;
  const clampedRirEnd = Math.max(0, rirEnd);
  let total = 0;
  for (let k = 0; k < n; k++) {
    total += repRirWeight(clampedRirEnd + k);
  }
  return Number(total.toFixed(6));
}

export function restDensityFactor(restMinutes = 1.5): number {
  const dt = Math.max(0, restMinutes);
  return 1 + 1.0 / (dt + 0.5);
}

export function calcSetNeuromuscularStress(set: SetLoadInput): number {
  if (set.isPrep || set.effortMode === "MP" || set.eTier <= 0 || set.reps <= 0) return 0;
  const u = set.isUnilateral ? (set.unilateralEa === false ? 0.85 : 1.7) : 1.0;
  const r =
    set.percent1RM !== null && set.percent1RM !== undefined
      ? Math.max(0, set.percent1RM)
      : Math.max(0, set.baseIntensity ?? baseIntensityForEffort(set.effortMode));
  const bw = set.athleteBodyweight && set.athleteBodyweight > 0 ? set.athleteBodyweight : null;
  const implementCount = set.implementCount === 2 ? 2 : 1;
  const wExt = implementCount * Math.max(0, set.externalLoad ?? 0);

  let iEff = 0;
  let cEff = 0;

  if (set.effortMode === "ME") {
    iEff = Math.pow(r, 3);
    cEff = cumulativeRepEffort(set.reps, set.rirEnd ?? 3);
  } else if (set.effortMode === "RE") {
    iEff = Math.pow(r, 3);
    const effectiveRir = set.rirEnd ?? 5;
    cEff = effectiveRir < 3 ? cumulativeRepEffort(set.reps, effectiveRir) : 0.25 * set.reps;
  } else {
    const hasExplicitPercent =
      set.percent1RM !== null && set.percent1RM !== undefined && set.percent1RM > 0;
    const subType: DeSubType = set.deSubType ?? (hasExplicitPercent ? "DE_loaded" : "DE_plyo");
    if (subType === "DE_loaded") {
      iEff = Math.max(Math.pow(r, 3), 0.7 * Math.pow(r, 1.5)) * 1.35;
      cEff = 0.65 * set.reps;
    } else if (subType === "DE_plyo") {
      const pBase = set.plyoRating ?? 0.42;
      const rSys = bw ? 1 + wExt / bw : 1 + (wExt > 0 ? 0.15 : 0);
      iEff = Math.pow(pBase * rSys, 1.8);
      cEff = 0.65 * set.reps;
    } else {
      const pThrow = set.plyoRating ?? 0.42;
      const throwScale = bw ? 1 + 0.5 * (wExt / bw) : 1;
      iEff = Math.pow(pThrow * throwScale, 1.8);
      cEff = 0.65 * set.reps;
    }
  }

  return set.eTier * u * iEff * cEff;
}

export function calcSetMetabolicStress(set: SetLoadInput): number {
  if (set.isPrep || set.effortMode === "MP") {
    const durationMinutes =
      set.durationMinutes !== undefined && Number.isFinite(set.durationMinutes)
        ? Math.max(0, set.durationMinutes)
        : set.workSeconds !== undefined && set.workSeconds > 0
          ? set.workSeconds / 60
          : set.reps > 0
            ? Math.max(0.25, set.reps * 0.05)
            : 0;
    return 0.25 * durationMinutes;
  }
  if (set.reps <= 0) return 0;
  const sideMultiplier = set.isUnilateral && set.unilateralEa !== false ? 2 : 1;
  const repMultiplier =
    set.repMultiplier !== undefined && Number.isFinite(set.repMultiplier) && set.repMultiplier > 0
      ? set.repMultiplier
      : 1;
  const nTotal = set.reps * sideMultiplier * repMultiplier;
  const r =
    set.percent1RM !== null && set.percent1RM !== undefined
      ? Math.max(0, set.percent1RM)
      : Math.max(0, set.baseIntensity ?? baseIntensityForEffort(set.effortMode));
  const fRest = restDensityFactor(set.restMinutes ?? 1.5);
  return set.mTier * nTotal * (0.5 + 0.5 * r) * fRest;
}

/**
 * Calibrated v2 absolute Mechanical Stress:
 * S_mech = F_struct * n_total * (W_sys / W_ref)^1.25
 * where W_sys = (implement_count * W_ext) + f_BW * BW and W_ref = 200 lb (90 kg).
 */
export function calcSetMechanicalStress(set: SetLoadInput): number {
  const isMpOrPrep = set.isPrep || set.effortMode === "MP";
  const implementCount = set.implementCount === 2 ? 2 : 1;
  const wExt = implementCount * Math.max(0, set.externalLoad ?? 0);
  const sideMultiplier = set.isUnilateral && set.unilateralEa !== false ? 2 : 1;
  const repMultiplier =
    set.repMultiplier !== undefined && Number.isFinite(set.repMultiplier) && set.repMultiplier > 0
      ? set.repMultiplier
      : 1;
  const nTotal = set.reps * sideMultiplier * repMultiplier;
  const wRef = set.weightUnit === "kg" ? 90 : 200;

  if (isMpOrPrep) {
    // Unloaded Movement Prep stays strictly 0; loaded MP applies a light F_struct calculation.
    if (wExt <= 0 || set.reps <= 0) return 0;
    const lightFStruct =
      set.fStruct !== undefined && Number.isFinite(set.fStruct) && set.fStruct > 0
        ? Math.min(set.fStruct, 0.5)
        : MP_LIGHT_F_STRUCT;
    return lightFStruct * nTotal * Math.pow(wExt / wRef, 1.25);
  }

  const fStruct =
    set.fStruct !== undefined && Number.isFinite(set.fStruct) ? set.fStruct : set.eTier;
  if (fStruct <= 0 || set.reps <= 0) return 0;
  const fBw = Math.max(0, set.bodyweightFactor ?? 0);
  const bw = set.athleteBodyweight && set.athleteBodyweight > 0 ? set.athleteBodyweight : 0;
  const wSys = wExt + fBw * bw;
  if (wSys <= 0) return 0;
  return fStruct * nTotal * Math.pow(wSys / wRef, 1.25);
}

export const CALIBRATED_V2_CONSTANTS = {
  normalizers: {
    met: 180,
    neuro: 20,
    mech: 100,
  },
  fatigueTauDays: {
    met: 1.2,
    neuro: 3.5,
    mech: 6.0,
  },
  fitnessTauDays: {
    met: 42,
    neuro: 28,
    mech: 84,
  },
  weights: {
    mech: 0.4,
    neuro: 0.35,
    met: 0.25,
  },
} as const;

export function calcSessionFatigueIndex(
  rawMechStress: number,
  rawMetStress: number,
  rawNeuroStress = 0,
  refMech: number = CALIBRATED_V2_CONSTANTS.normalizers.mech,
  refMet: number = CALIBRATED_V2_CONSTANTS.normalizers.met,
  refNeuro: number = CALIBRATED_V2_CONSTANTS.normalizers.neuro,
): { normMech: number; normMet: number; normNeuro: number; fatigueIndex: number } {
  const safeVal = (v: number) => (Number.isFinite(v) && v > 0 ? v : 0);
  const safeDiv = (num: number, den: number) =>
    Number.isFinite(den) && den > 0 ? safeVal(num) / den : 0;
  const normMech = safeDiv(rawMechStress, refMech);
  const normMet = safeDiv(rawMetStress, refMet);
  const normNeuro = safeDiv(rawNeuroStress, refNeuro);
  const fatigueIndex =
    100 *
    (CALIBRATED_V2_CONSTANTS.weights.mech * normMech +
      CALIBRATED_V2_CONSTANTS.weights.neuro * normNeuro +
      CALIBRATED_V2_CONSTANTS.weights.met * normMet);
  return { normMech, normMet, normNeuro, fatigueIndex };
}

export interface DatedNormalizedLoad {
  dayIndex: number;
  normMech: number;
  normMet: number;
  normNeuro?: number;
}

/**
 * Calibrated v2 staggered acute residual fatigue decay:
 * - Metabolic: tau = 1.2 days
 * - Neuromuscular: tau = 3.5 days
 * - Mechanical: tau = 6.0 days
 */
export function calcStaggeredFatigueOnDay(
  sessions: DatedNormalizedLoad[],
  targetDay: number,
  tauMech = 6.0,
  tauMet = 1.2,
  tauNeuro = 3.5,
): { rMech: number; rMet: number; rNeuro: number; dailyFatigueIndex: number } {
  let rMech = 0;
  let rMet = 0;
  let rNeuro = 0;

  for (const s of sessions) {
    if (s.dayIndex <= targetDay) {
      const dt = targetDay - s.dayIndex;
      rMech += s.normMech * Math.exp(-dt / tauMech);
      rMet += s.normMet * Math.exp(-dt / tauMet);
      rNeuro += (s.normNeuro ?? 0) * Math.exp(-dt / tauNeuro);
    }
  }

  const dailyFatigueIndex = 100 * (0.4 * rMech + 0.35 * rNeuro + 0.25 * rMet);
  return { rMech, rMet, rNeuro, dailyFatigueIndex };
}

// --- Three-Pillar Six-Stream PMC (Fitness / Fatigue / Form & Adaptive Zones) ---

export interface DailyLoadInput {
  date: string; // e.g. "2026-11-28"
  dayIndex: number;
  normMech: number;
  normMet: number;
  normNeuro?: number;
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

export interface ThreeStressPmcPoint {
  date: string;
  dayIndex: number;
  isProjected: boolean;
  mechanical: TrackPmcPoint;
  neuromuscular: TrackPmcPoint;
  metabolic: TrackPmcPoint;
}

export type DualPmcPoint = ThreeStressPmcPoint;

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
  // Mechanical track: 84-day structural fitness + 6.0-day fatigue decay
  mechFitnessTauDays?: number; // default 84 days
  mechFatigueTauDays?: number; // default 6.0 days
  mechToleranceMultiplier?: number; // default 1.0
  initialMechFitness?: number; // default 0

  // Neuromuscular track: 28-day neural fitness + 3.5-day fatigue decay
  neuroFitnessTauDays?: number; // default 28 days
  neuroFatigueTauDays?: number; // default 3.5 days
  neuroToleranceMultiplier?: number; // default 1.0
  initialNeuroFitness?: number; // default 0

  // Metabolic track: 42-day fitness + 1.2-day fatigue decay
  metFitnessTauDays?: number; // default 42 days
  metFatigueTauDays?: number; // default 1.2 days
  metToleranceMultiplier?: number; // default 1.0
  initialMetFitness?: number; // default 0

  zoneThresholds?: Partial<FormZoneThresholds>;
}

export function classifyFormZone(
  form: number,
  thresholds: FormZoneThresholds = DEFAULT_FORM_ZONE_THRESHOLDS,
): FormZone {
  if (form >= thresholds.freshThreshold) return "fresh_recovery";
  if (form >= thresholds.lowStressAdaptiveFloor) return "low_stress_adaptive";
  if (form >= thresholds.highStressAdaptiveFloor) return "high_stress_adaptive";
  return "high_structural_load";
}

export function buildThreeStressPmcSeries(
  dailyInputs: DailyLoadInput[],
  config: PmcConfig = {},
): ThreeStressPmcPoint[] {
  const safePositive = (val: number | undefined, fallback: number) =>
    val !== undefined && Number.isFinite(val) && val > 0 ? val : fallback;
  const safeNum = (val: number | undefined, fallback = 0) =>
    val !== undefined && Number.isFinite(val) ? val : fallback;

  const mechFitTau = safePositive(
    config.mechFitnessTauDays,
    CALIBRATED_V2_CONSTANTS.fitnessTauDays.mech,
  );
  const mechFatTau = safePositive(
    config.mechFatigueTauDays,
    CALIBRATED_V2_CONSTANTS.fatigueTauDays.mech,
  );
  const mechTol = safePositive(config.mechToleranceMultiplier, 1.0);

  const neuroFitTau = safePositive(
    config.neuroFitnessTauDays,
    CALIBRATED_V2_CONSTANTS.fitnessTauDays.neuro,
  );
  const neuroFatTau = safePositive(
    config.neuroFatigueTauDays,
    CALIBRATED_V2_CONSTANTS.fatigueTauDays.neuro,
  );
  const neuroTol = safePositive(config.neuroToleranceMultiplier, 1.0);

  const metFitTau = safePositive(
    config.metFitnessTauDays,
    CALIBRATED_V2_CONSTANTS.fitnessTauDays.met,
  );
  const metFatTau = safePositive(
    config.metFatigueTauDays,
    CALIBRATED_V2_CONSTANTS.fatigueTauDays.met,
  );
  const metTol = safePositive(config.metToleranceMultiplier, 1.0);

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

  let mechFitness = safeNum(config.initialMechFitness);
  let mechFatigue = safeNum(config.initialMechFitness);
  let neuroFitness = safeNum(config.initialNeuroFitness);
  let neuroFatigue = safeNum(config.initialNeuroFitness);
  let metFitness = safeNum(config.initialMetFitness);
  let metFatigue = safeNum(config.initialMetFitness);

  const mechFitAlpha = 1 - Math.exp(-1 / mechFitTau);
  const mechFatAlpha = 1 - Math.exp(-1 / mechFatTau);
  const neuroFitAlpha = 1 - Math.exp(-1 / neuroFitTau);
  const neuroFatAlpha = 1 - Math.exp(-1 / neuroFatTau);
  const metFitAlpha = 1 - Math.exp(-1 / metFitTau);
  const metFatAlpha = 1 - Math.exp(-1 / metFatTau);

  const series: ThreeStressPmcPoint[] = [];

  for (let d = startDay; d <= endDay; d++) {
    const entry = byDay.get(d);

    const mechLoad = Math.max(0, safeNum(entry?.normMech)) / mechTol;
    const neuroLoad = Math.max(0, safeNum(entry?.normNeuro)) / neuroTol;
    const metLoad = Math.max(0, safeNum(entry?.normMet)) / metTol;

    mechFitness = mechFitness + mechFitAlpha * (mechLoad - mechFitness);
    mechFatigue = mechFatigue + mechFatAlpha * (mechLoad - mechFatigue);
    const mechForm = mechFitness - mechFatigue;
    const mechZone = classifyFormZone(mechForm, thresholds);

    neuroFitness = neuroFitness + neuroFitAlpha * (neuroLoad - neuroFitness);
    neuroFatigue = neuroFatigue + neuroFatAlpha * (neuroLoad - neuroFatigue);
    const neuroForm = neuroFitness - neuroFatigue;
    const neuroZone = classifyFormZone(neuroForm, thresholds);

    metFitness = metFitness + metFitAlpha * (metLoad - metFitness);
    metFatigue = metFatigue + metFatAlpha * (metLoad - metFatigue);
    const metForm = metFitness - metFatigue;
    const metZone = classifyFormZone(metForm, thresholds);

    const dateStr =
      entry?.date ??
      new Date(Date.parse(first.date) + (d - startDay) * 86400000).toISOString().slice(0, 10);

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
      neuromuscular: {
        date: dateStr,
        dayIndex: d,
        fitness: Number(neuroFitness.toFixed(3)),
        fatigue: Number(neuroFatigue.toFixed(3)),
        form: Number(neuroForm.toFixed(3)),
        zone: neuroZone,
        zoneLabel: FORM_ZONE_METADATA[neuroZone].label,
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

export const buildDualStressPmcSeries = buildThreeStressPmcSeries;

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
      (d) => d >= windowStart && d <= params.currentDayIndex,
    ),
  );

  const activeDaysInWindow = uniqueDaysInWindow.size;
  const avgDaysPerWeek = activeDaysInWindow / (windowDays / 7);
  const meetsConsistencyGate = activeDaysInWindow > 0 && avgDaysPerWeek > minDaysPerWeek;

  const isCoachOverridden =
    params.coachAthleteToggleOverride !== undefined && params.coachAthleteToggleOverride !== null;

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
  visibility: MechanicalVisibilityState,
): boolean {
  return role === "coach" ? visibility.visibleToCoach : visibility.visibleToAthlete;
}

/**
 * Returns the next boolean override value when a coach clicks the
 * "Show Mechanical Graph to Athlete" toggle in the UI.
 */
export function toggleAthleteMechanicalGraph(
  currentOverride: boolean | null | undefined,
  meetsConsistencyGate: boolean,
): boolean {
  const currentlyShownToAthlete =
    currentOverride !== undefined && currentOverride !== null
      ? currentOverride
      : meetsConsistencyGate;
  return !currentlyShownToAthlete;
}

// --- Exercise Classifier & Workout Text Parser ---

function inferBodyweightFactor(cleanName: string): number {
  if (/\b(pull[- ]up|chin[- ]up|dip|push[- ]up|jump|bound|hop)\b/i.test(cleanName)) {
    return 1.0;
  }
  if (/\b(squat|lunge|split squat|step[- ]up|rfess|bss)\b/i.test(cleanName)) {
    return 0.88;
  }
  if (/\b(deadlift|rdl|romanian)\b/i.test(cleanName)) {
    return 0.85;
  }
  if (/\b(plank|wall sit)\b/i.test(cleanName)) {
    return 0.5;
  }
  return 0;
}

function inferImplementCount(cleanName: string): 1 | 2 {
  const usesDual = /\b(db|dumbbell|kettlebell|kb)s?\b/i.test(cleanName);
  const isSingle =
    /\b(sa|1[- ]arm|single[- ]arm|one[- ]arm|goblet|suitcase|3[- ]pt|3[- ]point|single[- ]leg|sl|landmine)\b/i.test(
      cleanName,
    );
  return usesDual && !isSingle ? 2 : 1;
}

export function inferExerciseMetadata(
  rawName: string,
  library: ExerciseMetadata[] = [],
): ExerciseMetadata {
  const clean = rawName.trim().toLowerCase();
  const matched = library.find((ex) => ex.name.trim().toLowerCase() === clean);
  if (matched) return matched;

  const isUnilateral =
    /\b(ea|each|single[- ]leg|single[- ]arm|sl|sa|1[- ]arm|1[- ]leg|one[- ]arm|one[- ]leg|3[- ]pt|3[- ]point|split squat|lunge|step[- ]up|sidelying|chop|pallof|windmill|suitcase|half[- ]kneeling|hip flexor stretch)\b/i.test(
      clean,
    );
  const repMultiplier = /\b3[- ]way\b/i.test(clean) ? 3 : /\b2[- ]way\b/i.test(clean) ? 2 : 1;
  const implementCount = inferImplementCount(clean);
  const bodyweightFactor = inferBodyweightFactor(clean);

  if (
    /\b(stretch|mobility|warm[- ]?up|warmup|movement prep|windmill|foam roll|cat[- ]cow|world'?s greatest|band pull[- ]apart|activation|breathing|hip circle|arm circle|leg swing|scorpions?|90\/90|inchworm|spiderman|thoracic)\b/i.test(
      clean,
    )
  ) {
    return {
      name: rawName.trim(),
      eTier: 0,
      mTier: 0.25,
      isUnilateral,
      implementCount,
      bodyweightFactor: 0,
      defaultEffortMode: "MP",
      isPrep: true,
    };
  }
  if (/\b(jump|bound|bounding|hop|plyo|skip)\b/i.test(clean)) {
    const plyoRating = /\b(pogo|ankle hop|line hop|skip|calf hop|snap down)\b/i.test(clean)
      ? 0.32
      : /\b(depth jump|drop jump|hurdle hop|tuck jump|broad jump|bound|bounding)\b/i.test(clean)
        ? 0.52
        : 0.42;
    return {
      name: rawName.trim(),
      eTier: 1.2,
      mTier: 1.0,
      isUnilateral,
      implementCount,
      bodyweightFactor: 1.0,
      defaultEffortMode: "DE",
      deSubType: "DE_plyo",
      defaultPlyoRating: plyoRating,
    };
  }
  if (/\b(throw|slam|toss|ballistic|shot put)\b/i.test(clean)) {
    return {
      name: rawName.trim(),
      eTier: 0.85,
      mTier: 1.0,
      isUnilateral,
      implementCount,
      bodyweightFactor: 0,
      defaultEffortMode: "DE",
      deSubType: "DE_ballistic",
      defaultPlyoRating: 0.42,
    };
  }
  if (/\b(squat|deadlift|rdl|romanian|good morning|clean|snatch|thruster)\b/i.test(clean)) {
    if (/\b(split squat)\b/i.test(clean)) {
      return {
        name: rawName.trim(),
        eTier: 1.2,
        mTier: 1.2,
        isUnilateral: true,
        implementCount,
        bodyweightFactor: 0.88,
        defaultEffortMode: "RE",
      };
    }
    return {
      name: rawName.trim(),
      eTier: isUnilateral ? 1.2 : 1.4,
      mTier: isUnilateral ? 1.2 : 1.35,
      isUnilateral,
      implementCount,
      bodyweightFactor,
      defaultEffortMode: /\b(clean|snatch)\b/i.test(clean) ? "DE" : "ME",
      deSubType: /\b(clean|snatch)\b/i.test(clean) ? "DE_loaded" : null,
    };
  }
  if (/\b(lunge|split squat|step[- ]up|rfess|bss)\b/i.test(clean)) {
    return {
      name: rawName.trim(),
      eTier: 1.2,
      mTier: 1.2,
      isUnilateral: true,
      implementCount,
      bodyweightFactor: 0.88,
      defaultEffortMode: "RE",
    };
  }
  if (
    /\b(bench|incline|decline|pulldown|lat pull|chest[- ]supported|machine|3[- ]point|3[- ]pt|cable row|seated row)\b/i.test(
      clean,
    )
  ) {
    return {
      name: rawName.trim(),
      eTier: 0.85,
      mTier: 1.0,
      isUnilateral,
      implementCount,
      bodyweightFactor,
      defaultEffortMode: "ME",
    };
  }
  if (/\b(press|pull[- ]up|chin[- ]up|row|push[- ]up|dip|ohp)\b/i.test(clean)) {
    return {
      name: rawName.trim(),
      eTier: 1.0,
      mTier: 1.0,
      isUnilateral,
      implementCount,
      bodyweightFactor,
      defaultEffortMode: "ME",
    };
  }
  if (
    /\b(leg curl|leg extension|calf|hamstring curl|quad extension|glute bridge|hip thrust|adductor|abductor)\b/i.test(
      clean,
    )
  ) {
    return {
      name: rawName.trim(),
      eTier: 0.6,
      mTier: 0.65,
      isUnilateral,
      implementCount,
      bodyweightFactor,
      defaultEffortMode: "RE",
    };
  }
  if (
    /\b(plank|pallof|crunch|ab|carry|core|dead bug|bird dog|chop|woodchop|russian twist|sit[- ]up|leg raise)\b/i.test(
      clean,
    )
  ) {
    return {
      name: rawName.trim(),
      eTier: 0.4,
      mTier: 0.2,
      isUnilateral,
      implementCount,
      bodyweightFactor,
      defaultEffortMode: "RE",
    };
  }
  return {
    name: rawName.trim(),
    eTier: 0.45,
    mTier: 0.45,
    isUnilateral,
    implementCount,
    repMultiplier,
    bodyweightFactor,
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
  } = {},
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
      if (tok === "ME" || tok === "RE" || tok === "DE" || tok === "MP") effortMode = tok;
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
  const explicitRirEnd = rirMatch ? parseInt(rirMatch[1] ?? "0", 10) : null;

  const restMatch = scheme.match(/rest\s*(\d+(?:\.\d+)?)\s*(m|min|s|sec)?/i);
  let restMinutes =
    effortMode === "ME" ? 2.0 : effortMode === "DE" ? 1.5 : effortMode === "MP" ? 0.25 : 1.0;
  if (restMatch) {
    const val = parseFloat(restMatch[1] ?? "0");
    const unit = (restMatch[2] || "m").toLowerCase();
    restMinutes = unit.startsWith("s") ? val / 60 : val;
  }

  const maxes = Object.fromEntries(
    Object.entries(options.oneRmMap ?? {}).filter(
      (entry): entry is [string, number] => typeof entry[1] === "number",
    ),
  );
  const stored1RM = exerciseMax(maxes, exerciseName) ?? null;
  const prescribedWeight =
    percent1RM !== null && stored1RM && stored1RM > 0
      ? roundToIncrement(stored1RM * percent1RM, options.roundingIncrement ?? 5)
      : null;

  const effectivePercent = percent1RM ?? null;

  return Array.from({ length: setsCount }, (_, idx) => {
    const rirEnd =
      explicitRirEnd !== null
        ? explicitRirEnd
        : estimateSetRirWithDrift({
            percent1RM: effectivePercent !== null ? effectivePercent * 100 : null,
            reps,
            effortMode,
            setIndex: idx,
          });
    return {
      exerciseName,
      effortMode,
      ...(deSubType !== undefined ? { deSubType } : {}),
      eTier: meta.eTier,
      ...(meta.fStruct !== undefined ? { fStruct: meta.fStruct } : {}),
      mTier: meta.mTier,
      isUnilateral,
      implementCount: meta.implementCount,
      repMultiplier: meta.repMultiplier ?? 1,
      bodyweightFactor: meta.bodyweightFactor,
      ...(meta.isPrep ? { isPrep: true } : {}),
      reps,
      percent1RM: effectivePercent,
      prescribedWeight,
      ...(externalLoad !== undefined ? { externalLoad } : {}),
      ...(options.athleteBodyweight !== undefined
        ? { athleteBodyweight: options.athleteBodyweight }
        : {}),
      ...(plyoRating !== undefined ? { plyoRating } : {}),
      rirEnd,
      restMinutes,
    };
  });
}
