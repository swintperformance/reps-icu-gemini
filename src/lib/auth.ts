export type AppRole = 'coach' | 'athlete';
export const VALID_APP_PATHS = [
  '/',
  '/athletes',
  '/calendar',
  '/programs',
  '/workouts',
  '/exercises',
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

export function resolveEffectiveRole(roles: readonly AppRole[], fallbackProfileRole?: string | null): AppRole {
  if (roles.includes('coach')) return 'coach';
  if (roles.includes('athlete')) return 'athlete';
  return fallbackProfileRole === 'coach' ? 'coach' : 'athlete';
}

export function resolvePostAuthPath(role: AppRole, requestedRedirect?: string | null): AppPath {
  const fallback: AppPath = role === 'coach' ? '/' : '/athlete';
  if (!requestedRedirect) return fallback;
  const trimmed = requestedRedirect.trim();
  if (!trimmed.startsWith('/') || trimmed.startsWith('//')) return fallback;
  const pathname = trimmed.split(/[?#]/)[0] ?? '';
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