import type { AppRole } from './auth';
import type { Scheduled } from './training';

export type AuthPortalPath = 'athlete' | 'self_coached' | 'coach';
export type SessionSourceKind = 'coach_assigned' | 'personal_draft';
export type SessionSourceFilter = 'all' | SessionSourceKind;

export const INVITE_CODE_STORAGE_KEY = 'reps_icu_pending_coach_invite';

const INVITE_CODE_PATTERN = /^[a-zA-Z0-9][a-zA-Z0-9_-]{3,63}$/;

export function normalizeInviteCode(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!INVITE_CODE_PATTERN.test(trimmed)) return null;
  return trimmed;
}

export function isValidInviteCode(raw: string | null | undefined): boolean {
  return normalizeInviteCode(raw) !== null;
}

export function buildCoachInviteUrl(origin: string, code: string): string | null {
  const normalized = normalizeInviteCode(code);
  if (!normalized) return null;
  const cleanOrigin = origin.trim().replace(/\/+$/, '');
  if (!cleanOrigin) return null;
  return `${cleanOrigin}/join?coach=${encodeURIComponent(normalized)}`;
}

export function savePendingInviteCode(code: string): void {
  const normalized = normalizeInviteCode(code);
  if (!normalized || typeof window === 'undefined') return;
  try {
    window.sessionStorage.setItem(INVITE_CODE_STORAGE_KEY, normalized);
  } catch {
    // Ignore storage failures in restricted browsers.
  }
}

export function loadPendingInviteCode(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return normalizeInviteCode(window.sessionStorage.getItem(INVITE_CODE_STORAGE_KEY));
  } catch {
    return null;
  }
}

export function clearPendingInviteCode(): void {
  if (typeof window === 'undefined') return;
  try {
    window.sessionStorage.removeItem(INVITE_CODE_STORAGE_KEY);
  } catch {
    // Ignore storage failures in restricted browsers.
  }
}

/**
 * Produces Supabase auth signUp user_metadata for the chosen onboarding path.
 * Never grants elevated role privileges client-side beyond standard role signup;
 * self-coached athletes start with an athlete profile and explicitly enable the
 * Coach Dashboard via server-validated upgrade once authenticated.
 */
export function resolveLandingAuthMetadata(
  path: AuthPortalPath,
  fullName: string,
  inviteCode?: string | null,
): Record<string, unknown> {
  const trimmedName = fullName.trim();
  const normalizedInvite = path === 'athlete' ? normalizeInviteCode(inviteCode) : null;

  if (path === 'coach') {
    return {
      full_name: trimmedName,
      role: 'coach',
      training_mode: 'coach',
    };
  }

  if (path === 'self_coached') {
    return {
      full_name: trimmedName,
      role: 'athlete',
      training_mode: 'self_coached',
      self_coached: true,
    };
  }

  return {
    full_name: trimmedName,
    role: 'athlete',
    training_mode: normalizedInvite ? 'coached' : 'athlete',
    ...(normalizedInvite ? { coach_invite_code: normalizedInvite } : {}),
  };
}

export function parseAuthPortalPath(raw: unknown): AuthPortalPath {
  if (raw === 'coach' || raw === 'self_coached' || raw === 'athlete') return raw;
  if (raw === 'self-coached') return 'self_coached';
  return 'athlete';
}

export function classifyScheduledSession(
  session: Pick<Scheduled, 'athleteId' | 'programId' | 'sourceType' | 'assignedByCoachId'>,
  viewer: { id: string; role: AppRole; coachId: string | null },
): SessionSourceKind {
  if (session.sourceType === 'personal_draft') return 'personal_draft';
  if (session.sourceType === 'coach_assigned') return 'coach_assigned';

  if (session.assignedByCoachId) {
    return session.assignedByCoachId === viewer.id ? 'personal_draft' : 'coach_assigned';
  }

  const hasExternalCoach = Boolean(viewer.coachId && viewer.coachId !== viewer.id);
  if (hasExternalCoach && session.athleteId === viewer.id) {
    return 'coach_assigned';
  }

  if (session.athleteId === viewer.id && (viewer.role === 'coach' || viewer.role === 'both')) {
    return 'personal_draft';
  }

  if (session.programId) {
    return 'coach_assigned';
  }

  return 'personal_draft';
}

export function filterSessionsBySource<
  T extends Pick<Scheduled, 'athleteId' | 'programId' | 'sourceType' | 'assignedByCoachId'>,
>(
  sessions: readonly T[],
  filter: SessionSourceFilter,
  viewer: { id: string; role: AppRole; coachId: string | null },
): T[] {
  if (filter === 'all') return [...sessions];
  return sessions.filter((s) => classifyScheduledSession(s, viewer) === filter);
}

export function sessionSourceLabel(kind: SessionSourceKind): string {
  return kind === 'coach_assigned' ? 'Coach assigned' : 'Personal draft';
}

export function resolvePermanentInviteCode(
  profile: { id: string; inviteCode?: string | null; coachInviteCode?: string | null } | null | undefined,
): string | null {
  if (!profile) return null;
  const fromInvite = normalizeInviteCode(profile.inviteCode);
  if (fromInvite) return fromInvite;
  const fromLegacy = normalizeInviteCode(profile.coachInviteCode);
  if (fromLegacy) return fromLegacy;
  return normalizeInviteCode(profile.id);
}

const SIMPLE_EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function validateAddAthleteInput(input: {
  name: string;
  email: string;
  bodyweight?: string | number | null;
}): string | null {
  if (!input.name.trim()) return 'Enter the athlete’s full name.';
  const email = input.email.trim();
  if (!email) return 'Enter the athlete’s email address.';
  if (!SIMPLE_EMAIL_PATTERN.test(email)) return 'Enter a valid email address.';
  if (input.bodyweight !== undefined && input.bodyweight !== null && String(input.bodyweight).trim() !== '') {
    const bw = Number(input.bodyweight);
    if (!Number.isFinite(bw) || bw <= 0) {
      return 'Starting bodyweight must be a positive number.';
    }
  }
  return null;
}

