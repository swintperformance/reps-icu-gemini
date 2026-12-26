type EffortMode = "ME" | "RE" | "DE" | "MP";
type DeSubType = "DE_loaded" | "DE_plyo" | "DE_ballistic";

export const EXERCISE_CATEGORIES = [
  "Strength",
  "Power/Plyo",
  "Core",
  "Mobility/Isometric",
] as const;

export type ExerciseCategory = (typeof EXERCISE_CATEGORIES)[number];

export const EXERCISE_CATALOG_VERSION = "v7";

export const V7_EXERCISE_CATEGORIES = [
  "Warm-Up - Soft Tissue",
  "Warm-Up - Dynamic",
  "Warm-Up - Shoulder",
  "Mobility - Stretching",
  "Mobility - Thoracic",
  "Mobility - Core/Hip",
  "Core - Lateral",
  "Core - Anterior",
  "Core - Stability",
] as const;

export type V7ExerciseCategory = (typeof V7_EXERCISE_CATEGORIES)[number];

export const DEFAULT_EFFORT_OPTIONS = [
  "Max Effort (ME)",
  "Repetition Effort (RE)",
  "Dynamic Effort (DE)",
  "Movement Prep (MP)",
  "Isometric / Mobility",
] as const;

export type DefaultEffortLabel = (typeof DEFAULT_EFFORT_OPTIONS)[number];

export const EXERCISE_LOAD_BASIS_OPTIONS = ["1rm", "external_only", "time_only"] as const;

export type ExerciseLoadBasis = (typeof EXERCISE_LOAD_BASIS_OPTIONS)[number];

export const COACH_EXERCISE_ATTRIBUTE_TOKENS = [
  "interval",
  "pct_1rm",
  "weight",
  "reps",
  "distance_or_time",
  "rest",
] as const;

export type CoachExerciseAttributeToken = (typeof COACH_EXERCISE_ATTRIBUTE_TOKENS)[number];

export const COACH_EXERCISE_ATTRIBUTE_LABELS: Record<CoachExerciseAttributeToken, string> = {
  interval: "Interval",
  pct_1rm: "%1RM",
  weight: "Weight",
  reps: "Reps",
  distance_or_time: "Distance / Time",
  rest: "Rest",
};

export interface CoachExerciseDefault {
  coach_id: string;
  exercise_id: string;
  default_attributes: CoachExerciseAttributeToken[];
}

const COACH_ATTR_TOKEN_SET = new Set<string>(COACH_EXERCISE_ATTRIBUTE_TOKENS);

export function normalizeCoachAttributeTokens(raw: unknown): CoachExerciseAttributeToken[] | null {
  if (!Array.isArray(raw)) return null;
  const seen = new Set<CoachExerciseAttributeToken>();
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const token = item.trim().toLowerCase();
    if (COACH_ATTR_TOKEN_SET.has(token)) {
      seen.add(token as CoachExerciseAttributeToken);
    }
  }
  if (seen.size === 0) return null;
  return COACH_EXERCISE_ATTRIBUTE_TOKENS.filter((token) => seen.has(token));
}

export function deriveBankFallbackAttributes(
  exercise: Pick<
    Exercise,
    "defaultEffort" | "loadBasis" | "requiresWeight" | "defaultLoadType" | "defaultTrackingMode"
  >,
): CoachExerciseAttributeToken[] {
  const { effortMode } = effortLabelToMode(exercise.defaultEffort);
  if (
    effortMode === "MP" ||
    exercise.defaultTrackingMode?.trim().toLowerCase() === "interval"
  ) {
    return ["interval"];
  }
  if (exercise.loadBasis === "1rm") return ["pct_1rm", "reps"];
  if (exercise.loadBasis === "time_only" || exercise.defaultEffort === "Isometric / Mobility") {
    return ["distance_or_time"];
  }
  const rawLoadType = exercise.defaultLoadType?.trim().toLowerCase();
  if (
    exercise.requiresWeight === true ||
    (exercise.requiresWeight !== false && exercise.loadBasis === "external_only") ||
    (rawLoadType && rawLoadType !== "none")
  ) {
    return ["weight", "reps"];
  }
  return ["reps"];
}

export function resolveEffectiveDefaultAttributes(
  exercise: Pick<
    Exercise,
    | "defaultAttributes"
    | "defaultEffort"
    | "loadBasis"
    | "requiresWeight"
    | "defaultLoadType"
    | "defaultTrackingMode"
  >,
  coachOverride?: { default_attributes?: CoachExerciseAttributeToken[] | null } | CoachExerciseAttributeToken[] | null,
): CoachExerciseAttributeToken[] {
  const overrideRaw = Array.isArray(coachOverride)
    ? coachOverride
    : coachOverride?.default_attributes;
  const normalizedOverride = normalizeCoachAttributeTokens(overrideRaw);
  if (normalizedOverride) return normalizedOverride;

  const normalizedBank = normalizeCoachAttributeTokens(exercise.defaultAttributes);
  if (normalizedBank) return normalizedBank;

  return deriveBankFallbackAttributes(exercise);
}

type BuilderAttributeToken =
  | "percent"
  | "weight"
  | "reps"
  | "time"
  | "interval"
  | "restInterval"
  | "rir";

export function coachTokensToBuilderAttrs(
  tokens: readonly CoachExerciseAttributeToken[],
): BuilderAttributeToken[] {
  const mapped: BuilderAttributeToken[] = [];
  for (const token of tokens) {
    if (token === "pct_1rm") mapped.push("percent");
    else if (token === "weight") mapped.push("weight");
    else if (token === "reps") mapped.push("reps");
    else if (token === "distance_or_time") mapped.push("time");
    else if (token === "interval") mapped.push("interval");
    else if (token === "rest") mapped.push("restInterval");
  }
  const order: BuilderAttributeToken[] = [
    "percent",
    "weight",
    "reps",
    "time",
    "interval",
    "restInterval",
    "rir",
  ];
  const unique = new Set(mapped);
  return order.filter((k) => unique.has(k));
}

