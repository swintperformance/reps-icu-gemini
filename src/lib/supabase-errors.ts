/**
 * Pure helpers that turn raw Supabase / network / Auth errors into calm,
 * non-technical messages suitable for family beta testers.
 */

function extractMessage(rawError: unknown): string {
  if (typeof rawError === 'string') return rawError.trim();
  if (rawError && typeof rawError === 'object') {
    const obj = rawError as {
      message?: unknown;
      error_description?: unknown;
      code?: unknown;
      details?: unknown;
      hint?: unknown;
    };
    const parts: string[] = [];
    if (typeof obj.code === 'string' && obj.code.trim()) parts.push(obj.code.trim());
    if (typeof obj.message === 'string' && obj.message.trim()) parts.push(obj.message.trim());
    else if (typeof obj.error_description === 'string' && obj.error_description.trim()) {
      parts.push(obj.error_description.trim());
    }
    if (typeof obj.details === 'string' && obj.details.trim()) {
      parts.push(`details: ${obj.details.trim()}`);
    }
    if (typeof obj.hint === 'string' && obj.hint.trim()) {
      parts.push(`hint: ${obj.hint.trim()}`);
    }
    return parts.join(' ').trim();
  }
  return '';
}

export function formatRawSupabaseError(rawError: unknown): string {
  return extractMessage(rawError);
}

export function detailedSupabaseError(action: string, rawError: unknown): string {
  const friendly = friendlySupabaseError(action, rawError);
  const raw = extractMessage(rawError);
  if (!raw || friendly.includes(raw)) return friendly;
  return `${friendly} [${raw}]`;
}

export function isSessionMissingError(rawError: unknown): boolean {
  const msg = extractMessage(rawError).toLowerCase();
  return msg.includes('auth session missing') || msg.includes('authsessionmissingerror');
}

export function friendlySupabaseError(action: string, rawError: unknown): string {
  const raw = extractMessage(rawError);
  const lower = raw.toLowerCase();
  const cleanAction = action.trim().replace(/[.:]+$/, '').toLowerCase() || 'complete this action';

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('offline') ||
    lower.includes('err_internet_disconnected')
  ) {
    return `We couldn't ${cleanAction} because your connection looks offline. Check your internet and try again.`;
  }

  if (lower.includes('timeout') || lower.includes('timed out') || lower.includes('aborted')) {
    return `Taking longer than expected to ${cleanAction}. Please try again in a moment.`;
  }

  if (
    lower.includes('jwt') ||
    lower.includes('token is expired') ||
    lower.includes('invalid refresh token') ||
    lower.includes('not authenticated') ||
    lower.includes('401') ||
    lower.includes('unauthorized')
  ) {
    return `Your session expired. Please sign in again to ${cleanAction}.`;
  }

  if (
    lower.includes('42501') ||
    lower.includes('row-level security') ||
    lower.includes('permission denied') ||
    lower.includes('forbidden') ||
    lower.includes('insufficient privilege') ||
    lower.includes('403')
  ) {
    return `You don't have permission to ${cleanAction}. Make sure you're signed in to the right account with access to this athlete.`;
  }

  if (
    lower.includes('pgrst205') ||
    lower.includes('pgrst204') ||
    lower.includes('42p01') ||
    lower.includes('42703') ||
    lower.includes('does not exist') ||
    lower.includes('schema cache')
  ) {
    return `We couldn't ${cleanAction} right now because this feature isn't fully set up yet. Please try again later.`;
  }

  if (lower.includes('23505') || lower.includes('duplicate key') || lower.includes('already exists')) {
    return `That item already exists, so we couldn't ${cleanAction} a second copy.`;
  }

  if (lower.includes('23503') || lower.includes('foreign key') || lower.includes('violates')) {
    return `We couldn't ${cleanAction} because some linked information is missing or out of date. Refresh and try again.`;
  }

  if (lower.includes('too many requests') || lower.includes('rate limit') || lower.includes('429')) {
    return `Too many tries at once. Please wait a moment and try again.`;
  }

  if (lower.includes('500') || lower.includes('502') || lower.includes('503') || lower.includes('504')) {
    return `The server is temporarily unavailable while trying to ${cleanAction}. Please try again shortly.`;
  }

  return `We couldn't ${cleanAction}. Please try again in a moment.`;
}

export function friendlyAuthError(
  mode: 'signin' | 'signup' | 'forgot' | 'reset',
  rawError: unknown,
): string {
  const lower = extractMessage(rawError).toLowerCase();

  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network request failed') ||
    lower.includes('load failed') ||
    lower.includes('offline')
  ) {
    return 'You appear to be offline. Check your connection and try again.';
  }

  if (lower.includes('invalid login credentials') || lower.includes('invalid_credentials')) {
    return 'That email or password didn’t match. Double-check both and try again.';
  }

  if (lower.includes('email not confirmed')) {
    return 'Please confirm your email first using the link we sent to your inbox, then sign in.';
  }

  if (lower.includes('user already registered') || lower.includes('already been registered')) {
    return 'An account already exists with that email. Try signing in instead.';
  }

  if (lower.includes('password should be at least') || lower.includes('weak password')) {
    return 'Please choose a stronger password (at least 6 characters).';
  }

  if (lower.includes('same password') || lower.includes('different from the old password')) {
    return 'Please choose a new password that’s different from your current one.';
  }

  if (lower.includes('too many requests') || lower.includes('rate limit') || lower.includes('429')) {
    return 'Too many attempts in a row. Please wait a minute and try again.';
  }

  if (lower.includes('invalid email') || lower.includes('unable to validate email')) {
    return 'Please enter a valid email address.';
  }

  if (lower.includes('expired') || lower.includes('otp_expired')) {
    return 'That link has expired. Request a fresh link and try again.';
  }

  const actionByMode: Record<typeof mode, string> = {
    signin: 'sign you in',
    signup: 'create your account',
    forgot: 'send a reset link',
    reset: 'update your password',
  };
  return friendlySupabaseError(actionByMode[mode], rawError);
}
