import { estimateSetRirWithDrift, inferExerciseMetadata } from "./strengthWorkload";
import { calculateWorkload, type Workload } from "./strength-workload-adapter";
import {
  DEFAULT_MP_REST_SECONDS,
  DEFAULT_MP_WORK_SECONDS,
} from "./session-timer";
import {
  applyAthleteWeights,
  blockItems,
  blockWorkItems,
  cloneWorkout,
  coachTokensToBuilderAttrs,
  effortLabelToMode,
  exerciseMax,
  findExerciseInLibrary,
  inferImplementCountFromName,
  isListBlock,
  isRestBlock,
  isRestBlockItem,
  isSetRirManual,
  normalizeExercise,
  resolveAutoProjectedRir,
  resolveDefaultMpIntervalSeconds,
  resolveEffectiveDefaultAttributes,
  type Athlete,
  type Block,
  type BlockItem,
  type BuilderDeSubType,
  type BuilderEffortMode,
  type CoachExerciseAttributeToken,
  type EffortPresetKey,
  type Exercise,
  type ExerciseAttributeKey,
  type SubExercise,
  type TrainingSet,
  type Workout,
} from "./training";

export const SAMPLE_TEXT_BUILDER_WORKOUT = `Core Preparation Block 3x40s
Wide Base Diagonal Chop R x10
Wide Base Diagonal Chop L x10

Power Preparation Block 3x40s
Squat Jump x3
MB Slam 10lbx3

Rest 30s

Tier 1 Strength Block 4x4m
Back Squat 50%x4, 65%x4, 90%x4, 90%x4
Single-Leg Romanian Deadlift x4
Hip Flexor Stretch x20s`;

export interface ParsedTagMetadata {
  effortMode?: BuilderEffortMode;
  deSubType?: BuilderDeSubType;
  plyoRating?: number;
  isUnilateral?: boolean;
  implementCount?: 1 | 2;
  eTier?: number;
  fStruct?: number;
  mTier?: number;
  explicitRir?: number;
}

export interface ResolvedExerciseMetadata {
  exerciseName: string;
  baseName: string;
  side: "R" | "L" | null;
  effortMode: BuilderEffortMode;
  deSubType?: BuilderDeSubType;
  plyoRating?: number;
  isUnilateral: boolean;
  implementCount: 1 | 2;
  eTier: number;
  fStruct: number;
  mTier: number;
}

export interface BuilderExerciseDiagnostic {
  blockIndex: number;
  blockTitle: string;
  exercise: string;
  effortMode: BuilderEffortMode;
  deSubType?: BuilderDeSubType;
  plyoRating?: number;
  isUnilateral: boolean;
  implementCount: 1 | 2;
  eTier: number;
  fStruct: number;
  mTier: number;
  setCount: number;
  percents: (number | null)[];
  projectedRirs: number[];
  rirOverridden: boolean;
  hasMissing1RM: boolean;
  resolvedWeights: (number | null)[];
  externalLoads: { weight: number; unit: "lb" | "kg" }[];
  warnings: string[];
}

export interface BuilderBlockDiagnostic {
  blockIndex: number;
  title: string;
  rounds: number;
  baseRoundIntervalSeconds: number | null;
  roundIntervalSeconds: number | null;
  restAfterSeconds: number | null;
  sharedTimer: boolean;
  exercises: BuilderExerciseDiagnostic[];
}

export interface ParseWorkoutTextOptions {
  workoutId?: string;
  workoutName?: string;
  category?: string;
  athlete?: Athlete | undefined;
  library?: Exercise[];
  cadenceSecondsDelta?: number;
  cadenceScale?: number;
}

export interface ParseWorkoutTextResult {
  workout: Workout;
  blocks: BuilderBlockDiagnostic[];
  exercises: BuilderExerciseDiagnostic[];
  workload: Workload;
  warnings: string[];
  errors: string[];
}

export interface ProgressionOptions {
  percentDelta?: number;
  repsDelta?: number;
  workSecondsDelta?: number;
  setsDelta?: number;
  roundIntervalDelta?: number;
  deload?: boolean;
}

const E_TIER_MAP: Record<string, number> = { E1: 1.4, E2: 1.0, E3: 0.6 };
const M_TIER_MAP: Record<string, number> = { M1: 1.35, M2: 1.0, M3: 0.5 };

export function projectRirFromIntensity(
  percent1RM: number | null,
  effortMode: BuilderEffortMode,
  reps = 5,
  setIndex = 0,
): number {
  return estimateSetRirWithDrift({
    percent1RM,
    reps,
    effortMode,
    setIndex,
  });
}

export function parseIntervalDurationSeconds(token: string): number | null {
  const clean = token.trim().toLowerCase();
  if (!clean) return null;

  const compound = clean.match(
    /^(\d+(?:\.\d+)?)\s*(?:m|min|mins|minute|minutes)\s*(\d+(?:\.\d+)?)\s*(?:s|sec|secs|second|seconds)?$/,
  );
  if (compound) {
    const mins = Number(compound[1]);
    const secs = Number(compound[2]);
    if (Number.isFinite(mins) && Number.isFinite(secs)) {
      return Math.max(1, Math.round(mins * 60 + secs));
    }
  }

  const single = clean.match(
    /^(\d+(?:\.\d+)?)\s*(m|min|mins|minute|minutes|s|sec|secs|second|seconds)$/,
  );
  if (!single) return null;
  const value = Number(single[1]);
  const unit = single[2] ?? "s";
  if (!Number.isFinite(value) || value <= 0) return null;
  return unit.startsWith("m")
    ? Math.max(1, Math.round(value * 60))
    : Math.max(1, Math.round(value));
}