export function builderAttrsToCoachTokens(
  attrs: readonly BuilderAttributeToken[],
): CoachExerciseAttributeToken[] {
  const mapped: CoachExerciseAttributeToken[] = [];
  for (const attr of attrs) {
    if (attr === "percent") mapped.push("pct_1rm");
    else if (attr === "weight") mapped.push("weight");
    else if (attr === "reps") mapped.push("reps");
    else if (attr === "time") mapped.push("distance_or_time");
    else if (attr === "interval") mapped.push("interval");
    else if (attr === "restInterval") mapped.push("rest");
  }
  return normalizeCoachAttributeTokens(mapped) ?? [];
}


export type Exercise = {
  id: string;
  coachId?: string | null;
  name: string;
  category: ExerciseCategory;
  subCategory?: string | null;
  catalogVersion?: string | null;
  isStock: boolean;
  videoUrl?: string;
  youtubeUrl?: string;
  previewGifUrl?: string;
  gifUrl?: string;
  description?: string;
  defaultEffort: DefaultEffortLabel;
  loadBasis: ExerciseLoadBasis;
  requiresWeight?: boolean;
  defaultLoadType?: string | null;
  defaultTrackingMode?: string | null;
  defaultReps?: string | null;
  defaultRestSeconds?: number | null;
  defaultWorkSeconds?: number | null;
  defaultIntervalSeconds?: number | null;
  implementCount: 1 | 2;
  repMultiplier?: number;
  baseIntensity?: number | null;
  eTier: number;
  fStruct?: number | undefined;
  mTier: number;
  isUnilateral: boolean;
  plyoRating: number | null;
  bodyweightFactor: number;
  deSubType?: DeSubType | null;
  defaultAttributes?: CoachExerciseAttributeToken[] | null;
};

export type ExerciseTierPreset = {
  id: string;
  label: string;
  eTier: number;
  mTier: number;
  plyoRating: number | null;
  bodyweightFactor: number;
  deSubType?: DeSubType | null;
};

export const EXERCISE_TIER_PRESETS: ExerciseTierPreset[] = [
  {
    id: "lower-bi-compound",
    label: "Lower Bilateral Compound (E 1.40 / M 1.35)",
    eTier: 1.4,
    mTier: 1.35,
    plyoRating: null,
    bodyweightFactor: 0.85,
  },
  {
    id: "lower-uni-compound",
    label: "Lower Unilateral / Split (E 1.20 / M 1.20)",
    eTier: 1.2,
    mTier: 1.2,
    plyoRating: null,
    bodyweightFactor: 0.85,
  },
  {
    id: "upper-unsupported",
    label: "Upper Unsupported Compound (E 1.00 / M 1.00)",
    eTier: 1.0,
    mTier: 1.0,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "upper-supported",
    label: "Upper Supported / Bench / Row (E 0.85 / M 1.00)",
    eTier: 0.85,
    mTier: 1.0,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "lower-isolation",
    label: "Lower Isolation (E 0.60 / M 0.65)",
    eTier: 0.6,
    mTier: 0.65,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "upper-isolation",
    label: "Upper Isolation (E 0.45 / M 0.45)",
    eTier: 0.45,
    mTier: 0.45,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "core-trunk",
    label: "Core / Trunk (E 0.40 / M 0.20)",
    eTier: 0.4,
    mTier: 0.2,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "plyo-jump",
    label: "Plyometric / Jump (E 1.20 / M 1.00 · p 0.38)",
    eTier: 1.2,
    mTier: 1.0,
    plyoRating: 0.38,
    bodyweightFactor: 1.0,
    deSubType: "DE_plyo",
  },
  {
    id: "ballistic-throw",
    label: "Ballistic / Med Ball (E 0.85 / M 1.00 · p 0.38)",
    eTier: 0.85,
    mTier: 1.0,
    plyoRating: 0.38,
    bodyweightFactor: 0,
    deSubType: "DE_ballistic",
  },
  {
    id: "mobility-iso",
    label: "Mobility / Isometric Hold (E 0.00 / M 0.25)",
    eTier: 0,
    mTier: 0.25,
    plyoRating: null,
    bodyweightFactor: 0,
  },
];

export const LEGACY_EXERCISE_LIBRARY_STORAGE_KEYS = ["reps_icu_exercise_library_v1"] as const;
export const EXERCISE_LIBRARY_STORAGE_KEY = "reps_icu_exercise_library_v7";

export type PersistedExerciseLibrary = {
  stockOverrides: Record<string, Exercise>;
  customExercises: Exercise[];
};

const EXERCISE_ALIASES: Record<string, string> = {
  rdl: "romanian deadlift",
  "barbell rdl": "romanian deadlift",
  "bb rdl": "romanian deadlift",
  "barbell romanian deadlift": "romanian deadlift",
  "bb romanian deadlift": "romanian deadlift",
  "romanian dead lift": "romanian deadlift",
  "single leg romanian deadlift": "single leg rdl",
  "single leg romanian dead lift": "single leg rdl",
  "sl rdl": "single leg rdl",
  "sl romanian deadlift": "single leg rdl",
  "split squat": "bulgarian split squat",
  "split squats": "bulgarian split squat",
  "bulgarian split squats": "bulgarian split squat",
  bss: "bulgarian split squat",
  rfess: "bulgarian split squat",
  "rear foot elevated split squat": "bulgarian split squat",
  "barbell back squat": "back squat",
  "bb back squat": "back squat",
  "back squats": "back squat",
  "barbell bench press": "bench press",
  "bb bench press": "bench press",
  bench: "bench press",
  "barbell deadlift": "deadlift",
  "bb deadlift": "deadlift",
  "conventional deadlift": "deadlift",
  ohp: "overhead press",
  "shoulder press": "overhead press",
  "strict press": "overhead press",
  "military press": "overhead press",
  "chin up": "pull up",
  pullup: "pull up",
  "pull ups": "pull up",
  "chin ups": "pull up",
  "mb slam": "med ball slam",
  "medball slam": "med ball slam",
};

