export type AppRole = 'coach' | 'athlete' | 'both';
export type ViewRole = 'coach' | 'athlete';
export const VALID_APP_PATHS = [
  '/',
  '/athletes',
  '/calendar',
  '/programs',
  '/workouts',
  '/exercises',
  '/blocks',
  '/reports',
  '/athlete',
  '/settings',
] as const;
export type AppPath = (typeof VALID_APP_PATHS)[number];

export interface UserProfile {
  id: string;
  email: string;
  fullName: string;
  role: AppRole;
  coachId: string | null;
  inviteCode?: string | null;
  coachInviteCode?: string | null;
  dateOfBirth: string | null;
  bodyweight: number | null;
  weightUnit: 'lb' | 'kg';
  weightRoundingIncrement: 2.5 | 5;
  personalToleranceThreshold: number | null;
}

export interface ProfileUpdateInput {
  fullName?: string;
  dateOfBirth?: string | null;
  bodyweight?: number | null;
  weightUnit?: 'lb' | 'kg';
  weightRoundingIncrement?: 2.5 | 5;
  personalToleranceThreshold?: number | null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeRoundingIncrement(value: number | null | undefined): 2.5 | 5 {
  return Number(value) === 2.5 ? 2.5 : 5;
}

export function normalizeWeightUnit(value: string | null | undefined): 'lb' | 'kg' {
  return value === 'kg' ? 'kg' : 'lb';
}

export function hasExternalCoach(profile: { id: string; coachId: string | null } | null | undefined): boolean {
  if (!profile?.coachId) return false;
  return profile.coachId !== profile.id;
}

export function resolveEffectiveRole(
  roles: readonly string[],
  fallbackProfileRole?: string | null,
): AppRole {
  const normalizedRoles = roles.map((r) => r.trim().toLowerCase());
  const normalizedProfile = fallbackProfileRole?.trim().toLowerCase() ?? '';
  const hasCoach = normalizedRoles.includes('coach');
  const hasAthlete = normalizedRoles.includes('athlete');

  if (hasCoach && hasAthlete) return 'both';
  if (hasCoach) return normalizedProfile === 'both' ? 'both' : 'coach';
  if (hasAthlete) return 'athlete';
  if (normalizedProfile === 'both') return 'both';
  return normalizedProfile === 'coach' ? 'coach' : 'athlete';
}

export function canSwitchRoleFor(role: AppRole | null | undefined): boolean {
  return role === 'both';
}

export function canAssignToAthlete(params: {
  userId: string | null | undefined;
  role: AppRole | null | undefined;
  targetAthleteId: string | null | undefined;
  athleteCoachId?: string | null | undefined;
}): boolean {
  const { userId, role, targetAthleteId, athleteCoachId } = params;
  if (!userId || !targetAthleteId) return false;
  if (targetAthleteId === userId) return true;
  if (role === 'coach' || role === 'both') {
    return !athleteCoachId || athleteCoachId === userId;
  }
  return false;
}

export function defaultViewRoleFor(
  role: AppRole | null | undefined,
  options?: { userId?: string | null; coachId?: string | null },
): ViewRole {
  if (role === 'coach') return 'coach';
  if (role === 'both') {
    if (options?.coachId && options?.userId && options.coachId !== options.userId) {
      return 'athlete';
    }
    return 'coach';
  }
  return 'athlete';
}

export function roleDisplayLabel(role: AppRole): string {
  if (role === 'both') return 'Coach & Athlete';
  if (role === 'coach') return 'Coach';
  return 'Athlete';
}

export function resolvePostAuthPath(
  role: AppRole,
  requestedRedirect?: string | null,
  options?: { userId?: string | null; coachId?: string | null },
): AppPath {
  const hasCoachLink = Boolean(
    options?.coachId && (!options?.userId || options.coachId !== options.userId),
  );
  const fallback: AppPath =
    role === 'athlete' ? '/athlete' : role === 'both' && hasCoachLink ? '/athlete' : '/';
  if (!requestedRedirect) return fallback;
  const trimmed = requestedRedirect.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  const pathname = trimmed.split(/[?#]/)[0] ?? '';
  if (role === 'athlete' && pathname !== '/athlete' && pathname !== '/settings') {
    return '/athlete';
  }
  return (VALID_APP_PATHS as readonly string[]).includes(pathname) ? (pathname as AppPath) : fallback;
}

export function validateAuthForm(
  mode: 'signin' | 'signup' | 'forgot',
  values: { email: string; password?: string; fullName?: string },
): string | null {
  const email = values.email.trim();
  if (!email) return 'Enter your email address.';
  if (!EMAIL_PATTERN.test(email)) return 'Enter a valid email address.';
  if (mode === 'forgot') return null;

  const password = values.password ?? '';
  if (!password) return 'Enter your password.';
  if (mode === 'signup') {
    if (!(values.fullName ?? '').trim()) return 'Enter your full name.';
    if (password.length < 6) return 'Password must be at least 6 characters.';
  }
  return null;
}

export function validatePasswordReset(password: string, confirmPassword: string): string | null {
  if (!password) return 'Enter a new password.';
  if (password.length < 6) return 'Password must be at least 6 characters.';
  if (password !== confirmPassword) return 'Passwords do not match.';
  return null;
}