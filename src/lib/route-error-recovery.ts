import { isModuleNotFoundError } from "@tanstack/router-core";

export const STALE_RELOAD_STORAGE_KEY = "reps_icu_chunk_reload_at";
export const STALE_RELOAD_COOLDOWN_MS = 15_000;

const STALE_MODULE_PATTERNS = [
  "importing a module script failed",
  "failed to fetch dynamically imported module",
  "error loading dynamically imported module",
  "loading chunk",
  "loading css chunk",
  "unable to preload css",
];

function extractErrorMessage(error: unknown, depth = 0): string {
  if (!error || depth > 3) return "";
  if (typeof error === "string") return error;
  if (typeof error === "object") {
    const candidate = error as { message?: unknown; cause?: unknown };
    const msg = typeof candidate.message === "string" ? candidate.message : "";
    if (msg) return msg;
    if (candidate.cause) return extractErrorMessage(candidate.cause, depth + 1);
  }
  return "";
}

export function isStaleModuleError(error: unknown): boolean {
  if (isModuleNotFoundError(error as Error)) return true;

  const msg = extractErrorMessage(error).toLowerCase();
  if (msg && STALE_MODULE_PATTERNS.some((pattern) => msg.includes(pattern))) {
    return true;
  }

  if (error && typeof error === "object" && "cause" in error) {
    const causeMsg = extractErrorMessage((error as { cause?: unknown }).cause).toLowerCase();
    if (causeMsg && STALE_MODULE_PATTERNS.some((pattern) => causeMsg.includes(pattern))) {
      return true;
    }
  }

  return false;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

export function shouldAttemptStaleReload(
  storage: StorageLike | null | undefined,
  nowMs: number,
  cooldownMs: number = STALE_RELOAD_COOLDOWN_MS,
): boolean {
  if (!storage) return false;
  try {
    const raw = storage.getItem(STALE_RELOAD_STORAGE_KEY);
    const lastAttempt = raw ? Number(raw) : NaN;
    if (Number.isFinite(lastAttempt) && nowMs - lastAttempt >= 0 && nowMs - lastAttempt < cooldownMs) {
      return false;
    }
    storage.setItem(STALE_RELOAD_STORAGE_KEY, String(nowMs));
    return true;
  } catch {
    return false;
  }
}