export function normalizeExerciseLookupKey(name: string): string {
  const normalized = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  return EXERCISE_ALIASES[normalized] ?? normalized;
}

export function effortLabelToMode(defaultEffort: DefaultEffortLabel | string): {
  effortMode: EffortMode;
  isPrep: boolean;
} {
  const upper = defaultEffort.trim().toUpperCase();
  if (defaultEffort === "Max Effort (ME)" || upper === "ME") {
    return { effortMode: "ME", isPrep: false };
  }
  if (defaultEffort === "Dynamic Effort (DE)" || upper === "DE") {
    return { effortMode: "DE", isPrep: false };
  }
  if (
    defaultEffort === "Movement Prep (MP)" ||
    upper === "MP" ||
    /\bmovement\s*prep\b/i.test(defaultEffort) ||
    /\bMP\b/.test(defaultEffort)
  ) {
    return { effortMode: "MP", isPrep: true };
  }
  if (
    defaultEffort === "Isometric / Mobility" ||
    /\b(isometric|mobility|time|prep)\b/i.test(defaultEffort)
  ) {
    return { effortMode: "RE", isPrep: true };
  }
  return { effortMode: "RE", isPrep: false };
}

export function modeToDefaultEffort(mode: EffortMode, isPrep = false): DefaultEffortLabel {
  if (mode === "MP") return "Movement Prep (MP)";
  if (isPrep) return "Isometric / Mobility";
  if (mode === "ME") return "Max Effort (ME)";
  if (mode === "DE") return "Dynamic Effort (DE)";
  return "Repetition Effort (RE)";
}

export function compactEffortBadge(defaultEffort: DefaultEffortLabel | string): string {
  switch (defaultEffort) {
    case "Max Effort (ME)":
    case "ME":
      return "ME";
    case "Repetition Effort (RE)":
    case "RE":
      return "RE";
    case "Dynamic Effort (DE)":
    case "DE":
      return "DE";
    case "Movement Prep (MP)":
    case "MP":
      return "MP";
    case "Isometric / Mobility":
      return "Iso / Mob";
    default:
      return defaultEffort;
  }
}

/**
 * Returns true when an exercise must render a Weight column in builder, logger, and review tables:
 * requires_weight === true, OR default_load_type is present and not "none", OR explicit 1RM/weight exists.
 */
export function exerciseRequiresWeight(
  item?: {
    percent?: number | null;
    sets?: { weight?: number | null; externalUnit?: string | undefined }[];
  } | null,
  saved?: Pick<Exercise, "requiresWeight" | "defaultLoadType" | "loadBasis"> | null,
): boolean {
  if (saved?.requiresWeight === true) return true;
  const rawLoadType = saved?.defaultLoadType?.trim().toLowerCase();
  if (rawLoadType && rawLoadType !== "none") return true;
  if (
    saved?.requiresWeight !== false &&
    (saved?.loadBasis === "1rm" || saved?.loadBasis === "external_only")
  ) {
    return true;
  }
  if (item?.percent !== null && item?.percent !== undefined) return true;
  if (
    item?.sets?.some(
      (s) => (s.weight !== null && s.weight !== undefined) || s.externalUnit !== undefined,
    )
  ) {
    return true;
  }
  return false;
}

export function resolveDefaultMpWorkSeconds(
  saved?: Pick<Exercise, "defaultWorkSeconds"> | null,
  fallbackWork = 30,
): number {
  if (
    saved?.defaultWorkSeconds !== undefined &&
    saved.defaultWorkSeconds !== null &&
    Number.isFinite(saved.defaultWorkSeconds) &&
    saved.defaultWorkSeconds > 0
  ) {
    return Math.round(saved.defaultWorkSeconds);
  }
  return fallbackWork;
}

export function resolveDefaultMpIntervalSeconds(
  saved?: Pick<Exercise, "defaultIntervalSeconds" | "defaultWorkSeconds" | "defaultRestSeconds"> | null,
  fallbackWork = 30,
  fallbackRest = 15,
): number {
  if (
    saved?.defaultIntervalSeconds !== undefined &&
    saved.defaultIntervalSeconds !== null &&
    Number.isFinite(saved.defaultIntervalSeconds) &&
    saved.defaultIntervalSeconds > 0
  ) {
    return Math.round(saved.defaultIntervalSeconds);
  }
  const work = resolveDefaultMpWorkSeconds(saved, fallbackWork);
  const rest =
    saved?.defaultRestSeconds !== undefined &&
    saved.defaultRestSeconds !== null &&
    Number.isFinite(saved.defaultRestSeconds) &&
    saved.defaultRestSeconds >= 0
      ? Math.round(saved.defaultRestSeconds)
      : fallbackRest;
  return work + rest;
}

export function loadBasisLabel(loadBasis: ExerciseLoadBasis): string {
  switch (loadBasis) {
    case "1rm":
      return "% of 1RM";
    case "external_only":
      return "Weight / External";
    case "time_only":
      return "Time Only";
  }
}

export function inferImplementCountFromName(name: string): 1 | 2 {
  const lower = name.trim().toLowerCase();
  const usesDualImplements = /\b(db|dumbbell|kettlebell|kb)s?\b/i.test(lower);
  const singleImplementPattern =
    /\b(sa|1[- ]arm|single[- ]arm|one[- ]arm|goblet|suitcase|3[- ]pt|3[- ]point|single[- ]leg|sl|landmine)\b/i.test(
      lower,
    );
  return usesDualImplements && !singleImplementPattern ? 2 : 1;
}

export function resolveExerciseFStruct(ex: Pick<Exercise, "eTier" | "fStruct">): number {
  return ex.fStruct !== undefined && Number.isFinite(ex.fStruct) ? ex.fStruct : ex.eTier;
}

