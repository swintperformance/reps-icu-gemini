import { useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import {
  CheckCircle2,
  ClipboardList,
  Dumbbell,
  Link2,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/auth-context';
import { supabase } from '@/integrations/supabase/client';
import { resolvePostAuthPath, validateAuthForm } from '@/lib/auth';
import {
  clearPendingInviteCode,
  loadPendingInviteCode,
  normalizeInviteCode,
  resolveLandingAuthMetadata,
  savePendingInviteCode,
  type AuthPortalPath,
} from '@/lib/onboarding';
import { friendlyAuthError } from '@/lib/supabase-errors';

const PORTAL_PATHS: ReadonlyArray<{
  id: AuthPortalPath;
  label: string;
  shortLabel: string;
  description: string;
  icon: typeof ShieldCheck;
}> = [
  {
    id: 'athlete',
    label: 'Athlete',
    shortLabel: 'Athlete',
    description: 'Log coach-assigned workouts, bodyweight, and stress trends.',
    icon: ShieldCheck,
  },
  {
    id: 'self_coached',
    label: 'Self-Coached Athlete',
    shortLabel: 'Self-Coached',
    description: 'Train solo first, then enable your Coach Dashboard anytime.',
    icon: ClipboardList,
  },
  {
    id: 'coach',
    label: 'Coach',
    shortLabel: 'Coach',
    description: 'Build programs, manage rosters, and review 1RM tests.',
    icon: Dumbbell,
  },
];

export interface AuthPortalProps {
  initialMode?: 'signin' | 'signup' | 'forgot';
  initialPath?: AuthPortalPath;
  initialInviteCode?: string | null;
  redirectTo?: string | null;
  compact?: boolean;
  onSuccessPath?: (path: string) => void;
}

export function AuthPortal({
  initialMode = 'signin',
  initialPath = 'athlete',
  initialInviteCode = null,
  redirectTo = null,
  compact = false,
}: AuthPortalProps) {
  const auth = useAuth();
  const navigate = useNavigate();

  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>(initialMode);
  const [selectedPath, setSelectedPath] = useState<AuthPortalPath>(initialPath);
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [inviteCode, setInviteCode] = useState(initialInviteCode ?? '');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    setSelectedPath(initialPath);
  }, [initialPath]);

  useEffect(() => {
    if (initialInviteCode) {
      setInviteCode(initialInviteCode);
      setSelectedPath('athlete');
    }
  }, [initialInviteCode]);

  const switchMode = (next: 'signin' | 'signup' | 'forgot') => {
    setMode(next);
    setError('');
    setMessage('');
  };

  const handleSelectPath = (path: AuthPortalPath) => {
    setSelectedPath(path);
    setError('');
  };

  const finishAuthNavigation = async (candidateInvite?: string | null) => {
    const normalizedInvite = normalizeInviteCode(candidateInvite ?? loadPendingInviteCode());
    let inviteError: string | null = null;

    if (normalizedInvite) {
      const attachRes = await auth.attachToCoach(normalizedInvite);
      if (attachRes.error) {
        inviteError = attachRes.error;
      } else {
        clearPendingInviteCode();
      }
    }

    const loaded = await auth.refreshProfile();
    if (!loaded) {
      setError('Signed in, but we could not load your profile. Please refresh and try again.');
      return;
    }

    if (inviteError) {
      // Do not silently hide failed invite attachment; keep user in their verified workspace route.
      savePendingInviteCode(normalizedInvite!);
      setError(inviteError);
    }

    // Always route strictly from persisted Supabase profiles.role and profiles.coach_id.
    const target = resolvePostAuthPath(loaded.role, redirectTo, {
      userId: loaded.id,
      coachId: loaded.coachId,
    });
    await navigate({ to: target });
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');

    const validationError = validateAuthForm(mode, { email, password, fullName });
    if (validationError) {
      setError(validationError);
      return;
    }

    const trimmedInvite = inviteCode.trim();
    if (mode === 'signup' && selectedPath === 'athlete' && trimmedInvite) {
      if (!normalizeInviteCode(trimmedInvite)) {
        setError('Enter a valid coach invite code (4–64 letters, numbers, hyphens, or underscores).');
        return;
      }
    }

    setSubmitting(true);
    try {
      const trimmedEmail = email.trim();

      if (mode === 'forgot') {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (resetError) {
          setError(friendlyAuthError('forgot', resetError));
        } else {
          setMessage('Password reset instructions have been sent if an account exists for that email.');
        }
        return;
      }

      if (mode === 'signup') {
        const validInvite =
          selectedPath === 'athlete' && trimmedInvite ? normalizeInviteCode(trimmedInvite) : null;
        if (validInvite) {
          savePendingInviteCode(validInvite);
        }

        const metadata = resolveLandingAuthMetadata(selectedPath, fullName, validInvite);
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: validInvite
              ? `${window.location.origin}/join?coach=${encodeURIComponent(validInvite)}`
              : window.location.origin,
            data: metadata,
          },
        });
        if (signUpError) {
          setError(friendlyAuthError('signup', signUpError));
          return;
        }
        if (!data.session) {
          setMessage(
            selectedPath === 'self_coached'
              ? 'Check your email to confirm your account. Once signed in, you can enable the Coach Dashboard from your profile.'
              : 'Check your email to confirm your account, then return here to sign in.',
          );
          setPassword('');
          return;
        }
        await finishAuthNavigation(validInvite);
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (signInError) {
        setError(friendlyAuthError('signin', signInError));
        return;
      }
      await finishAuthNavigation(trimmedInvite || null);
    } catch (err) {
      setError(friendlyAuthError(mode, err));
    } finally {
      setSubmitting(false);
    }
  };

  const activePathMeta = PORTAL_PATHS.find((p) => p.id === selectedPath) ?? PORTAL_PATHS[0]!;

  const submitLabel = submitting
    ? 'Please wait…'
    : mode === 'signin'
      ? 'Sign In'
      : mode === 'signup'
        ? selectedPath === 'coach'
          ? 'Create Coach Account'
          : selectedPath === 'self_coached'
            ? 'Create Self-Coached Account'
            : 'Create Athlete Account'
        : 'Send Reset Link';

  return (
    <div className={compact ? 'auth-portal-card' : 'auth-portal-card auth-portal-standalone'}>
      <div className="flex gap-2 border-b border-border pb-4" role="tablist" aria-label="Account access">
        <Button
          type="button"
          role="tab"
          aria-selected={mode === 'signin'}
          variant={mode === 'signin' ? 'default' : 'ghost'}
          size="sm"
          onClick={() => switchMode('signin')}
        >
          Sign In
        </Button>
        <Button
          type="button"
          role="tab"
          aria-selected={mode === 'signup'}
          variant={mode === 'signup' ? 'default' : 'ghost'}
          size="sm"
          onClick={() => switchMode('signup')}
        >
          Sign Up
        </Button>
      </div>

      {mode === 'signup' && (
        <fieldset className="mt-5 space-y-2" aria-label="Account path">
          <legend className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            Choose your account type
          </legend>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2" data-testid="auth-portal-paths">
            {PORTAL_PATHS.map((entry) => {
              const Icon = entry.icon;
              const active = selectedPath === entry.id;
              return (
                <button
                  key={entry.id}
                  type="button"
                  aria-pressed={active}
                  data-testid={`auth-path-${entry.id}`}
                  onClick={() => handleSelectPath(entry.id)}
                  className={`rounded-md border px-3 py-2.5 text-left transition-colors ${
                    active
                      ? 'border-primary bg-primary/10 text-foreground'
                      : 'border-border bg-card text-muted-foreground hover:border-foreground/30 hover:text-foreground'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-semibold">
                    <Icon size={13} className={active ? 'text-primary shrink-0' : 'shrink-0'} />
                    <span className="truncate">{entry.shortLabel}</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground mt-1 leading-4">
                    {entry.description}
                  </p>
                </button>
              );
            })}
          </div>
        </fieldset>
      )}

      <h2 className="text-xl font-bold mt-5">
        {mode === 'signin'
          ? 'Sign in to reps.icu'
          : mode === 'signup'
            ? `Join as ${activePathMeta.label}`
            : 'Reset your password'}
      </h2>
      <p className="text-xs text-muted-foreground mt-1">
        {mode === 'signin'
          ? 'Enter your email and password to continue.'
          : mode === 'signup'
            ? selectedPath === 'self_coached'
              ? 'Start in the Athlete workspace and unlock the Coach Dashboard from your profile when ready.'
              : selectedPath === 'coach'
                ? 'Create a coach profile to build programs, manage athletes, and review 1RM tests.'
                : 'Connect to your coach with an invite link/code or start logging your own sessions.'
            : 'Enter the email on your account and we will send a reset link.'}
      </p>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-md border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
        >
          {error}
        </div>
      )}
      {message && (
        <div
          role="status"
          className="mt-4 flex items-start gap-2 rounded-md border border-border bg-muted/40 px-3.5 py-2.5 text-xs text-foreground"
        >
          <CheckCircle2 size={15} className="mt-0.5 shrink-0 text-primary" />
          <span>{message}</span>
        </div>
      )}

      <form className="mt-5 space-y-3.5" onSubmit={handleSubmit} noValidate>
        {mode === 'signup' && (
          <div className="field">
            <label htmlFor="portal-full-name">Full name</label>
            <input
              suppressHydrationWarning
              id="portal-full-name"
              className="input"
              type="text"
              autoComplete="name"
              placeholder="Jordan Taylor"
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              required
            />
          </div>
        )}

        <div className="field">
          <label htmlFor="portal-email">Email</label>
          <input
            suppressHydrationWarning
            id="portal-email"
            className="input"
            type="email"
            autoComplete="email"
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            required
          />
        </div>

        {mode !== 'forgot' && (
          <div className="field">
            <div className="flex items-center justify-between">
              <label htmlFor="portal-password">Password</label>
              {mode === 'signin' && (
                <button
                  type="button"
                  className="text-xs text-muted-foreground hover:text-foreground underline"
                  onClick={() => switchMode('forgot')}
                >
                  Forgot password?
                </button>
              )}
            </div>
            <input
              suppressHydrationWarning
              id="portal-password"
              className="input"
              type="password"
              autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
              placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              required
            />
          </div>
        )}

        {mode === 'signup' && selectedPath === 'athlete' && (
          <div className="field">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="portal-invite-code" className="flex items-center gap-1.5">
                <Link2 size={12} className="text-muted-foreground" />
                Coach invite code <span className="text-muted-foreground font-normal">(optional)</span>
              </label>
              {normalizeInviteCode(inviteCode) && (
                <Link
                  to="/join"
                  search={{ coach: normalizeInviteCode(inviteCode)! }}
                  className="text-[11px] text-primary underline"
                >
                  Verify link
                </Link>
              )}
            </div>
            <input
              suppressHydrationWarning
              id="portal-invite-code"
              className="input"
              type="text"
              autoComplete="off"
              placeholder="Paste code from your coach QR or link"
              value={inviteCode}
              onChange={(e) => setInviteCode(e.target.value)}
            />
          </div>
        )}

        <Button type="submit" disabled={submitting} className="w-full">
          {submitLabel}
        </Button>

        {mode === 'forgot' && (
          <Button type="button" variant="ghost" className="w-full" onClick={() => switchMode('signin')}>
            Back to Sign In
          </Button>
        )}
      </form>
    </div>
  );
}