export function parseTagTokens(rawTagStrings: string[]): ParsedTagMetadata {
  const result: ParsedTagMetadata = {};
  for (const group of rawTagStrings) {
    const tokens = group
      .split(/[,;|]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    for (const token of tokens) {
      const upper = token.toUpperCase().replace(/-/g, "_");
      if (upper === "ME" || upper === "RE" || upper === "DE" || upper === "MP") {
        result.effortMode = upper;
        continue;
      }
      if (upper === "DE_LOADED" || upper === "DE_PLYO" || upper === "DE_BALLISTIC") {
        result.effortMode = "DE";
        result.deSubType =
          upper === "DE_LOADED" ? "DE_loaded" : upper === "DE_PLYO" ? "DE_plyo" : "DE_ballistic";
        continue;
      }
      if (upper === "UNILATERAL" || upper === "UNI") {
        result.isUnilateral = true;
        continue;
      }
      if (upper === "BILATERAL" || upper === "BI") {
        result.isUnilateral = false;
        continue;
      }
      if (upper === "2X" || upper === "DUAL") {
        result.implementCount = 2;
        continue;
      }
      if (upper === "1X" || upper === "SINGLE") {
        result.implementCount = 1;
        continue;
      }
      if (upper in E_TIER_MAP) {
        const mapped = E_TIER_MAP[upper];
        if (mapped !== undefined) result.eTier = mapped;
        continue;
      }
      if (upper in M_TIER_MAP) {
        const mapped = M_TIER_MAP[upper];
        if (mapped !== undefined) result.mTier = mapped;
        continue;
      }

      const implMatch = token.match(/^(?:impl|implements?)\s*[:=]\s*([12])$/i);
      if (implMatch) {
        result.implementCount = implMatch[1] === "2" ? 2 : 1;
        continue;
      }

      const plyoMatch = token.match(/^(?:p|plyo)\s*[:=]\s*(\d+(?:\.\d+)?)$/i);
      if (plyoMatch) {
        const parsed = Number(plyoMatch[1]);
        if (Number.isFinite(parsed) && parsed >= 0) result.plyoRating = parsed;
        continue;
      }

      const eTierMatch = token.match(/^(?:e|etier)\s*[:=]\s*(\d+(?:\.\d+)?)$/i);
      if (eTierMatch) {
        const parsed = Number(eTierMatch[1]);
        if (Number.isFinite(parsed) && parsed >= 0) result.eTier = parsed;
        continue;
      }

      const fStructMatch = token.match(/^(?:f|fstruct)\s*[:=]\s*(\d+(?:\.\d+)?)$/i);
      if (fStructMatch) {
        const parsed = Number(fStructMatch[1]);
        if (Number.isFinite(parsed) && parsed >= 0) result.fStruct = parsed;
        continue;
      }

      const mTierMatch = token.match(/^(?:m|mtier)\s*[:=]\s*(\d+(?:\.\d+)?)$/i);
      if (mTierMatch) {
        const parsed = Number(mTierMatch[1]);
        if (Number.isFinite(parsed) && parsed > 0) result.mTier = parsed;
        continue;
      }

      const rirEqMatch = token.match(/^rir\s*[:=]\s*(\d+(?:\.\d+)?)$/i);
      if (rirEqMatch) {
        const parsed = Number(rirEqMatch[1]);
        if (Number.isFinite(parsed) && parsed >= 0) result.explicitRir = Math.min(6, parsed);
        continue;
      }

      const rirSpaceMatch = token.match(/^(?:(\d+(?:\.\d+)?)\s*rir|rir\s*(\d+(?:\.\d+)?))$/i);
      if (rirSpaceMatch) {
        const parsed = Number(rirSpaceMatch[1] ?? rirSpaceMatch[2]);
        if (Number.isFinite(parsed) && parsed >= 0) result.explicitRir = Math.min(6, parsed);
        continue;
      }

      const rpeMatch = token.match(/^rpe\s*[:=]?\s*(\d+(?:\.\d+)?)$/i);
      if (rpeMatch) {
        const parsed = Number(rpeMatch[1]);
        if (Number.isFinite(parsed)) result.explicitRir = Math.max(0, Math.min(6, 10 - parsed));
      }
    }
  }
  return result;
}

function stripSideMarker(name: string): { baseName: string; side: "R" | "L" | null } {
  const trimmed = name.trim();
  const parenMatch = trimmed.match(/^(.*?)\s*\((R|L|Right|Left)\)$/i);
  if (parenMatch) {
    const marker = (parenMatch[2] ?? "").toUpperCase().startsWith("R") ? "R" : "L";
    return { baseName: (parenMatch[1] ?? trimmed).trim(), side: marker };
  }
  const suffixMatch = trimmed.match(/^(.*?)\s+(R|L|Right|Left)$/i);
  if (suffixMatch) {
    const marker = (suffixMatch[2] ?? "").toUpperCase().startsWith("R") ? "R" : "L";
    return { baseName: (suffixMatch[1] ?? trimmed).trim(), side: marker };
  }
  return { baseName: trimmed, side: null };
}

function parseLibraryTierValue(raw: number | string | undefined, fallback: number): number {
  if (typeof raw === "number") {
    return Number.isFinite(raw) && raw >= 0 ? raw : fallback;
  }
  if (!raw) return fallback;
  const num = Number(raw);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function normalizeDeSubType(raw: string | null | undefined): BuilderDeSubType | undefined {
  if (!raw) return undefined;
  const clean = raw.trim().toLowerCase();
  if (clean === "de_loaded" || clean === "loaded") return "DE_loaded";
  if (clean === "de_plyo" || clean === "plyo" || clean === "plyometric") return "DE_plyo";
  if (clean === "de_ballistic" || clean === "ballistic") return "DE_ballistic";
  return undefined;
}

export function resolveExerciseMetadataForBuilder(
  rawName: string,
  tags: ParsedTagMetadata = {},
  library: Exercise[] = [],
  options: { hasExternalWeight?: boolean; isTimed?: boolean } = {},
): ResolvedExerciseMetadata {
  const exerciseName = rawName.trim();
  const { baseName, side } = stripSideMarker(exerciseName);
  const inferred = inferExerciseMetadata(baseName);

  const saved = library.find((ex) => {
    const target = normalizeExercise(ex.name);
    return target === normalizeExercise(exerciseName) || target === normalizeExercise(baseName);
  });

  const nameLower = baseName.toLowerCase();
  const unilateralPattern =
    /\b(ea|each|single[- ]leg|single[- ]arm|sl|sa|1[- ]arm|1[- ]leg|split squat|lunge|step[- ]up|sidelying|chop|pallof|windmill|suitcase|half[- ]kneeling|hip flexor stretch)\b/i;

  const isUnilateral =
    tags.isUnilateral !== undefined
      ? tags.isUnilateral
      : saved
        ? saved.isUnilateral || side !== null
        : inferred.isUnilateral || side !== null || unilateralPattern.test(nameLower);

  let effortMode: BuilderEffortMode = inferred.defaultEffortMode;
  if (saved) {
    effortMode = effortLabelToMode(saved.defaultEffort).effortMode;
  } else if (/stretch|mobility|warm[- ]?up|warmup|movement prep|windmill/i.test(nameLower)) {
    effortMode = "MP";
  } else if (/chop|plank|carry|pallof/i.test(nameLower)) {
    effortMode = "RE";
  }
  if (tags.effortMode) {
    effortMode = tags.effortMode;
  }

  let deSubType: BuilderDeSubType | undefined =
    tags.deSubType ??
    normalizeDeSubType(saved?.deSubType) ??
    (inferred.deSubType === "DE_loaded" ||
    inferred.deSubType === "DE_plyo" ||
    inferred.deSubType === "DE_ballistic"
      ? inferred.deSubType
      : undefined);

  if (effortMode === "DE" && !deSubType) {
    deSubType = options.hasExternalWeight
      ? "DE_ballistic"
      : options.isTimed
        ? "DE_plyo"
        : "DE_loaded";
  }
  if (effortMode !== "DE") {
    deSubType = undefined;
  }

  const eTier =
    tags.eTier ?? (saved ? parseLibraryTierValue(saved.eTier, inferred.eTier) : inferred.eTier);
  const fStruct =
    tags.fStruct ?? (saved && saved.fStruct !== undefined ? saved.fStruct : undefined) ?? eTier;
  const mTier =
    tags.mTier ?? (saved ? parseLibraryTierValue(saved.mTier, inferred.mTier) : inferred.mTier);
  const implementCount: 1 | 2 =
    tags.implementCount ??
    saved?.implementCount ??
    inferred.implementCount ??
    inferImplementCountFromName(baseName);

  const plyoRating =
    tags.plyoRating ??
    (saved && saved.plyoRating !== null && saved.plyoRating > 0 ? saved.plyoRating : undefined) ??
    inferred.defaultPlyoRating ??
    undefined;

  return {
    exerciseName,
    baseName,
    side,
    effortMode,
    ...(deSubType !== undefined ? { deSubType } : {}),
    ...(plyoRating !== undefined ? { plyoRating } : {}),
    isUnilateral,
    implementCount,
    eTier,
    fStruct,
    mTier,
  };
}

type ParsedSetEntry = {
  percent: number | null;
  weight: number | null;
  externalUnit?: "lb" | "kg";
  reps: number;
  workSeconds: number;
  explicitRir?: number;
  repeatCount: number;
};

function parseSingleSetToken(rawToken: string): ParsedSetEntry | null {
  let token = rawToken.trim();
  if (!token) return null;

  let explicitRir: number | undefined;
  const inlineRir = token.match(/(?:@|\(|,|\s)\s*(\d+(?:\.\d+)?)\s*rir\s*\)?$/i);
  if (inlineRir) {
    explicitRir = Math.max(0, Math.min(6, Number(inlineRir[1])));
    token = token.slice(0, inlineRir.index).trim();
  } else {
    const inlineRpe = token.match(/(?:@|\(|,|\s)\s*rpe\s*[:=]?\s*(\d+(?:\.\d+)?)\s*\)?$/i);
    if (inlineRpe) {
      explicitRir = Math.max(0, Math.min(6, 10 - Number(inlineRpe[1])));
      token = token.slice(0, inlineRpe.index).trim();
    }
  }

  // 1) Percent + reps or time: "50%x4", "65%4", "@90%x4", "75%x20s"
  const pctMatch = token.match(
    /^@?\s*(\d+(?:\.\d+)?)\s*%\s*(?:[xX×]\s*)?(\d+(?:\.\d+)?)\s*(s|sec|secs|m|min|mins)?$/i,
  );
  if (pctMatch) {
    const percent = Number(pctMatch[1]);
    const val = Number(pctMatch[2]);
    const unit = pctMatch[3]?.toLowerCase();
    if (!Number.isFinite(percent) || !Number.isFinite(val)) return null;
    if (unit) {
      const workSeconds = unit.startsWith("m") ? Math.round(val * 60) : Math.round(val);
      return {
        percent,
        weight: null,
        reps: 1,
        workSeconds,
        ...(explicitRir !== undefined ? { explicitRir } : {}),
        repeatCount: 1,
      };
    }
    return {
      percent,
      weight: null,
      reps: Math.max(1, Math.round(val)),
      workSeconds: 0,
      ...(explicitRir !== undefined ? { explicitRir } : {}),
      repeatCount: 1,
    };
  }

  // 2) External weight + unit + x + reps/time: "10lbx3", "24 kg x 8", "15lb x 20s"
  const weightMatch = token.match(
    /^(\d+(?:\.\d+)?)\s*(lb|lbs|kg|kgs)\s*[xX×]\s*(\d+(?:\.\d+)?)\s*(s|sec|secs|m|min|mins)?$/i,
  );
  if (weightMatch) {
    const weight = Number(weightMatch[1]);
    const rawUnit = (weightMatch[2] ?? "lb").toLowerCase();
    const externalUnit: "lb" | "kg" = rawUnit.startsWith("k") ? "kg" : "lb";
    const val = Number(weightMatch[3]);
    const timeUnit = weightMatch[4]?.toLowerCase();
    if (!Number.isFinite(weight) || !Number.isFinite(val)) return null;
    if (timeUnit) {
      return {
        percent: null,
        weight,
        externalUnit,
        reps: 1,
        workSeconds: timeUnit.startsWith("m") ? Math.round(val * 60) : Math.round(val),
        ...(explicitRir !== undefined ? { explicitRir } : {}),
        repeatCount: 1,
      };
    }
    return {
      percent: null,
      weight,
      externalUnit,
      reps: Math.max(1, Math.round(val)),
      workSeconds: 0,
      ...(explicitRir !== undefined ? { explicitRir } : {}),
      repeatCount: 1,
    };
  }

  // 3) Sets x Reps shorthand on a standalone line: "3x8", "4x20s"
  const setsRepsMatch = token.match(
    /^(\d+)\s*[xX×]\s*(\d+(?:\.\d+)?)\s*(s|sec|secs|m|min|mins)?$/i,
  );
  if (setsRepsMatch) {
    const repeatCount = Math.max(1, Math.round(Number(setsRepsMatch[1])));
    const val = Number(setsRepsMatch[2]);
    const timeUnit = setsRepsMatch[3]?.toLowerCase();
    if (!Number.isFinite(val)) return null;
    if (timeUnit) {
      return {
        percent: null,
        weight: null,
        reps: 1,
        workSeconds: timeUnit.startsWith("m") ? Math.round(val * 60) : Math.round(val),
        ...(explicitRir !== undefined ? { explicitRir } : {}),
        repeatCount,
      };
    }
    return {
      percent: null,
      weight: null,
      reps: Math.max(1, Math.round(val)),
      workSeconds: 0,
      ...(explicitRir !== undefined ? { explicitRir } : {}),
      repeatCount,
    };
  }

  // 4) Single-entry prescription: "x4", "x20s", "x10", "x3"
  const singleEntryMatch = token.match(/^[xX×]\s*(\d+(?:\.\d+)?)\s*(s|sec|secs|m|min|mins)?$/i);
  if (singleEntryMatch) {
    const val = Number(singleEntryMatch[1]);
    const timeUnit = singleEntryMatch[2]?.toLowerCase();
    if (!Number.isFinite(val)) return null;
    if (timeUnit) {
      return {
        percent: null,
        weight: null,
        reps: 1,
        workSeconds: timeUnit.startsWith("m") ? Math.round(val * 60) : Math.round(val),
        ...(explicitRir !== undefined ? { explicitRir } : {}),
        repeatCount: 1,
      };
    }
    return {
      percent: null,
      weight: null,
      reps: Math.max(1, Math.round(val)),
      workSeconds: 0,
      ...(explicitRir !== undefined ? { explicitRir } : {}),
      repeatCount: 1,
    };
  }

  // 5) Bare time token after comma or pipe: "20s", "1m30s"
  const duration = parseIntervalDurationSeconds(token);
  if (duration !== null) {
    return {
      percent: null,
      weight: null,
      reps: 1,
      workSeconds: duration,
      ...(explicitRir !== undefined ? { explicitRir } : {}),
      repeatCount: 1,
    };
  }

  // 6) Bare rep number (e.g. second item in "8, 6, 4")
  if (/^\d+$/.test(token)) {
    return {
      percent: null,
      weight: null,
      reps: Math.max(1, Number(token)),
      workSeconds: 0,
      ...(explicitRir !== undefined ? { explicitRir } : {}),
      repeatCount: 1,
    };
  }

  return null;
}

function splitExerciseNameAndPrescription(cleanLine: string): {
  exerciseName: string;
  prescriptionRaw: string;
} {
  const pipeIndex = cleanLine.indexOf("|");
  if (pipeIndex !== -1) {
    return {
      exerciseName: cleanLine.slice(0, pipeIndex).trim(),
      prescriptionRaw: cleanLine.slice(pipeIndex + 1).trim(),
    };
  }

  const colonIndex = cleanLine.indexOf(":");
  if (colonIndex !== -1) {
    return {
      exerciseName: cleanLine.slice(0, colonIndex).trim(),
      prescriptionRaw: cleanLine.slice(colonIndex + 1).trim(),
    };
  }

  // Find earliest boundary where prescription syntax starts
  const boundaryRegex =
    /(?:^|\s)(@?\s*\d+(?:\.\d+)?\s*%\s*(?:[xX×]\s*)?\d+\s*(?:s|sec|secs|m|min|mins)?|\d+(?:\.\d+)?\s*(?:lb|lbs|kg|kgs)\s*[xX×]\s*\d+\s*(?:s|sec|secs|m|min|mins)?|\d+\s*[xX×]\s*\d+\s*(?:s|sec|secs|m|min|mins)?|[xX×]\s*\d+(?:\.\d+)?\s*(?:s|sec|secs|m|min|mins)?|\d+(?:\.\d+)?\s*(?:s|sec|secs|m|min|mins))(?=\s*(?:,|$|@|\(|\s))/i;
  const match = boundaryRegex.exec(cleanLine);
  if (match && match.index !== undefined) {
    const startOffset = match[0].startsWith(" ") ? match.index + 1 : match.index;
    return {
      exerciseName: cleanLine.slice(0, startOffset).trim(),
      prescriptionRaw: cleanLine.slice(startOffset).trim(),
    };
  }

  return { exerciseName: cleanLine.trim(), prescriptionRaw: "" };
}

function extractBracketTags(line: string): { cleanLine: string; tags: ParsedTagMetadata } {
  const rawTags: string[] = [];
  const cleanLine = line
    .replace(/\[([^\]]+)\]/g, (_, inner: string) => {
      rawTags.push(inner);
      return " ";
    })
    .replace(/\s+/g, " ")
    .trim();
  return { cleanLine, tags: parseTagTokens(rawTags) };
}

function parseBlockHeaderLine(
  line: string,
): { title: string; rounds: number; intervalSeconds: number; tags: ParsedTagMetadata } | null {
  const { cleanLine, tags } = extractBracketTags(line);
  const withoutColon = cleanLine.replace(/:$/, "").trim();
  const match = withoutColon.match(
    /^(.*?)\s+(\d+)\s*[xX×]\s*(\d+(?:\.\d+)?\s*(?:m|min|mins|minute|minutes|s|sec|secs|second|seconds)(?:\s*\d+(?:\.\d+)?\s*(?:s|sec|secs|second|seconds))?)$/i,
  );
  if (!match) return null;
  const title = (match[1] ?? "").trim();
  const rounds = Math.max(1, Number(match[2]));
  const intervalSeconds = parseIntervalDurationSeconds(match[3] ?? "");
  if (!title || intervalSeconds === null) return null;
  return { title, rounds, intervalSeconds, tags };
}

function parseRestTransitionLine(line: string): number | null {
  const { cleanLine } = extractBracketTags(line);
  const match = cleanLine.match(
    /^(?:rest|transition(?:\s+rest)?)\s*[:=-]?\s*(\d+(?:\.\d+)?\s*(?:m|min|mins|minute|minutes|s|sec|secs|second|seconds)(?:\s*\d+(?:\.\d+)?\s*(?:s|sec|secs|second|seconds))?)$/i,
  );
  if (!match) return null;
  return parseIntervalDurationSeconds(match[1] ?? "");
}

function adjustIntervalWithCadence(
  baseSeconds: number | null,
  cadenceSecondsDelta = 0,
  cadenceScale = 1,
): number | null {
  if (baseSeconds === null || baseSeconds <= 0) return null;
  const safeScale = Number.isFinite(cadenceScale) && cadenceScale > 0 ? cadenceScale : 1;
  const safeDelta = Number.isFinite(cadenceSecondsDelta) ? cadenceSecondsDelta : 0;
  return Math.max(5, Math.round(baseSeconds * safeScale + safeDelta));
}

function buildEffortLabel(
  meta: ResolvedExerciseMetadata,
  isTimed: boolean,
  explicitRir: number | undefined,
  representativePercent: number | null,
): string {
  if (meta.effortMode === "DE") {
    if (meta.deSubType === "DE_plyo") return "DE · Plyo";
    if (meta.deSubType === "DE_ballistic") return "DE · Ballistic";
    return "DE · Loaded";
  }
  if (isTimed && representativePercent === null) {
    return `Time · ${meta.effortMode}`;
  }
  if (explicitRir !== undefined) {
    return `${meta.effortMode} · ${explicitRir} RIR`;
  }
  if (meta.effortMode === "ME") return "ME";
  return "RE";
}

function expandEntriesToRoundCount(
  entries: ParsedSetEntry[],
  targetRounds: number,
): ParsedSetEntry[] {
  const expanded: ParsedSetEntry[] = [];
  for (const entry of entries) {
    for (let i = 0; i < entry.repeatCount; i++) {
      expanded.push({ ...entry, repeatCount: 1 });
    }
  }
  if (expanded.length === 0) {
    return Array.from({ length: Math.max(1, targetRounds) }, () => ({
      percent: null,
      weight: null,
      reps: 5,
      workSeconds: 0,
      repeatCount: 1,
    }));
  }
  if (expanded.length === 1 && targetRounds > 1) {
    return Array.from({ length: targetRounds }, () => ({ ...expanded[0]! }));
  }
  if (expanded.length < targetRounds) {
    const tail = expanded.at(-1)!;
    while (expanded.length < targetRounds) {
      expanded.push({ ...tail });
    }
  }
  return expanded;
}

type DraftExercise = {
  rawLine: string;
  lineNumber: number;
  exerciseName: string;
  entries: ParsedSetEntry[];
  tags: ParsedTagMetadata;
  meta: ResolvedExerciseMetadata;
  isTimed: boolean;
  hasExternalWeight: boolean;
  warnings: string[];
};

type DraftBlock = {
  title: string;
  rounds: number | null;
  baseRoundInterval: number | null;
  tags: ParsedTagMetadata;
  restAfterSeconds: number | null;
  exercises: DraftExercise[];
};

export function parseWorkoutText(
  text: string,
  options: ParseWorkoutTextOptions = {},
): ParseWorkoutTextResult {
  const lines = text.split(/\r?\n/);
  const warnings: string[] = [];
  const errors: string[] = [];
  const draftBlocks: DraftBlock[] = [];
  let currentBlock: DraftBlock | null = null;

  const ensureBlock = (fallbackTitle: string): DraftBlock => {
    if (!currentBlock) {
      currentBlock = {
        title: fallbackTitle,
        rounds: null,
        baseRoundInterval: null,
        tags: {},
        restAfterSeconds: null,
        exercises: [],
      };
      draftBlocks.push(currentBlock);
    }
    return currentBlock;
  };

  lines.forEach((raw, idx) => {
    const lineNumber = idx + 1;
    const trimmed = raw.trim();
    if (!trimmed) return;
    if (trimmed.startsWith("//")) return;

    const restTransition = parseRestTransitionLine(trimmed);
    if (restTransition !== null) {
      if (currentBlock) {
        currentBlock.restAfterSeconds = restTransition;
      } else {
        warnings.push(`Line ${lineNumber}: Rest transition "${trimmed}" ignored before any block.`);
      }
      return;
    }

    const header = parseBlockHeaderLine(trimmed);
    if (header) {
      currentBlock = {
        title: header.title,
        rounds: header.rounds,
        baseRoundInterval: header.intervalSeconds,
        tags: header.tags,
        restAfterSeconds: null,
        exercises: [],
      };
      draftBlocks.push(currentBlock);
      return;
    }

    const { cleanLine, tags: lineTags } = extractBracketTags(trimmed);
    const { exerciseName, prescriptionRaw } = splitExerciseNameAndPrescription(cleanLine);
    if (!exerciseName) {
      errors.push(`Line ${lineNumber}: Missing exercise name in "${trimmed}".`);
      return;
    }

    const block = ensureBlock(`Block ${draftBlocks.length + 1}`);
    const mergedTags: ParsedTagMetadata = { ...block.tags, ...lineTags };
    const lineWarnings: string[] = [];

    const rawTokens = prescriptionRaw
      ? prescriptionRaw
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean)
      : [];

    const parsedEntries: ParsedSetEntry[] = [];
    for (const tok of rawTokens) {
      const entry = parseSingleSetToken(tok);
      if (entry) {
        parsedEntries.push(entry);
      } else {
        lineWarnings.push(`Line ${lineNumber}: Could not parse set token "${tok}".`);
      }
    }

    if (rawTokens.length > 0 && parsedEntries.length === 0) {
      errors.push(
        `Line ${lineNumber}: Could not parse prescription "${prescriptionRaw}" for ${exerciseName}.`,
      );
    }

    const hasExternalWeight = parsedEntries.some((e) => e.weight !== null);
    const isTimed = parsedEntries.length > 0 && parsedEntries.every((e) => e.workSeconds > 0);
    const meta = resolveExerciseMetadataForBuilder(exerciseName, mergedTags, options.library, {
      hasExternalWeight,
      isTimed,
    });

    if (block.rounds !== null && parsedEntries.length > 1 && parsedEntries.length < block.rounds) {
      lineWarnings.push(
        `${exerciseName}: ${parsedEntries.length} sets specified for a ${block.rounds}-round block; repeating last set to match.`,
      );
    }

    block.exercises.push({
      rawLine: raw,
      lineNumber,
      exerciseName,
      entries: parsedEntries,
      tags: mergedTags,
      meta,
      isTimed,
      hasExternalWeight,
      warnings: lineWarnings,
    });
  });

  const blocks: Block[] = [];
  const blockDiagnostics: BuilderBlockDiagnostic[] = [];
  const exerciseDiagnostics: BuilderExerciseDiagnostic[] = [];

  draftBlocks.forEach((draft, blockIndex) => {
    if (draft.exercises.length === 0) {
      warnings.push(`Block "${draft.title}" has no exercises.`);
      return;
    }

    const maxExpandedSets = Math.max(
      1,
      ...draft.exercises.map((ex) => ex.entries.reduce((sum, e) => sum + e.repeatCount, 0)),
    );
    const targetRounds = draft.rounds ?? maxExpandedSets;
    const adjustedInterval = adjustIntervalWithCadence(
      draft.baseRoundInterval,
      options.cadenceSecondsDelta ?? 0,
      options.cadenceScale ?? 1,
    );
    const hasSharedInterval = adjustedInterval !== null && adjustedInterval > 0;

    const builtItems: {
      exercise: string;
      percent: number | null;
      effort: string;
      sets: TrainingSet[];
      meta: ResolvedExerciseMetadata;
      projectedRirs: number[];
      rirOverridden: boolean;
      warnings: string[];
      percents: (number | null)[];
    }[] = draft.exercises.map((ex) => {
      const expanded = expandEntriesToRoundCount(ex.entries, targetRounds);
      const percents = expanded.map((e) => e.percent);
      const numericPercents = percents.filter((p): p is number => p !== null);
      const representativePercent =
        numericPercents.length > 0 ? Math.max(...numericPercents) : null;
      const projectedRirs: number[] = [];
      let rirOverridden = ex.tags.explicitRir !== undefined;

      const sets: TrainingSet[] = expanded.map((entry, setIdx) => {
        const entryRir = entry.explicitRir ?? ex.tags.explicitRir;
        const isManual = entryRir !== undefined;
        if (entry.explicitRir !== undefined) rirOverridden = true;
        const rir = isManual
          ? entryRir
          : projectRirFromIntensity(entry.percent, ex.meta.effortMode, entry.reps, setIdx);
        projectedRirs.push(rir);

        return {
          reps: entry.reps,
          weight: entry.weight,
          weightSource: entry.weight !== null ? "manual" : null,
          done: false,
          interval: hasSharedInterval ? 0 : 0,
          workSeconds: entry.workSeconds,
          ...(entry.percent !== null ? { percent: entry.percent } : {}),
          rir,
          rirManual: isManual,
          ...(entry.externalUnit !== undefined ? { externalUnit: entry.externalUnit } : {}),
        };
      });

      const effort = buildEffortLabel(
        ex.meta,
        ex.isTimed,
        ex.tags.explicitRir,
        representativePercent,
      );

      return {
        exercise: ex.exerciseName,
        percent: representativePercent,
        effort,
        sets,
        meta: ex.meta,
        projectedRirs,
        rirOverridden,
        warnings: [...ex.warnings],
        percents,
      };
    });

    const primary = builtItems[0]!;
    const subItems = builtItems.slice(1);
    const blockId = `builder-b-${blockIndex + 1}-${crypto.randomUUID().slice(0, 8)}`;

    const block: Block = {
      id: blockId,
      title: draft.title,
      exercise: primary.exercise,
      percent: primary.percent,
      effort: primary.effort,
      effortMode: primary.meta.effortMode,
      ...(primary.meta.deSubType !== undefined ? { deSubType: primary.meta.deSubType } : {}),
      eTier: primary.meta.eTier,
      fStruct: primary.meta.fStruct,
      mTier: primary.meta.mTier,
      isUnilateral: primary.meta.isUnilateral,
      implementCount: primary.meta.implementCount,
      ...(primary.meta.plyoRating !== undefined ? { plyoRating: primary.meta.plyoRating } : {}),
      roundInterval: adjustedInterval,
      ...(draft.restAfterSeconds !== null ? { restAfterSeconds: draft.restAfterSeconds } : {}),
      sets: primary.sets,
      ...(subItems.length > 0
        ? {
            subExercises: subItems.map((sub, subIdx): SubExercise => ({
              id: `${blockId}-sub-${subIdx + 1}`,
              exercise: sub.exercise,
              percent: sub.percent,
              effort: sub.effort,
              effortMode: sub.meta.effortMode,
              ...(sub.meta.deSubType !== undefined ? { deSubType: sub.meta.deSubType } : {}),
              eTier: sub.meta.eTier,
              fStruct: sub.meta.fStruct,
              mTier: sub.meta.mTier,
              isUnilateral: sub.meta.isUnilateral,
              implementCount: sub.meta.implementCount,
              ...(sub.meta.plyoRating !== undefined ? { plyoRating: sub.meta.plyoRating } : {}),
              sets: sub.sets,
            })),
          }
        : {}),
    };
    blocks.push(block);

    const blockExDiagnostics: BuilderExerciseDiagnostic[] = builtItems.map((item) => ({
      blockIndex,
      blockTitle: draft.title,
      exercise: item.exercise,
      effortMode: item.meta.effortMode,
      ...(item.meta.deSubType !== undefined ? { deSubType: item.meta.deSubType } : {}),
      ...(item.meta.plyoRating !== undefined ? { plyoRating: item.meta.plyoRating } : {}),
      isUnilateral: item.meta.isUnilateral,
      implementCount: item.meta.implementCount,
      eTier: item.meta.eTier,
      fStruct: item.meta.fStruct,
      mTier: item.meta.mTier,
      setCount: item.sets.length,
      percents: item.percents,
      projectedRirs: item.projectedRirs,
      rirOverridden: item.rirOverridden,
      hasMissing1RM: false,
      resolvedWeights: item.sets.map((s) => s.weight),
      externalLoads: item.sets
        .filter((s) => s.weight !== null && s.externalUnit !== undefined)
        .map((s) => ({ weight: s.weight!, unit: s.externalUnit! })),
      warnings: item.warnings,
    }));

    blockDiagnostics.push({
      blockIndex,
      title: draft.title,
      rounds: targetRounds,
      baseRoundIntervalSeconds: draft.baseRoundInterval,
      roundIntervalSeconds: adjustedInterval,
      restAfterSeconds: draft.restAfterSeconds,
      sharedTimer: hasSharedInterval,
      exercises: blockExDiagnostics,
    });
    exerciseDiagnostics.push(...blockExDiagnostics);
  });

  const baseWorkout: Workout = {
    id: options.workoutId ?? crypto.randomUUID(),
    name: options.workoutName?.trim() || "Custom Workout",
    category: options.category?.trim() || "Strength",
    blocks,
  };

  const resolvedWorkout = options.athlete
    ? applyAthleteWeights(baseWorkout, options.athlete, false)
    : baseWorkout;

  // Populate athlete-resolved weights & missing-1RM diagnostics safely
  resolvedWorkout.blocks.forEach((block, bIdx) => {
    const bDiag = blockDiagnostics[bIdx];
    if (!bDiag) return;
    blockWorkItems(block).forEach((item, iIdx) => {
      const eDiag = bDiag.exercises[iIdx];
      if (!eDiag) return;
      eDiag.resolvedWeights = item.sets.map((s) => s.weight);
      const hasPercent = item.sets.some((s) => (s.percent ?? item.percent) !== null);
      const max = options.athlete ? exerciseMax(options.athlete.maxes, item.exercise) : undefined;
      if (hasPercent && options.athlete && (max === undefined || max <= 0)) {
        eDiag.hasMissing1RM = true;
        eDiag.warnings.push(
          `${item.exercise}: No saved 1RM for ${options.athlete.name} — weights left blank/open; stress projected from %1RM.`,
        );
      } else if (
        !hasPercent &&
        item.sets.every((s) => s.weight === null) &&
        eDiag.effortMode !== "DE" &&
        eDiag.eTier > 0 &&
        !item.sets.every((s) => s.workSeconds > 0)
      ) {
        eDiag.warnings.push(
          `${item.exercise}: Open load (no %1RM or lb/kg specified) — mechanical stress remains 0 until loaded.`,
        );
      }
      warnings.push(...eDiag.warnings);
    });
  });

  const referenceAthlete: Athlete = options.athlete ?? {
    id: "preview-default",
    name: "Reference Athlete",
    initials: "RA",
    sport: "Strength",
    dob: "1998-01-01",
    bodyweight: 185,
    unit: "lb",
    roundingIncrement: 5,
    program: "",
    maxes: {},
    color: "mint",
  };

  const workload = calculateWorkload(
    resolvedWorkout,
    referenceAthlete,
    "planned",
    options.library ?? [],
  );

  return {
    workout: resolvedWorkout,
    blocks: blockDiagnostics,
    exercises: exerciseDiagnostics,
    workload,
    warnings: Array.from(new Set(warnings)),
    errors,
  };
}

function formatDurationCompact(seconds: number): string {
  const safe = Math.max(1, Math.round(seconds));
  if (safe % 60 === 0) return `${safe / 60}m`;
  if (safe > 60) {
    const mins = Math.floor(safe / 60);
    const secs = safe % 60;
    return `${mins}m${secs}s`;
  }
  return `${safe}s`;
}

export function serializeWorkoutToText(workout: Workout): string {
  const lines: string[] = [];
  workout.blocks.forEach((block, blockIndex) => {
    if (isRestBlock(block)) {
      lines.push(`Rest ${formatDurationCompact(block.restSeconds ?? 60)}`);
      if (blockIndex < workout.blocks.length - 1) lines.push("");
      return;
    }
    const title = block.title?.trim() || `Block ${blockIndex + 1}`;
    if (isListBlock(block)) {
      lines.push(`${title} [list]`);
    } else {
      const rounds = Math.max(1, block.sets.length);
      if (block.roundInterval && block.roundInterval > 0) {
        lines.push(`${title} ${rounds}x${formatDurationCompact(block.roundInterval)}`);
      } else if (block.sets[0]?.interval && block.sets[0].interval > 0) {
        lines.push(`${title} ${rounds}x${formatDurationCompact(block.sets[0].interval)}`);
      } else {
        lines.push(`${title} ${rounds}x60s`);
      }
    }

    blockWorkItems(block).forEach((item) => {
      const tokens = item.sets.map((set) => {
        const pct = set.percent !== undefined ? set.percent : item.percent;
        if (set.workSeconds > 0 && pct === null) {
          return `x${formatDurationCompact(set.workSeconds)}`;
        }
        if (pct !== null) {
          return `${pct}%x${set.reps}`;
        }
        if (set.weight !== null && set.weightSource === "manual") {
          const unit = set.externalUnit ?? "lb";
          return `${set.weight}${unit}x${set.reps}`;
        }
        return `x${set.reps}`;
      });
      const uniqueTokens = Array.from(new Set(tokens));
      const prescription = uniqueTokens.length === 1 ? uniqueTokens[0]! : tokens.join(", ");

      const tagList: string[] = [];
      if (item.deSubType) tagList.push(item.deSubType);
      else if (item.effortMode) tagList.push(item.effortMode);
      if (item.plyoRating !== undefined) tagList.push(`p=${item.plyoRating}`);
      const rirMatch = item.effort.match(/(\d+(?:\.\d+)?)\s*RIR/i);
      if (rirMatch) tagList.push(`${rirMatch[1]} RIR`);
      const tagSuffix = tagList.length ? ` [${tagList.join(", ")}]` : "";

      lines.push(`${item.exercise} ${prescription}${tagSuffix}`);
    });

    if (
      block.restAfterSeconds &&
      block.restAfterSeconds > 0 &&
      blockIndex < workout.blocks.length - 1
    ) {
      lines.push("");
      lines.push(`Rest ${formatDurationCompact(block.restAfterSeconds)}`);
    }
    if (blockIndex < workout.blocks.length - 1) lines.push("");
  });

  return lines.join("\n").trim();
}

export function applyWorkoutCadenceAdjustment(
  workout: Workout,
  options: { cadenceSecondsDelta?: number; cadenceScale?: number },
): Workout {
  const next = cloneWorkout(workout);
  next.blocks.forEach((block) => {
    if (isRestBlock(block)) return;
    if (!isListBlock(block) && block.roundInterval && block.roundInterval > 0) {
      block.roundInterval = adjustIntervalWithCadence(
        block.roundInterval,
        options.cadenceSecondsDelta ?? 0,
        options.cadenceScale ?? 1,
      );
    } else {
      block.sets.forEach((set) => {
        if (set.interval > 0) {
          set.interval =
            adjustIntervalWithCadence(
              set.interval,
              options.cadenceSecondsDelta ?? 0,
              options.cadenceScale ?? 1,
            ) ?? set.interval;
        }
      });
    }
  });
  return next;
}

export function applyProgramProgression(workout: Workout, options: ProgressionOptions): Workout {
  const next = cloneWorkout(workout);
  const percentDelta = options.deload ? (options.percentDelta ?? -10) : (options.percentDelta ?? 0);
  const repsDelta = options.deload ? (options.repsDelta ?? 0) : (options.repsDelta ?? 0);
  const workSecondsDelta = options.workSecondsDelta ?? 0;
  const setsDelta = options.deload ? (options.setsDelta ?? -1) : (options.setsDelta ?? 0);
  const roundIntervalDelta = options.roundIntervalDelta ?? 0;

  next.blocks.forEach((block) => {
    if (isRestBlock(block)) return;
    if (roundIntervalDelta !== 0) {
      if (!isListBlock(block) && block.roundInterval && block.roundInterval > 0) {
        block.roundInterval = Math.max(10, block.roundInterval + roundIntervalDelta);
      } else {
        block.sets.forEach((s) => {
          if (s.interval > 0) s.interval = Math.max(10, s.interval + roundIntervalDelta);
        });
      }
    }

    const adjustItemSets = (item: {
      kind?: "exercise" | "rest" | "work" | undefined;
      percent: number | null;
      effortMode?: BuilderEffortMode | undefined;
      sets: TrainingSet[];
    }) => {
      if (isRestBlockItem(item)) return;
      if (setsDelta > 0) {
        for (let i = 0; i < setsDelta; i++) {
          const template = item.sets.at(-1) ?? {
            reps: 5,
            weight: null,
            weightSource: null,
            done: false,
            interval: 0,
            workSeconds: 0,
          };
          item.sets.push(structuredClone(template));
        }
      } else if (setsDelta < 0) {
        const targetLen = Math.max(1, item.sets.length + setsDelta);
        if (item.sets.length > targetLen) {
          item.sets.splice(targetLen);
        }
      }

      if (percentDelta !== 0) {
        if (item.percent !== null) {
          item.percent = Math.max(
            20,
            Math.min(120, Number((item.percent + percentDelta).toFixed(1))),
          );
        }
        item.sets.forEach((set, sIdx) => {
          const basePct = set.percent !== undefined ? set.percent : null;
          if (basePct !== null) {
            set.percent = Math.max(20, Math.min(120, Number((basePct + percentDelta).toFixed(1))));
            set.weight = null;
            set.weightSource = null;
            if (item.effortMode && !isSetRirManual(set)) {
              set.rir = projectRirFromIntensity(set.percent, item.effortMode, set.reps, sIdx);
              set.rirManual = false;
            }
          } else if (set.weight !== null && set.weightSource === "manual") {
            const factor = Math.max(0.4, 1 + percentDelta / 100);
            set.weight = Math.max(1, Math.round(set.weight * factor));
          }
        });
      }

      item.sets.forEach((set) => {
        if (set.workSeconds > 0 && workSecondsDelta !== 0) {
          set.workSeconds = Math.max(5, set.workSeconds + workSecondsDelta);
        } else if (set.workSeconds === 0 && repsDelta !== 0) {
          set.reps = Math.max(1, set.reps + repsDelta);
        } else if (
          options.deload &&
          set.percent === undefined &&
          item.percent === null &&
          set.reps >= 4 &&
          set.workSeconds === 0
        ) {
          // Mild volume taper on non-percentage accessories if no explicit rep delta
          set.reps = Math.max(2, Math.round(set.reps * 0.8));
        }
      });
    };

    adjustItemSets(block);
    block.subExercises?.forEach((sub) => adjustItemSets(sub));
  });

  return next;
}

export function swapExerciseInBlock(
  block: Block,
  itemIndex: number,
  nextExerciseName: string,
  library: Exercise[] = [],
  coachExerciseDefaults?: Record<string, CoachExerciseAttributeToken[]>,
): Block {
  const cleanName = nextExerciseName.trim();
  if (!cleanName || isRestBlock(block)) return block;
  const items = blockItems(block);
  const target = items[itemIndex];
  if (!target || isRestBlockItem(target)) return block;

  const saved = findExerciseInLibrary(library, cleanName);
  const coachOverride = saved ? (coachExerciseDefaults?.[saved.id] ?? null) : null;
  const hasExplicitDefaultAttrs = Boolean(
    (coachOverride && coachOverride.length > 0) ||
      (saved?.defaultAttributes && saved.defaultAttributes.length > 0),
  );
  const effectiveAttrs = saved
    ? coachTokensToBuilderAttrs(resolveEffectiveDefaultAttributes(saved, coachOverride))
    : null;
  const preMeta = resolveExerciseMetadataForBuilder(cleanName, {}, library);
  const isMP =
    preMeta.effortMode === "MP" || saved?.defaultEffort === "Movement Prep (MP)";
  const targetIsTime =
    !isMP &&
    (saved
      ? saved.loadBasis === "time_only" || saved.defaultEffort === "Isometric / Mobility"
      : /\b(stretch|windmill|plank|hold)\b/i.test(cleanName));
  const rawLoadType = saved?.defaultLoadType?.trim().toLowerCase();
  const hasMetadataWeight = Boolean(
    saved?.requiresWeight === true ||
      saved?.loadBasis === "external_only" ||
      (rawLoadType && rawLoadType !== "none"),
  );
  const targetBasis = saved ? saved.loadBasis : targetIsTime ? "time_only" : "external_only";

  const meta = resolveExerciseMetadataForBuilder(cleanName, {}, library, {
    isTimed: isMP || targetIsTime,
  });
  const loadKind: "percent" | "external" | "reps" | "time" =
    hasExplicitDefaultAttrs && effectiveAttrs
      ? effectiveAttrs.includes("percent")
        ? "percent"
        : effectiveAttrs.includes("weight")
          ? "external"
          : effectiveAttrs.includes("time") || (isMP && effectiveAttrs.includes("interval"))
            ? "time"
            : "reps"
      : isMP
        ? "time"
        : targetIsTime
          ? "time"
          : targetBasis === "1rm"
            ? "percent"
            : meta.deSubType === "DE_plyo"
              ? "reps"
              : hasMetadataWeight
                ? "external"
                : "reps";

  const effort = isMP
    ? "MP"
    : meta.effortMode === "DE"
      ? meta.deSubType === "DE_plyo"
        ? "DE · Plyo"
        : meta.deSubType === "DE_ballistic"
          ? "DE · Ballistic"
          : "DE · Loaded"
      : loadKind === "time"
        ? `Time · ${meta.effortMode}`
        : meta.effortMode;

  const fallbackReps = meta.effortMode === "DE" ? 5 : 8;
  const defaultMpInterval = resolveDefaultMpIntervalSeconds(
    saved,
    DEFAULT_MP_WORK_SECONDS,
    DEFAULT_MP_REST_SECONDS,
  );
  const nextSets: TrainingSet[] = target.sets.map((s, sIdx) => {
    const baseSet: TrainingSet = {
      reps: s.reps,
      weight: null,
      weightSource: null,
      done: false,
      interval: s.interval,
      workSeconds: 0,
      ...(s.testMode ? { testMode: s.testMode } : {}),
      ...(s.isTestSet ? { isTestSet: true } : {}),
    };

    if (isMP) {
      const nextInt =
        s.interval > 0
          ? s.interval
          : s.intervalSec && s.intervalSec > 0
            ? s.intervalSec
            : defaultMpInterval;
      return {
        ...baseSet,
        reps: 1,
        interval: nextInt,
        intervalSec: nextInt,
        workSeconds: 0,
        rir: 5,
        rirManual: false,
      };
    }

    if (loadKind === "time") {
      const workSec = s.workSeconds > 0 ? s.workSeconds : 20;
      return {
        ...baseSet,
        reps: 1,
        workSeconds: workSec,
        rir: projectRirFromIntensity(null, meta.effortMode, 1, sIdx),
        rirManual: false,
      };
    }

    const adaptedReps =
      s.workSeconds > 0 && s.reps <= 1 ? fallbackReps : Math.max(1, s.reps || fallbackReps);

    if (loadKind === "percent") {
      const existingPct = s.percent !== undefined ? s.percent : target.percent;
      const pct = existingPct !== null && Number.isFinite(existingPct) ? existingPct : 75;
      return {
        ...baseSet,
        reps: adaptedReps,
        percent: pct,
        rir: projectRirFromIntensity(pct, meta.effortMode, adaptedReps, sIdx),
        rirManual: false,
      };
    }

    if (loadKind === "external") {
      const hasCompatibleManualWeight =
        s.weight !== null && (s.weightSource === "manual" || target.percent === null);
      return {
        ...baseSet,
        reps: adaptedReps,
        weight: hasCompatibleManualWeight ? s.weight : null,
        weightSource: hasCompatibleManualWeight ? (s.weightSource ?? "manual") : null,
        externalUnit: s.externalUnit ?? "lb",
        rir: projectRirFromIntensity(null, meta.effortMode, adaptedReps, sIdx),
        rirManual: false,
      };
    }

    // loadKind === 'reps' (bodyweight / plyometrics)
    return {
      ...baseSet,
      reps: adaptedReps,
      rir: projectRirFromIntensity(null, meta.effortMode, adaptedReps, sIdx),
      rirManual: false,
    };
  });

  const nextPercent =
    loadKind === "percent"
      ? target.percent !== null && Number.isFinite(target.percent)
        ? target.percent
        : 75
      : null;

  if (target.isPrimary) {
    const nextBlock: Block = {
      ...block,
      exercise: cleanName,
      percent: nextPercent,
      effort,
      effortMode: isMP ? "MP" : meta.effortMode,
      eTier: isMP ? 0 : meta.eTier,
      fStruct: isMP ? 0 : meta.fStruct,
      mTier: isMP ? 0.25 : meta.mTier,
      isUnilateral: meta.isUnilateral,
      implementCount: meta.implementCount,
      sets: nextSets,
    };
    if (!isMP && meta.deSubType !== undefined) nextBlock.deSubType = meta.deSubType;
    else delete nextBlock.deSubType;
    if (!isMP && meta.plyoRating !== undefined) nextBlock.plyoRating = meta.plyoRating;
    else delete nextBlock.plyoRating;
    if (hasExplicitDefaultAttrs && effectiveAttrs && effectiveAttrs.length > 0) {
      nextBlock.attributes = effectiveAttrs;
    } else if (isMP) {
      nextBlock.attributes = ["interval"];
    } else {
      delete nextBlock.attributes;
    }
    return nextBlock;
  }

  if (target.subIndex !== null && block.subExercises?.[target.subIndex]) {
    return {
      ...block,
      subExercises: block.subExercises.map((sub, sIdx) => {
        if (sIdx !== target.subIndex) return sub;
        const nextSub: SubExercise = {
          ...sub,
          exercise: cleanName,
          percent: nextPercent,
          effort,
          effortMode: isMP ? "MP" : meta.effortMode,
          eTier: isMP ? 0 : meta.eTier,
          fStruct: isMP ? 0 : meta.fStruct,
          mTier: isMP ? 0.25 : meta.mTier,
          isUnilateral: meta.isUnilateral,
          implementCount: meta.implementCount,
          sets: nextSets,
        };
        if (!isMP && meta.deSubType !== undefined) nextSub.deSubType = meta.deSubType;
        else delete nextSub.deSubType;
        if (!isMP && meta.plyoRating !== undefined) nextSub.plyoRating = meta.plyoRating;
        else delete nextSub.plyoRating;
        if (hasExplicitDefaultAttrs && effectiveAttrs && effectiveAttrs.length > 0) {
          nextSub.attributes = effectiveAttrs;
        } else if (isMP) {
          nextSub.attributes = ["interval"];
        } else {
          delete nextSub.attributes;
        }
        return nextSub;
      }),
    };
  }

  return block;
}

export const EFFORT_PRESET_OPTIONS: {
  key: EffortPresetKey;
  label: string;
  defaultAttributes: ExerciseAttributeKey[];
}[] = [
  { key: "max_effort", label: "Max Effort", defaultAttributes: ["percent", "reps"] },
  {
    key: "de_heavy",
    label: "Dynamic Effort - Heavy",
    defaultAttributes: ["percent", "reps", "interval"],
  },
  {
    key: "de_light",
    label: "Dynamic Effort - Light",
    defaultAttributes: ["weight", "reps", "interval"],
  },
  { key: "de_plyo", label: "Dynamic Effort - Plyometric", defaultAttributes: ["reps", "interval"] },
  {
    key: "repetition_effort",
    label: "Repetition Effort",
    defaultAttributes: ["weight", "reps", "interval"],
  },
  {
    key: "movement",
    label: "Movement Prep (MP)",
    defaultAttributes: ["interval"],
  },
];

export const EXERCISE_ATTRIBUTE_OPTIONS: {
  key: ExerciseAttributeKey;
  label: string;
  shortLabel: string;
}[] = [
  { key: "percent", label: "%1RM", shortLabel: "%1RM" },
  { key: "weight", label: "Weight", shortLabel: "Weight" },
  { key: "reps", label: "Reps", shortLabel: "Reps" },
  { key: "time", label: "Time", shortLabel: "Time" },
  { key: "interval", label: "Interval", shortLabel: "Int" },
  { key: "restInterval", label: "Rest Int", shortLabel: "Rest" },
  { key: "rir", label: "RIR", shortLabel: "RIR" },
];

const CANONICAL_ATTR_ORDER: ExerciseAttributeKey[] = [
  "percent",
  "weight",
  "reps",
  "time",
  "interval",
  "restInterval",
  "rir",
];

function sortExerciseAttributes(attrs: Iterable<ExerciseAttributeKey>): ExerciseAttributeKey[] {
  const set = new Set(attrs);
  return CANONICAL_ATTR_ORDER.filter((k) => set.has(k));
}

export function inferEffortPresetFromItem(item: {
  exercise: string;
  effort: string;
  percent: number | null;
  effortMode?: BuilderEffortMode | undefined;
  deSubType?: BuilderDeSubType | undefined;
  eTier?: number | undefined;
  sets: TrainingSet[];
}): EffortPresetKey {
  if (
    item.effortMode === "MP" ||
    /\bMP\b/.test(item.effort) ||
    /\b(movement|mobility|stretch|warm[- ]?up)\b/i.test(item.effort) ||
    item.eTier === 0 ||
    (item.percent === null &&
      item.sets.length > 0 &&
      item.sets.every((s) => s.workSeconds > 0 && s.weight === null))
  ) {
    return "movement";
  }
  if (item.effortMode === "ME" || /\bME\b/i.test(item.effort)) {
    return "max_effort";
  }
  if (item.effortMode === "DE" || /\bDE\b/i.test(item.effort)) {
    if (item.deSubType === "DE_plyo" || /\bplyo/i.test(item.effort)) return "de_plyo";
    if (item.deSubType === "DE_ballistic" || /\b(ballistic|light)\b/i.test(item.effort)) {
      return "de_light";
    }
    return "de_heavy";
  }
  return "repetition_effort";
}

export function resolveActiveExerciseAttributes(
  item: {
    exercise: string;
    effort: string;
    percent: number | null;
    effortMode?: BuilderEffortMode | undefined;
    deSubType?: BuilderDeSubType | undefined;
    eTier?: number | undefined;
    attributes?: ExerciseAttributeKey[] | undefined;
    sets: TrainingSet[];
  },
  options?: {
    savedExercise?: Exercise | null | undefined;
    coachOverride?: CoachExerciseAttributeToken[] | null | undefined;
  },
): ExerciseAttributeKey[] {
  if (item.attributes && item.attributes.length > 0) {
    return sortExerciseAttributes(item.attributes);
  }
  if (options?.coachOverride?.length || options?.savedExercise?.defaultAttributes?.length) {
    const resolved = coachTokensToBuilderAttrs(
      resolveEffectiveDefaultAttributes(
        options.savedExercise ?? {
          defaultEffort: "Repetition Effort (RE)",
          loadBasis: "external_only",
        },
        options.coachOverride ?? null,
      ),
    );
    if (resolved.length > 0) {
      return sortExerciseAttributes(resolved);
    }
  }
  const isMp =
    item.effortMode === "MP" ||
    /\bMP\b/.test(item.effort) ||
    /\bmovement\s*prep\b/i.test(item.effort);
  if (isMp) {
    return ["interval"];
  }
  const hasPercent =
    item.percent !== null || item.sets.some((s) => s.percent !== undefined && s.percent !== null);
  const hasManualWeight =
    !hasPercent &&
    item.sets.some(
      (s) => (s.weight !== null && s.weightSource === "manual") || s.externalUnit !== undefined,
    );
  const isTime =
    !hasPercent &&
    !hasManualWeight &&
    ((item.sets.length > 0 && item.sets.every((s) => s.workSeconds > 0)) ||
      /\b(mobility|time|stretch|hold|duration)\b/i.test(item.effort) ||
      /\b(stretch|windmill|plank|hold)\b/i.test(item.exercise));
  const isPlyo =
    !hasPercent &&
    !hasManualWeight &&
    (item.deSubType === "DE_plyo" || /\b(contacts|plyo)\b/i.test(item.effort));
  const hasInterval = item.sets.some((s) => s.interval > 0);
  const hasRestInterval = item.sets.some((s) => (s.restIntervalSec ?? 0) > 0);
  const hasExplicitRir = /\bRIR\b/i.test(item.effort);

  const inferred: ExerciseAttributeKey[] = [];
  if (hasPercent) inferred.push("percent", "reps");
  else if (isTime) inferred.push("time");
  else if (isPlyo) inferred.push("reps");
  else inferred.push("weight", "reps");

  if (hasInterval) inferred.push("interval");
  if (hasRestInterval) inferred.push("restInterval");
  if (hasExplicitRir) inferred.push("rir");
  return sortExerciseAttributes(inferred);
}

type EditableBlockItemFields = {
  exercise: string;
  percent: number | null;
  effort: string;
  effortMode?: BuilderEffortMode | undefined;
  deSubType?: BuilderDeSubType | undefined;
  eTier?: number | undefined;
  fStruct?: number | undefined;
  mTier?: number | undefined;
  isUnilateral?: boolean | undefined;
  implementCount?: (1 | 2) | undefined;
  plyoRating?: number | undefined;
  attributes?: ExerciseAttributeKey[] | undefined;
  sets: TrainingSet[];
};

function updateItemInBlock(
  block: Block,
  target: BlockItem,
  updater: (item: EditableBlockItemFields) => EditableBlockItemFields,
): Block {
  if (target.isPrimary) {
    const updated = updater({
      exercise: block.exercise,
      percent: block.percent,
      effort: block.effort,
      effortMode: block.effortMode,
      deSubType: block.deSubType,
      eTier: block.eTier,
      fStruct: block.fStruct,
      mTier: block.mTier,
      isUnilateral: block.isUnilateral,
      implementCount: block.implementCount,
      plyoRating: block.plyoRating,
      attributes: block.attributes,
      sets: block.sets,
    });
    const nextBlock: Block = {
      ...block,
      exercise: updated.exercise,
      percent: updated.percent,
      effort: updated.effort,
      sets: updated.sets,
    };
    if (updated.effortMode !== undefined) nextBlock.effortMode = updated.effortMode;
    else delete nextBlock.effortMode;
    if (updated.deSubType !== undefined) nextBlock.deSubType = updated.deSubType;
    else delete nextBlock.deSubType;
    if (updated.eTier !== undefined) nextBlock.eTier = updated.eTier;
    else delete nextBlock.eTier;
    if (updated.fStruct !== undefined) nextBlock.fStruct = updated.fStruct;
    else delete nextBlock.fStruct;
    if (updated.mTier !== undefined) nextBlock.mTier = updated.mTier;
    else delete nextBlock.mTier;
    if (updated.isUnilateral !== undefined) nextBlock.isUnilateral = updated.isUnilateral;
    else delete nextBlock.isUnilateral;
    if (updated.implementCount !== undefined) nextBlock.implementCount = updated.implementCount;
    else delete nextBlock.implementCount;
    if (updated.plyoRating !== undefined) nextBlock.plyoRating = updated.plyoRating;
    else delete nextBlock.plyoRating;
    if (updated.attributes !== undefined) nextBlock.attributes = updated.attributes;
    else delete nextBlock.attributes;
    return nextBlock;
  }

  if (target.subIndex !== null && block.subExercises?.[target.subIndex]) {
    return {
      ...block,
      subExercises: block.subExercises.map((sub, sIdx) => {
        if (sIdx !== target.subIndex) return sub;
        const updated = updater({
          exercise: sub.exercise,
          percent: sub.percent,
          effort: sub.effort,
          effortMode: sub.effortMode,
          deSubType: sub.deSubType,
          eTier: sub.eTier,
          fStruct: sub.fStruct,
          mTier: sub.mTier,
          isUnilateral: sub.isUnilateral,
          implementCount: sub.implementCount,
          plyoRating: sub.plyoRating,
          attributes: sub.attributes,
          sets: sub.sets,
        });
        const nextSub: SubExercise = {
          ...sub,
          exercise: updated.exercise,
          percent: updated.percent,
          effort: updated.effort,
          sets: updated.sets,
        };
        if (updated.effortMode !== undefined) nextSub.effortMode = updated.effortMode;
        else delete nextSub.effortMode;
        if (updated.deSubType !== undefined) nextSub.deSubType = updated.deSubType;
        else delete nextSub.deSubType;
        if (updated.eTier !== undefined) nextSub.eTier = updated.eTier;
        else delete nextSub.eTier;
        if (updated.fStruct !== undefined) nextSub.fStruct = updated.fStruct;
        else delete nextSub.fStruct;
        if (updated.mTier !== undefined) nextSub.mTier = updated.mTier;
        else delete nextSub.mTier;
        if (updated.isUnilateral !== undefined) nextSub.isUnilateral = updated.isUnilateral;
        else delete nextSub.isUnilateral;
        if (updated.implementCount !== undefined) nextSub.implementCount = updated.implementCount;
        else delete nextSub.implementCount;
        if (updated.plyoRating !== undefined) nextSub.plyoRating = updated.plyoRating;
        else delete nextSub.plyoRating;
        if (updated.attributes !== undefined) nextSub.attributes = updated.attributes;
        else delete nextSub.attributes;
        return nextSub;
      }),
    };
  }
  return block;
}

export function applyEffortPresetToBlockItem(
  block: Block,
  itemIndex: number,
  preset: EffortPresetKey,
  library: Exercise[] = [],
): Block {
  if (isRestBlock(block)) return block;
  const target = blockItems(block)[itemIndex];
  if (!target || isRestBlockItem(target)) return block;

  const baseMeta = resolveExerciseMetadataForBuilder(target.exercise, {}, library);
  const restoredETier = baseMeta.eTier > 0 ? baseMeta.eTier : 1.0;
  const restoredMTier = baseMeta.mTier > 0 ? baseMeta.mTier : 1.0;
  const currentAttrs = resolveActiveExerciseAttributes(target);

  return updateItemInBlock(block, target, (current) => {
    if (preset === "movement") {
      const savedExercise = findExerciseInLibrary(library, target.exercise);
      const attributes: ExerciseAttributeKey[] = ["interval"];
      const defaultMpInterval = resolveDefaultMpIntervalSeconds(
        savedExercise,
        DEFAULT_MP_WORK_SECONDS,
        DEFAULT_MP_REST_SECONDS,
      );
      const nextSets: TrainingSet[] = current.sets.map((s) => {
        const {
          percent: _p,
          externalUnit: _u,
          workIntervalSec: _wi,
          restIntervalSec: _ri,
          ...rest
        } = s;
        const nextInterval =
          s.interval > 0
            ? s.interval
            : s.intervalSec && s.intervalSec > 0
              ? s.intervalSec
              : defaultMpInterval;
        return {
          ...rest,
          weight: null,
          weightSource: null,
          reps: Math.max(1, s.reps || 1),
          workSeconds: 0,
          interval: nextInterval,
          intervalSec: nextInterval,
          rir: 5,
          rirManual: false,
        };
      });
      return {
        ...current,
        percent: null,
        effort: "MP",
        effortMode: "MP",
        deSubType: undefined,
        eTier: 0,
        fStruct: 0,
        mTier: 0.25,
        isUnilateral: current.isUnilateral ?? baseMeta.isUnilateral,
        implementCount: current.implementCount ?? baseMeta.implementCount,
        attributes,
        sets: nextSets,
      };
    }

    if (preset === "max_effort") {
      const attributes: ExerciseAttributeKey[] = ["percent", "reps"];
      const nextSets: TrainingSet[] = current.sets.map((s, sIdx) => {
        const { externalUnit: _u, ...rest } = s;
        const rawPct = s.percent !== undefined ? s.percent : current.percent;
        const pct = rawPct !== null && Number.isFinite(rawPct) && rawPct > 0 ? rawPct : 85;
        const reps = Math.max(1, s.workSeconds > 0 ? 3 : s.reps || 3);
        return {
          ...rest,
          weight: null,
          weightSource: null,
          percent: pct,
          reps,
          workSeconds: 0,
          interval: 0,
          rir: projectRirFromIntensity(pct, "ME", reps, sIdx),
          rirManual: false,
        };
      });
      const maxPct = Math.max(...nextSets.map((s) => s.percent ?? 85));
      return {
        ...current,
        percent: maxPct,
        effort: "ME",
        effortMode: "ME",
        deSubType: undefined,
        eTier: current.eTier && current.eTier > 0 ? current.eTier : restoredETier,
        fStruct: current.fStruct && current.fStruct > 0 ? current.fStruct : baseMeta.fStruct,
        mTier: current.mTier && current.mTier > 0.25 ? current.mTier : restoredMTier,
        isUnilateral: current.isUnilateral ?? baseMeta.isUnilateral,
        implementCount: current.implementCount ?? baseMeta.implementCount,
        attributes,
        sets: nextSets,
      };
    }

    if (preset === "de_heavy") {
      const attributes: ExerciseAttributeKey[] = ["percent", "reps", "interval"];
      const nextSets: TrainingSet[] = current.sets.map((s, sIdx) => {
        const { externalUnit: _u, ...rest } = s;
        const rawPct = s.percent !== undefined ? s.percent : current.percent;
        const pct = rawPct !== null && Number.isFinite(rawPct) && rawPct > 0 ? rawPct : 55;
        const reps = Math.max(1, s.workSeconds > 0 ? 3 : s.reps || 3);
        return {
          ...rest,
          weight: null,
          weightSource: null,
          percent: pct,
          reps,
          workSeconds: 0,
          interval: s.interval > 0 ? s.interval : 60,
          rir: projectRirFromIntensity(pct, "DE", reps, sIdx),
          rirManual: false,
        };
      });
      const maxPct = Math.max(...nextSets.map((s) => s.percent ?? 55));
      return {
        ...current,
        percent: maxPct,
        effort: "DE · Loaded",
        effortMode: "DE",
        deSubType: "DE_loaded",
        eTier: current.eTier && current.eTier > 0 ? current.eTier : restoredETier,
        fStruct: current.fStruct && current.fStruct > 0 ? current.fStruct : baseMeta.fStruct,
        mTier: current.mTier && current.mTier > 0.25 ? current.mTier : restoredMTier,
        isUnilateral: current.isUnilateral ?? baseMeta.isUnilateral,
        implementCount: current.implementCount ?? baseMeta.implementCount,
        attributes,
        sets: nextSets,
      };
    }

    if (preset === "de_light") {
      const attributes: ExerciseAttributeKey[] = ["weight", "reps", "interval"];
      const nextSets: TrainingSet[] = current.sets.map((s, sIdx) => {
        const { percent: _p, ...rest } = s;
        const keepManual =
          s.weight !== null && (s.weightSource === "manual" || current.percent === null);
        const reps = Math.max(1, s.workSeconds > 0 ? 5 : s.reps || 5);
        return {
          ...rest,
          weight: keepManual ? s.weight : null,
          weightSource: keepManual ? (s.weightSource ?? "manual") : null,
          externalUnit: s.externalUnit ?? "lb",
          reps,
          workSeconds: 0,
          interval: s.interval > 0 ? s.interval : 60,
          rir: projectRirFromIntensity(null, "DE", reps, sIdx),
          rirManual: false,
        };
      });
      return {
        ...current,
        percent: null,
        effort: "DE · Ballistic",
        effortMode: "DE",
        deSubType: "DE_ballistic",
        eTier: current.eTier && current.eTier > 0 ? current.eTier : restoredETier,
        fStruct: current.fStruct && current.fStruct > 0 ? current.fStruct : baseMeta.fStruct,
        mTier: current.mTier && current.mTier > 0.25 ? current.mTier : restoredMTier,
        isUnilateral: current.isUnilateral ?? baseMeta.isUnilateral,
        implementCount: current.implementCount ?? baseMeta.implementCount,
        attributes,
        sets: nextSets,
      };
    }

    if (preset === "de_plyo") {
      const attributes: ExerciseAttributeKey[] = ["reps", "interval"];
      const nextSets: TrainingSet[] = current.sets.map((s, sIdx) => {
        const { percent: _p, externalUnit: _u, ...rest } = s;
        const reps = Math.max(1, s.workSeconds > 0 ? 5 : s.reps || 5);
        return {
          ...rest,
          weight: null,
          weightSource: null,
          reps,
          workSeconds: 0,
          interval: s.interval > 0 ? s.interval : 60,
          rir: projectRirFromIntensity(null, "DE", reps, sIdx),
          rirManual: false,
        };
      });
      return {
        ...current,
        percent: null,
        effort: "DE · Plyo",
        effortMode: "DE",
        deSubType: "DE_plyo",
        plyoRating: current.plyoRating ?? baseMeta.plyoRating ?? 0.42,
        eTier: current.eTier && current.eTier > 0 ? current.eTier : restoredETier,
        fStruct: current.fStruct && current.fStruct > 0 ? current.fStruct : baseMeta.fStruct,
        mTier: current.mTier && current.mTier > 0.25 ? current.mTier : restoredMTier,
        isUnilateral: current.isUnilateral ?? baseMeta.isUnilateral,
        implementCount: current.implementCount ?? baseMeta.implementCount,
        attributes,
        sets: nextSets,
      };
    }

    // repetition_effort
    const attributes: ExerciseAttributeKey[] = ["weight", "reps", "interval"];
    const nextSets: TrainingSet[] = current.sets.map((s, sIdx) => {
      const { percent: _p, ...rest } = s;
      const keepManual =
        s.weight !== null && (s.weightSource === "manual" || current.percent === null);
      const reps = Math.max(1, s.workSeconds > 0 ? 8 : s.reps || 8);
      return {
        ...rest,
        weight: keepManual ? s.weight : null,
        weightSource: keepManual ? (s.weightSource ?? "manual") : null,
        externalUnit: s.externalUnit ?? "lb",
        reps,
        workSeconds: 0,
        interval: s.interval > 0 ? s.interval : 90,
        rir: projectRirFromIntensity(null, "RE", reps, sIdx),
        rirManual: false,
      };
    });
    return {
      ...current,
      percent: null,
      effort: "RE",
      effortMode: "RE",
      deSubType: undefined,
      eTier: current.eTier && current.eTier > 0 ? current.eTier : restoredETier,
      fStruct: current.fStruct && current.fStruct > 0 ? current.fStruct : baseMeta.fStruct,
      mTier: current.mTier && current.mTier > 0.25 ? current.mTier : restoredMTier,
      isUnilateral: current.isUnilateral ?? baseMeta.isUnilateral,
      implementCount: current.implementCount ?? baseMeta.implementCount,
      attributes,
      sets: nextSets,
    };
  });
}

export function toggleExerciseAttributeInBlock(
  block: Block,
  itemIndex: number,
  attrKey: ExerciseAttributeKey,
  enabled?: boolean,
): Block {
  if (isRestBlock(block)) return block;
  const target = blockItems(block)[itemIndex];
  if (!target || isRestBlockItem(target)) return block;

  const currentAttrs = resolveActiveExerciseAttributes(target);
  const isCurrentlyActive = currentAttrs.includes(attrKey);
  const nextEnabled = enabled !== undefined ? enabled : !isCurrentlyActive;
  if (nextEnabled === isCurrentlyActive) return block;

  const nextAttrs = nextEnabled
    ? sortExerciseAttributes([...currentAttrs, attrKey])
    : sortExerciseAttributes(currentAttrs.filter((k) => k !== attrKey));

  if (nextAttrs.length === 0) return block;

  return updateItemInBlock(block, target, (current) => {
    let nextPercent = current.percent;
    let nextEffort = current.effort;
    const mode = current.effortMode ?? "RE";

    const nextSets = current.sets.map((s, sIdx) => {
      const updated: TrainingSet = { ...s };
      if (attrKey === "percent") {
        if (nextEnabled) {
          const pct = updated.percent ?? current.percent ?? (mode === "DE" ? 55 : 75);
          updated.percent = pct;
        } else {
          delete updated.percent;
        }
      } else if (attrKey === "weight") {
        if (nextEnabled) {
          updated.externalUnit = updated.externalUnit ?? "lb";
        } else {
          updated.weight = null;
          updated.weightSource = null;
          delete updated.externalUnit;
        }
      } else if (attrKey === "reps") {
        if (nextEnabled) {
          updated.reps = Math.max(1, updated.reps || 8);
        } else if (nextAttrs.includes("time")) {
          updated.reps = 1;
        }
      } else if (attrKey === "time") {
        if (nextEnabled) {
          const nextWork = updated.workSeconds > 0 ? updated.workSeconds : DEFAULT_MP_WORK_SECONDS;
          updated.workSeconds = nextWork;
          updated.workIntervalSec = nextWork;
          if (updated.restIntervalSec && updated.restIntervalSec > 0) {
            updated.intervalSec = nextWork + updated.restIntervalSec;
            updated.interval = updated.intervalSec;
          }
        } else {
          updated.workSeconds = 0;
          delete updated.workIntervalSec;
          updated.reps = Math.max(1, updated.reps || 8);
        }
      } else if (attrKey === "interval") {
        if (nextEnabled) {
          const nextInt =
            updated.interval > 0
              ? updated.interval
              : updated.workSeconds > 0 && updated.restIntervalSec
                ? updated.workSeconds + updated.restIntervalSec
                : 60;
          updated.interval = nextInt;
          updated.intervalSec = nextInt;
        } else {
          updated.interval = 0;
          delete updated.intervalSec;
        }
      } else if (attrKey === "restInterval") {
        if (nextEnabled) {
          const nextRest =
            updated.restIntervalSec && updated.restIntervalSec > 0
              ? updated.restIntervalSec
              : DEFAULT_MP_REST_SECONDS;
          updated.restIntervalSec = nextRest;
          if (updated.workSeconds > 0) {
            updated.workIntervalSec = updated.workSeconds;
            updated.intervalSec = updated.workSeconds + nextRest;
            updated.interval = updated.intervalSec;
          }
        } else {
          delete updated.restIntervalSec;
        }
      } else if (attrKey === "rir") {
        if (nextEnabled) {
          if (!isSetRirManual(updated)) {
            const effPct = updated.percent !== undefined ? updated.percent : nextPercent;
            updated.rir = resolveAutoProjectedRir(updated, mode, effPct, sIdx);
            updated.rirManual = false;
          }
        } else {
          delete updated.rir;
          delete updated.rirManual;
        }
      }
      return updated;
    });

    if (attrKey === "percent") {
      if (nextEnabled) {
        const pcts = nextSets.map((s) => s.percent).filter((p): p is number => p != null);
        nextPercent = pcts.length > 0 ? Math.max(...pcts) : 75;
      } else {
        nextPercent = null;
      }
    }

    if (attrKey === "rir" && !nextEnabled) {
      nextEffort = nextEffort.replace(/\s*·\s*\d+(?:\.\d+)?\s*RIR/i, "").trim() || mode;
    }

    return {
      ...current,
      percent: nextPercent,
      effort: nextEffort,
      attributes: nextAttrs,
      sets: nextSets,
    };
  });
}