export const STOCK_EXERCISES: Exercise[] = [
  {
    id: "stock-back-squat",
    name: "Back Squat",
    category: "Strength",
    isStock: true,
    defaultEffort: "Max Effort (ME)",
    loadBasis: "1rm",
    implementCount: 1,
    eTier: 1.4,
    mTier: 1.35,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 0.88,
  },
  {
    id: "stock-front-squat",
    name: "Front Squat",
    category: "Strength",
    isStock: true,
    defaultEffort: "Max Effort (ME)",
    loadBasis: "1rm",
    implementCount: 1,
    eTier: 1.4,
    mTier: 1.35,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 0.88,
  },
  {
    id: "stock-trap-bar-deadlift",
    name: "Trap Bar Deadlift",
    category: "Strength",
    isStock: true,
    defaultEffort: "Max Effort (ME)",
    loadBasis: "1rm",
    implementCount: 1,
    eTier: 1.4,
    mTier: 1.35,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 0.85,
  },
  {
    id: "stock-deadlift",
    name: "Deadlift",
    category: "Strength",
    isStock: true,
    defaultEffort: "Max Effort (ME)",
    loadBasis: "1rm",
    implementCount: 1,
    eTier: 1.4,
    mTier: 1.35,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 0.85,
  },
  {
    id: "stock-romanian-deadlift",
    name: "Romanian Deadlift",
    category: "Strength",
    isStock: true,
    defaultEffort: "Repetition Effort (RE)",
    loadBasis: "1rm",
    implementCount: 1,
    eTier: 1.4,
    mTier: 1.35,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 0.85,
  },
  {
    id: "stock-single-leg-rdl",
    name: "Single-Leg Romanian Deadlift",
    category: "Strength",
    isStock: true,
    defaultEffort: "Repetition Effort (RE)",
    loadBasis: "1rm",
    implementCount: 1,
    eTier: 1.2,
    mTier: 1.2,
    isUnilateral: true,
    plyoRating: null,
    bodyweightFactor: 0.85,
  },
  {
    id: "stock-bulgarian-split-squat",
    name: "Bulgarian Split Squat",
    category: "Strength",
    isStock: true,
    defaultEffort: "Repetition Effort (RE)",
    loadBasis: "1rm",
    implementCount: 1,
    eTier: 1.2,
    mTier: 1.2,
    isUnilateral: true,
    plyoRating: null,
    bodyweightFactor: 0.88,
  },
  {
    id: "stock-bench-press",
    name: "Bench Press",
    category: "Strength",
    isStock: true,
    defaultEffort: "Max Effort (ME)",
    loadBasis: "1rm",
    implementCount: 1,
    eTier: 0.85,
    mTier: 1.0,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "stock-incline-db-press",
    name: "Incline Dumbbell Press",
    category: "Strength",
    isStock: true,
    defaultEffort: "Repetition Effort (RE)",
    loadBasis: "external_only",
    implementCount: 2,
    eTier: 0.85,
    mTier: 1.0,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "stock-overhead-press",
    name: "Overhead Press",
    category: "Strength",
    isStock: true,
    defaultEffort: "Max Effort (ME)",
    loadBasis: "1rm",
    implementCount: 1,
    eTier: 1.0,
    mTier: 1.0,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "stock-barbell-row",
    name: "Barbell Row",
    category: "Strength",
    isStock: true,
    defaultEffort: "Repetition Effort (RE)",
    loadBasis: "1rm",
    implementCount: 1,
    eTier: 1.0,
    mTier: 1.0,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "stock-3-pt-row",
    name: "3-Pt Row",
    category: "Strength",
    isStock: true,
    defaultEffort: "Repetition Effort (RE)",
    loadBasis: "external_only",
    implementCount: 1,
    eTier: 0.85,
    mTier: 1.0,
    isUnilateral: true,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "stock-sa-db-row",
    name: "SA DB Row",
    category: "Strength",
    isStock: true,
    defaultEffort: "Repetition Effort (RE)",
    loadBasis: "external_only",
    implementCount: 1,
    eTier: 0.85,
    mTier: 1.0,
    isUnilateral: true,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "stock-pull-up",
    name: "Pull-Up",
    category: "Strength",
    isStock: true,
    defaultEffort: "Repetition Effort (RE)",
    loadBasis: "external_only",
    implementCount: 1,
    eTier: 1.0,
    mTier: 1.0,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 1.0,
  },
  {
    id: "stock-bicep-curl",
    name: "Bicep Curl",
    category: "Strength",
    isStock: true,
    defaultEffort: "Repetition Effort (RE)",
    loadBasis: "external_only",
    implementCount: 1,
    eTier: 0.45,
    mTier: 0.45,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "stock-tricep-pushdown",
    name: "Tricep Pushdown",
    category: "Strength",
    isStock: true,
    defaultEffort: "Repetition Effort (RE)",
    loadBasis: "external_only",
    implementCount: 1,
    eTier: 0.45,
    mTier: 0.45,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "stock-squat-jump",
    name: "Squat Jump",
    category: "Power/Plyo",
    isStock: true,
    defaultEffort: "Dynamic Effort (DE)",
    loadBasis: "external_only",
    implementCount: 1,
    eTier: 1.2,
    mTier: 1.0,
    isUnilateral: false,
    plyoRating: 0.42,
    bodyweightFactor: 1.0,
    deSubType: "DE_plyo",
  },
  {
    id: "stock-broad-jump",
    name: "Broad Jump",
    category: "Power/Plyo",
    isStock: true,
    defaultEffort: "Dynamic Effort (DE)",
    loadBasis: "external_only",
    implementCount: 1,
    eTier: 1.2,
    mTier: 1.0,
    isUnilateral: false,
    plyoRating: 0.52,
    bodyweightFactor: 1.0,
    deSubType: "DE_plyo",
  },
  {
    id: "stock-box-jump",
    name: "Box Jump",
    category: "Power/Plyo",
    isStock: true,
    defaultEffort: "Dynamic Effort (DE)",
    loadBasis: "external_only",
    implementCount: 1,
    eTier: 1.2,
    mTier: 1.0,
    isUnilateral: false,
    plyoRating: 0.42,
    bodyweightFactor: 1.0,
    deSubType: "DE_plyo",
  },
  {
    id: "stock-bounding",
    name: "Bounding",
    category: "Power/Plyo",
    isStock: true,
    defaultEffort: "Dynamic Effort (DE)",
    loadBasis: "external_only",
    implementCount: 1,
    eTier: 1.2,
    mTier: 1.0,
    isUnilateral: true,
    plyoRating: 0.52,
    bodyweightFactor: 1.0,
    deSubType: "DE_plyo",
  },
  {
    id: "stock-med-ball-slam",
    name: "Med Ball Slam",
    category: "Power/Plyo",
    isStock: true,
    defaultEffort: "Dynamic Effort (DE)",
    loadBasis: "external_only",
    implementCount: 1,
    eTier: 0.85,
    mTier: 1.0,
    isUnilateral: false,
    plyoRating: 0.42,
    bodyweightFactor: 0,
    deSubType: "DE_ballistic",
  },
  {
    id: "stock-pallof-press",
    name: "Pallof Press",
    category: "Core",
    isStock: true,
    defaultEffort: "Repetition Effort (RE)",
    loadBasis: "external_only",
    implementCount: 1,
    eTier: 0.4,
    mTier: 0.2,
    isUnilateral: true,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "stock-wide-base-diagonal-chop",
    name: "Wide Base Diagonal Chop",
    category: "Core",
    isStock: true,
    defaultEffort: "Repetition Effort (RE)",
    loadBasis: "external_only",
    implementCount: 1,
    eTier: 0.4,
    mTier: 0.2,
    isUnilateral: true,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "stock-front-plank",
    name: "Front Plank",
    category: "Core",
    isStock: true,
    defaultEffort: "Isometric / Mobility",
    loadBasis: "time_only",
    implementCount: 1,
    eTier: 0.4,
    mTier: 0.2,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 0.5,
  },
  {
    id: "stock-hip-flexor-stretch",
    name: "Hip Flexor Stretch",
    category: "Mobility/Isometric",
    isStock: true,
    defaultEffort: "Isometric / Mobility",
    loadBasis: "time_only",
    implementCount: 1,
    eTier: 0,
    mTier: 0.25,
    isUnilateral: true,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "stock-lat-stretch",
    name: "Lat Stretch",
    category: "Mobility/Isometric",
    isStock: true,
    defaultEffort: "Isometric / Mobility",
    loadBasis: "time_only",
    implementCount: 1,
    eTier: 0,
    mTier: 0.25,
    isUnilateral: false,
    plyoRating: null,
    bodyweightFactor: 0,
  },
  {
    id: "stock-sidelying-windmill",
    name: "Sidelying Windmill",
    category: "Mobility/Isometric",
    isStock: true,
    defaultEffort: "Isometric / Mobility",
    loadBasis: "time_only",
    implementCount: 1,
    eTier: 0,
    mTier: 0.25,
    isUnilateral: true,
    plyoRating: null,
    bodyweightFactor: 0,
  },
];

export function inferExerciseDefaultsFromName(rawName: string): Omit<Exercise, "id" | "isStock"> {
  const cleanName = rawName.trim() || "Custom Exercise";
  const lower = cleanName.toLowerCase();

  const isUnilateral =
    /\b(ea|each|single[- ]leg|single[- ]arm|sl|sa|1[- ]arm|1[- ]leg|split squat|lunge|step[- ]up|sidelying|chop|pallof|windmill|suitcase|half[- ]kneeling|hip flexor stretch|3[- ]pt|3[- ]point)\b/i.test(
      lower,
    );
  const repMultiplier = /\b3[- ]way\b/i.test(lower) ? 3 : /\b2[- ]way\b/i.test(lower) ? 2 : 1;
  const isPrepMatch =
    /\b(stretch|mobility|warm[- ]?up|activation|foam roll|windmill|isometric|iso hold|wall sit)\b/i.test(
      lower,
    );
  const isCoreName =
    /\b(plank|pallof|crunch|ab|carry|core|dead bug|bird dog|chop|woodchop|russian twist|sit[- ]up|leg raise)\b/i.test(
      lower,
    );
  const isPlyoMatch = /\b(jump|bound|bounding|hop|plyo|skip)\b/i.test(lower);
  const isBallisticMatch = /\b(throw|slam|toss|ballistic|shot put)\b/i.test(lower);
  const isPowerPlyoName = isPlyoMatch || isBallisticMatch || /\b(clean|snatch)\b/i.test(lower);

  let category: ExerciseCategory = "Strength";
  if (isCoreName) category = "Core";
  else if (isPowerPlyoName) category = "Power/Plyo";
  else if (isPrepMatch) category = "Mobility/Isometric";

  let eTier = 0.45;
  let mTier = 0.45;
  let defaultEffortMode: EffortMode = "RE";
  let deSubType: DeSubType | undefined;
  let defaultPlyoRating: number | null = null;

  if (isPrepMatch && !isCoreName) {
    eTier = 0;
    mTier = 0.25;
    defaultEffortMode = "RE";
  } else if (isPlyoMatch) {
    eTier = 1.2;
    mTier = 1.0;
    defaultEffortMode = "DE";
    deSubType = "DE_plyo";
    defaultPlyoRating = /\b(pogo|ankle hop|line hop|skip|calf hop|snap down)\b/i.test(lower)
      ? 0.32
      : /\b(depth jump|drop jump|hurdle hop|tuck jump|broad jump|bound|bounding)\b/i.test(lower)
        ? 0.52
        : 0.42;
  } else if (isBallisticMatch) {
    eTier = 0.85;
    mTier = 1.0;
    defaultEffortMode = "DE";
    deSubType = "DE_ballistic";
    defaultPlyoRating = 0.42;
  } else if (/\b(squat|deadlift|rdl|romanian|good morning|clean|snatch|thruster)\b/i.test(lower)) {
    if (/\b(split squat)\b/i.test(lower)) {
      eTier = 1.2;
      mTier = 1.2;
      defaultEffortMode = "RE";
    } else {
      eTier = isUnilateral ? 1.2 : 1.4;
      mTier = isUnilateral ? 1.2 : 1.35;
      defaultEffortMode = /\b(clean|snatch)\b/i.test(lower) ? "DE" : "ME";
      if (defaultEffortMode === "DE") deSubType = "DE_loaded";
    }
  } else if (/\b(lunge|split squat|step[- ]up|rfess|bss)\b/i.test(lower)) {
    eTier = 1.2;
    mTier = 1.2;
    defaultEffortMode = "RE";
  } else if (
    /\b(bench|incline|decline|pulldown|lat pull|chest[- ]supported|machine|3[- ]point|3[- ]pt|cable row|seated row)\b/i.test(
      lower,
    )
  ) {
    eTier = 0.85;
    mTier = 1.0;
    defaultEffortMode = "ME";
  } else if (/\b(press|pull[- ]up|chin[- ]up|row|push[- ]up|dip|ohp)\b/i.test(lower)) {
    eTier = 1.0;
    mTier = 1.0;
    defaultEffortMode = "ME";
  } else if (
    /\b(leg curl|leg extension|calf|hamstring curl|quad extension|glute bridge|hip thrust|adductor|abductor)\b/i.test(
      lower,
    )
  ) {
    eTier = 0.6;
    mTier = 0.65;
    defaultEffortMode = "RE";
  } else if (isCoreName) {
    eTier = 0.4;
    mTier = 0.2;
    defaultEffortMode = "RE";
  }

  const isTimedHold =
    category === "Mobility/Isometric" ||
    /\b(plank|hold|wall sit|stretch|windmill|iso)\b/i.test(lower);

  const defaultEffort: DefaultEffortLabel = isTimedHold
    ? "Isometric / Mobility"
    : modeToDefaultEffort(defaultEffortMode, isPrepMatch && !isCoreName);

  const isDumbbellCableOrBw =
    /\b(db|dumbbell|kettlebell|kb|cable|machine|goblet|curl|pushdown|pull[- ]up|chin[- ]up|push[- ]up|dip|lunge|split squat|step[- ]up|carry|jump|hop|bound|slam|throw|chop|pallof)\b/i.test(
      lower,
    );
  const isPrimary1RmBarbell =
    !isDumbbellCableOrBw &&
    /\b(squat|deadlift|rdl|romanian|bench press|overhead press|barbell row|clean|snatch)\b/i.test(
      lower,
    );

  const loadBasis: ExerciseLoadBasis = isTimedHold
    ? "time_only"
    : isPrimary1RmBarbell
      ? "1rm"
      : "external_only";

  let bodyweightFactor = 0;
  if (/\b(pull[- ]up|chin[- ]up|dip|push[- ]up|jump|bound|hop)\b/i.test(lower)) {
    bodyweightFactor = 1.0;
  } else if (/\b(squat|lunge|split squat|step[- ]up)\b/i.test(lower)) {
    bodyweightFactor = 0.88;
  } else if (/\b(deadlift|rdl|romanian)\b/i.test(lower)) {
    bodyweightFactor = 0.85;
  } else if (/\b(plank|wall sit)\b/i.test(lower)) {
    bodyweightFactor = 0.5;
  }

  return {
    name: cleanName,
    category,
    defaultEffort,
    loadBasis,
    implementCount: inferImplementCountFromName(cleanName),
    repMultiplier,
    eTier,
    mTier,
    isUnilateral,
    plyoRating: defaultPlyoRating,
    bodyweightFactor,
    ...(deSubType ? { deSubType } : {}),
  };
}

export function isSafeMediaUrl(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null;
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== "https:" && parsed.protocol !== "http:") return null;
    return parsed.toString();
  } catch {
    return null;
  }
}

const YOUTUBE_VIDEO_ID_RE = /^[A-Za-z0-9_-]{11}$/;

export function toYouTubeNoCookieEmbedUrl(rawUrl: string | null | undefined): string | null {
  const safe = isSafeMediaUrl(rawUrl);
  if (!safe) return null;
  try {
    const parsed = new URL(safe);
    const host = parsed.hostname.toLowerCase();
    let videoId: string | null = null;
    if (host === "youtu.be") {
      videoId = parsed.pathname.replace(/^\/+/, "").split("/")[0] ?? null;
    } else if (
      host === "youtube.com" ||
      host === "www.youtube.com" ||
      host === "m.youtube.com" ||
      host === "youtube-nocookie.com" ||
      host === "www.youtube-nocookie.com"
    ) {
      if (parsed.pathname === "/watch") {
        videoId = parsed.searchParams.get("v");
      } else {
        const parts = parsed.pathname.split("/").filter(Boolean);
        if ((parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live") && parts[1]) {
          videoId = parts[1];
        }
      }
    }
    if (!videoId || !YOUTUBE_VIDEO_ID_RE.test(videoId)) return null;
    return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0`;
  } catch {
    return null;
  }
}

export function slugifyExerciseId(name: string): string {
  const base = name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return base || "exercise";
}

export type CreateCustomExerciseInput = {
  name: string;
  category?: ExerciseCategory;
  defaultEffort?: DefaultEffortLabel;
  loadBasis?: ExerciseLoadBasis;
  requiresWeight?: boolean;
  defaultLoadType?: string | null;
  defaultReps?: string | null;
  defaultRestSeconds?: number | null;
  implementCount?: 1 | 2;
  repMultiplier?: number;
  baseIntensity?: number | null;
  eTier?: number;
  fStruct?: number;
  mTier?: number;
  isUnilateral?: boolean;
  plyoRating?: number | null;
  bodyweightFactor?: number;
  deSubType?: DeSubType | null;
  description?: string;
  previewGifUrl?: string;
  videoUrl?: string;
};

export function createCustomExerciseRecord(
  input: string | CreateCustomExerciseInput,
  existingLibrary: Exercise[] = [],
): Exercise {
  const rawName = typeof input === "string" ? input : input.name;
  const cleanName = rawName.trim() || "Custom Exercise";
  const inferred = inferExerciseDefaultsFromName(cleanName);

  const rawId = `custom-${slugifyExerciseId(cleanName)}`;
  const existingIds = new Set(existingLibrary.map((e) => e.id));
  let id = rawId;
  let suffix = 2;
  while (existingIds.has(id)) {
    id = `${rawId}-${suffix}`;
    suffix += 1;
  }

  const patch: Partial<CreateCustomExerciseInput> = typeof input === "string" ? {} : input;
  const defaultEffort = patch.defaultEffort ?? inferred.defaultEffort;
  const { effortMode } = effortLabelToMode(defaultEffort);

  let deSubType = patch.deSubType !== undefined ? patch.deSubType : (inferred.deSubType ?? null);
  if (effortMode === "DE" && !deSubType) {
    deSubType =
      patch.category === "Power/Plyo" || inferred.category === "Power/Plyo"
        ? "DE_plyo"
        : "DE_loaded";
  }
  if (effortMode !== "DE") {
    deSubType = null;
  }

  const cleanVideo = isSafeMediaUrl(patch.videoUrl) ?? undefined;
  const cleanPreviewGif = isSafeMediaUrl(patch.previewGifUrl) ?? undefined;
  const cleanDescription = patch.description?.trim();
  const safeRepMultiplier =
    patch.repMultiplier !== undefined &&
    Number.isFinite(patch.repMultiplier) &&
    patch.repMultiplier > 0
      ? patch.repMultiplier
      : (inferred.repMultiplier ?? 1);

  return {
    id,
    name: cleanName,
    category: patch.category ?? inferred.category,
    isStock: false,
    ...(cleanVideo ? { videoUrl: cleanVideo } : {}),
    ...(cleanPreviewGif ? { previewGifUrl: cleanPreviewGif } : {}),
    ...(cleanDescription ? { description: cleanDescription } : {}),
    defaultEffort,
    loadBasis: patch.loadBasis ?? inferred.loadBasis,
    ...(patch.requiresWeight !== undefined ? { requiresWeight: Boolean(patch.requiresWeight) } : {}),
    ...(patch.defaultLoadType !== undefined ? { defaultLoadType: patch.defaultLoadType } : {}),
    ...(patch.defaultReps !== undefined ? { defaultReps: patch.defaultReps } : {}),
    ...(patch.defaultRestSeconds !== undefined
      ? { defaultRestSeconds: patch.defaultRestSeconds }
      : {}),
    implementCount:
      patch.implementCount === 2 ? 2 : patch.implementCount === 1 ? 1 : inferred.implementCount,
    repMultiplier: safeRepMultiplier,
    ...(patch.baseIntensity !== undefined ? { baseIntensity: patch.baseIntensity } : {}),
    eTier: patch.eTier !== undefined ? patch.eTier : inferred.eTier,
    ...(patch.fStruct !== undefined ? { fStruct: patch.fStruct } : {}),
    mTier: patch.mTier !== undefined ? patch.mTier : inferred.mTier,
    isUnilateral: patch.isUnilateral !== undefined ? patch.isUnilateral : inferred.isUnilateral,
    plyoRating: patch.plyoRating !== undefined ? patch.plyoRating : inferred.plyoRating,
    bodyweightFactor:
      patch.bodyweightFactor !== undefined ? patch.bodyweightFactor : inferred.bodyweightFactor,
    ...(deSubType ? { deSubType } : {}),
  };
}

export function findExerciseInLibrary(library: Exercise[], nameOrId: string): Exercise | undefined {
  const clean = nameOrId.trim();
  if (!clean) return undefined;
  const byId = library.find((e) => e.id === clean);
  if (byId) return byId;
  const exactName = library.find((e) => e.name.trim().toLowerCase() === clean.toLowerCase());
  if (exactName) return exactName;
  const key = normalizeExerciseLookupKey(clean);
  return library.find((e) => normalizeExerciseLookupKey(e.name) === key);
}

export function upsertExerciseInLibrary(library: Exercise[], exercise: Exercise): Exercise[] {
  const cleanVideo = isSafeMediaUrl(exercise.videoUrl) ?? undefined;
  const cleanPreviewGif = isSafeMediaUrl(exercise.previewGifUrl) ?? undefined;
  const cleanDescription = exercise.description?.trim();
  const normalized: Exercise = {
    ...exercise,
    name: exercise.name.trim(),
    ...(cleanVideo ? { videoUrl: cleanVideo } : {}),
    ...(cleanPreviewGif ? { previewGifUrl: cleanPreviewGif } : {}),
    ...(cleanDescription ? { description: cleanDescription } : {}),
  };
  if (!cleanVideo) {
    delete normalized.videoUrl;
  }
  if (!cleanPreviewGif) {
    delete normalized.previewGifUrl;
  }
  if (!cleanDescription) {
    delete normalized.description;
  }

  const idx = library.findIndex((e) => e.id === normalized.id);
  if (idx >= 0) {
    return library.map((e, i) => (i === idx ? normalized : e));
  }
  return [...library, normalized];
}

export function duplicateExerciseInLibrary(
  library: Exercise[],
  source: Exercise,
): { created: Exercise; nextLibrary: Exercise[] } {
  const existingNames = new Set(library.map((e) => e.name.trim().toLowerCase()));
  let candidateName = `${source.name} (Copy)`;
  let n = 2;
  while (existingNames.has(candidateName.toLowerCase())) {
    candidateName = `${source.name} (Copy ${n})`;
    n += 1;
  }
  const created = createCustomExerciseRecord(
    {
      name: candidateName,
      category: source.category,
      defaultEffort: source.defaultEffort,
      loadBasis: source.loadBasis,
      implementCount: source.implementCount,
      repMultiplier: source.repMultiplier ?? 1,
      baseIntensity: source.baseIntensity ?? null,
      defaultLoadType: source.defaultLoadType ?? null,
      defaultReps: source.defaultReps ?? null,
      defaultRestSeconds: source.defaultRestSeconds ?? null,
      eTier: source.eTier,
      ...(source.fStruct !== undefined ? { fStruct: source.fStruct } : {}),
      mTier: source.mTier,
      isUnilateral: source.isUnilateral,
      plyoRating: source.plyoRating,
      bodyweightFactor: source.bodyweightFactor,
      deSubType: source.deSubType ?? null,
      ...(source.description ? { description: source.description } : {}),
      ...(source.previewGifUrl ? { previewGifUrl: source.previewGifUrl } : {}),
      ...(source.videoUrl ? { videoUrl: source.videoUrl } : {}),
    },
    library,
  );
  return { created, nextLibrary: [...library, created] };
}

export function removeCustomExerciseFromLibrary(library: Exercise[], id: string): Exercise[] {
  const target = library.find((e) => e.id === id);
  if (!target || target.isStock) return library;
  return library.filter((e) => e.id !== id);
}

export function updateExerciseDefaultEffortInLibrary(
  library: Exercise[],
  nameOrId: string,
  defaultEffort: DefaultEffortLabel,
  deSubType?: DeSubType | null,
): { updated: Exercise; nextLibrary: Exercise[] } {
  const existing = findExerciseInLibrary(library, nameOrId);
  const { effortMode } = effortLabelToMode(defaultEffort);

  if (existing) {
    let nextDeSubType: DeSubType | null | undefined =
      deSubType !== undefined ? deSubType : existing.deSubType;
    if (effortMode === "DE" && !nextDeSubType) {
      nextDeSubType = existing.category === "Power/Plyo" ? "DE_plyo" : "DE_loaded";
    }
    if (effortMode !== "DE") {
      nextDeSubType = null;
    }
    const updated: Exercise = {
      ...existing,
      defaultEffort,
      ...(nextDeSubType ? { deSubType: nextDeSubType } : {}),
    };
    if (!nextDeSubType) {
      delete updated.deSubType;
    }
    return {
      updated,
      nextLibrary: upsertExerciseInLibrary(library, updated),
    };
  }

  const created = createCustomExerciseRecord(
    {
      name: nameOrId,
      defaultEffort,
      ...(deSubType !== undefined ? { deSubType } : {}),
    },
    library,
  );
  return {
    updated: created,
    nextLibrary: [...library, created],
  };
}

export function extractPersistedExerciseState(
  library: Exercise[],
  stockSeed: Exercise[] = STOCK_EXERCISES,
): PersistedExerciseLibrary {
  const stockById = new Map(stockSeed.map((s) => [s.id, s]));
  const stockOverrides: Record<string, Exercise> = {};
  const customExercises: Exercise[] = [];

  for (const ex of library) {
    if (ex.isStock || stockById.has(ex.id)) {
      const base = stockById.get(ex.id);
      if (!base || JSON.stringify(base) !== JSON.stringify(ex)) {
        stockOverrides[ex.id] = { ...ex, isStock: true };
      }
    } else {
      customExercises.push({ ...ex, isStock: false });
    }
  }

  return { stockOverrides, customExercises };
}

export function mergeExerciseLibraryState(
  stockSeed: Exercise[],
  persisted: PersistedExerciseLibrary | null | undefined,
): Exercise[] {
  const overrides = persisted?.stockOverrides ?? {};
  const custom = persisted?.customExercises ?? [];

  const mergedStock = stockSeed.map((stockEx) => {
    const override = overrides[stockEx.id];
    return override ? { ...stockEx, ...override, id: stockEx.id, isStock: true } : { ...stockEx };
  });

  const seenIds = new Set(mergedStock.map((e) => e.id));
  const seenNames = new Set(mergedStock.map((e) => e.name.trim().toLowerCase()));
  const mergedCustom: Exercise[] = [];

  for (const raw of custom) {
    if (!raw || !raw.name?.trim()) continue;
    if (seenIds.has(raw.id) || seenNames.has(raw.name.trim().toLowerCase())) continue;
    seenIds.add(raw.id);
    seenNames.add(raw.name.trim().toLowerCase());
    mergedCustom.push({
      ...raw,
      implementCount:
        raw.implementCount === 2
          ? 2
          : raw.implementCount === 1
            ? 1
            : inferImplementCountFromName(raw.name),
      isStock: false,
    });
  }

  return [...mergedStock, ...mergedCustom];
}

export function loadPersistedExerciseLibrary(
  storageKey = EXERCISE_LIBRARY_STORAGE_KEY,
): PersistedExerciseLibrary | null {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return null;
  }
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PersistedExerciseLibrary>;
    return {
      stockOverrides:
        parsed.stockOverrides && typeof parsed.stockOverrides === "object"
          ? parsed.stockOverrides
          : {},
      customExercises: Array.isArray(parsed.customExercises) ? parsed.customExercises : [],
    };
  } catch {
    return null;
  }
}

export function clearLegacyExerciseCatalogCache(): void {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return;
  }
  try {
    for (const key of LEGACY_EXERCISE_LIBRARY_STORAGE_KEYS) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore storage quota or private browsing errors cleanly
  }
}

export function savePersistedExerciseLibrary(
  library: Exercise[],
  storageKey = EXERCISE_LIBRARY_STORAGE_KEY,
): void {
  if (typeof window === "undefined" || typeof window.localStorage === "undefined") {
    return;
  }
  try {
    const payload = extractPersistedExerciseState(library, STOCK_EXERCISES);
    window.localStorage.setItem(storageKey, JSON.stringify(payload));
  } catch {
    // Ignore storage quota or private browsing errors cleanly
  }
}
