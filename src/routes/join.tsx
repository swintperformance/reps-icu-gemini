import { useEffect, useState, type FormEvent } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Link2,
  ShieldCheck,
  UserPlus,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/auth-context';
import { supabase } from '@/integrations/supabase/client';
import { resolvePostAuthPath, validateAuthForm } from '@/lib/auth';
import {
  clearPendingInviteCode,
  normalizeInviteCode,
  resolveLandingAuthMetadata,
  savePendingInviteCode,
} from '@/lib/onboarding';
import {
  validateCoachInviteCodeInSupabase,
  type CoachInviteLookupResult,
} from '@/lib/supabase-data';
import { friendlyAuthError } from '@/lib/supabase-errors';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/join')({
  validateSearch: (search: Record<string, unknown>): { coach?: string } =>
    typeof search['coach'] === 'string' ? { coach: search['coach'] } : {},
  head: () =>
    pageHead(
      'Join your coach',
      'Accept a coach invite link to connect your reps.icu athlete account.',
    ),
  component: JoinCoachPage,
});

function JoinCoachPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const rawCode = search.coach ?? '';
  const normalizedCode = normalizeInviteCode(rawCode);

  const [lookup, setLookup] = useState<CoachInviteLookupResult | null>(null);
  const [lookingUp, setLookingUp] = useState(Boolean(rawCode));
  const [mode, setMode] = useState<'signup' | 'signin'>('signup');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  useEffect(() => {
    let active = true;
    if (!rawCode) {
      setLookup({
        status: 'invalid',
        code: null,
        coachId: null,
        coachName: null,
        error: 'Open the full invite link or scan the QR code provided by your coach.',
      });
      setLookingUp(false);
      return;
    }

    if (!normalizedCode) {
      setLookup({
        status: 'invalid',
        code: null,
        coachId: null,
        coachName: null,
        error: 'This invite link doesn’t contain a valid coach code.',
      });
      setLookingUp(false);
      return;
    }

    setLookingUp(true);
    void validateCoachInviteCodeInSupabase(normalizedCode).then((result) => {
      if (!active) return;
      setLookup(result);
      setLookingUp(false);
    });

    return () => {
      active = false;
    };
  }, [rawCode, normalizedCode]);

  const attachAndEnterAthleteWorkspace = async (code: string) => {
    const attachRes = await auth.attachToCoach(code);
    if (attachRes.error) {
      setError(attachRes.error);
      return false;
    }
    clearPendingInviteCode();
    const loaded = await auth.refreshProfile();
    if (!loaded) {
      setError('Connected, but we could not refresh your profile. Please reload.');
      return false;
    }
    const target = resolvePostAuthPath(loaded.role, '/athlete', {
      userId: loaded.id,
      coachId: loaded.coachId,
    });
    await navigate({ to: target });
    return true;
  };

  const handleAttachExistingAccount = async () => {
    if (!normalizedCode) return;
    setError('');
    setSubmitting(true);
    try {
      await attachAndEnterAthleteWorkspace(normalizedCode);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');

    if (!normalizedCode) {
      setError('A valid coach invite code is required to join via this link.');
      return;
    }
    if (lookup?.status === 'invalid') {
      setError(lookup.error ?? 'This invite link is invalid or expired.');
      return;
    }

    const validationError = validateAuthForm(mode, { email, password, fullName });
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      const trimmedEmail = email.trim();
      savePendingInviteCode(normalizedCode);

      if (mode === 'signup') {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: `${window.location.origin}/join?coach=${encodeURIComponent(normalizedCode)}`,
            data: resolveLandingAuthMetadata('athlete', fullName, normalizedCode),
          },
        });
        if (signUpError) {
          setError(friendlyAuthError('signup', signUpError));
          return;
        }
        if (!data.session) {
          setMessage(
            'Check your email to confirm your athlete account. Once you sign in via this link, we’ll connect you to your coach.',
          );
          setPassword('');
          return;
        }
        await attachAndEnterAthleteWorkspace(normalizedCode);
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
      await attachAndEnterAthleteWorkspace(normalizedCode);
    } catch (err) {
      setError(friendlyAuthError(mode, err));
    } finally {
      setSubmitting(false);
    }
  };

  const canAttemptAttach = Boolean(normalizedCode && lookup?.status !== 'invalid');

  return (
    <main className="min-h-dvh px-6 py-12 bg-background">
      <div className="max-w-lg mx-auto">
        <Link to="/" className="brand mb-8 inline-flex">
          <span className="brand-mark">
            <i />
            <i />
            <i />
            <i />
          </span>
          reps<span className="text-muted-foreground">.icu</span>
        </Link>

        <section className="auth-portal-card" data-testid="join-coach-card">
          <div className="flex items-start gap-3 pb-4 border-b border-border">
            <div className="h-10 w-10 rounded-lg bg-primary/15 text-primary grid place-items-center shrink-0">
              <Link2 size={18} />
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Coach Invite Link
              </p>
              <h1 className="text-xl font-bold mt-0.5">
                {lookingUp
                  ? 'Checking your invite…'
                  : lookup?.status === 'valid'
                    ? `Train with ${lookup.coachName}`
                    : 'Join your coach on reps.icu'}
              </h1>
              {normalizedCode && (
                <p className="text-xs text-muted-foreground mt-1 font-mono truncate">
                  Code: {normalizedCode}
                </p>
              )}
            </div>
          </div>

          {!lookingUp && lookup?.status === 'valid' && (
            <div
              role="status"
              className="mt-4 flex items-start gap-2 rounded-md border border-primary/40 bg-primary/10 px-3.5 py-2.5 text-xs text-foreground"
            >
              <ShieldCheck size={15} className="mt-0.5 shrink-0 text-primary" />
              <span>
                You’re joining <strong>{lookup.coachName}’s workspace</strong>. New sign-ups start
                with an Athlete profile linked to this coach (Calendar, Workouts, Bodyweight, and
                Stress Graphs), and you can opt into <strong>Enable Coach Dashboard</strong> later
                in your profile.
              </span>
            </div>
          )}

          {!lookingUp && (lookup?.status === 'invalid' || lookup?.status === 'rpc_missing' || lookup?.status === 'error') && (
            <div
              role="alert"
              className="mt-4 flex items-start gap-2 rounded-md border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
            >
              <AlertTriangle size={15} className="mt-0.5 shrink-0" />
              <span>{lookup.error}</span>
            </div>
          )}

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

          {!auth.loading && auth.isAuthenticated && auth.profile ? (
            <div className="mt-6 space-y-4">
              <p className="text-xs text-muted-foreground leading-5">
                Signed in as <strong>{auth.profile.fullName}</strong> ({auth.profile.email}).
                {auth.profile.coachId && lookup?.coachId === auth.profile.coachId
                  ? ' You are already connected to this coach.'
                  : ' Confirm below to attach your athlete account to this inviting coach.'}
              </p>
              {auth.profile.coachId && lookup?.coachId === auth.profile.coachId ? (
                <Button className="w-full" asChild>
                  <Link to="/athlete">
                    Open Athlete workspace
                    <ArrowRight size={15} />
                  </Link>
                </Button>
              ) : (
                <Button
                  type="button"
                  className="w-full"
                  disabled={submitting || !canAttemptAttach}
                  onClick={() => void handleAttachExistingAccount()}
                >
                  <UserPlus size={15} />
                  {submitting ? 'Connecting…' : 'Attach to coach & open Athlete workspace'}
                </Button>
              )}
              <Button variant="outline" className="w-full" asChild>
                <Link to="/athlete">Go to Athlete workspace</Link>
              </Button>
            </div>
          ) : (
            <>
              <div className="flex gap-2 border-b border-border py-4" role="tablist" aria-label="Join mode">
                <Button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signup'}
                  variant={mode === 'signup' ? 'default' : 'ghost'}
                  size="sm"
                  onClick={() => {
                    setMode('signup');
                    setError('');
                    setMessage('');
                  }}
                >
                  New Athlete
                </Button>
                <Button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'signin'}
                  variant={mode === 'signin' ? 'default' : 'ghost'}
                  size="sm"
                  onClick={() => {
                    setMode('signin');
                    setError('');
                    setMessage('');
                  }}
                >
                  Sign In & Attach
                </Button>
              </div>

              <form className="mt-4 space-y-3.5" onSubmit={handleSubmit} noValidate>
                {mode === 'signup' && (
                  <div className="field">
                    <label htmlFor="join-full-name">Full name</label>
                    <input
                      suppressHydrationWarning
                      id="join-full-name"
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
                  <label htmlFor="join-email">Email</label>
                  <input
                    suppressHydrationWarning
                    id="join-email"
                    className="input"
                    type="email"
                    autoComplete="email"
                    placeholder="you@example.com"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    required
                  />
                </div>

                <div className="field">
                  <label htmlFor="join-password">Password</label>
                  <input
                    suppressHydrationWarning
                    id="join-password"
                    className="input"
                    type="password"
                    autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                    placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                  />
                </div>

                <Button
                  type="submit"
                  className="w-full"
                  disabled={submitting || lookingUp || !canAttemptAttach}
                >
                  {submitting
                    ? 'Connecting…'
                    : mode === 'signup'
                      ? 'Create Athlete Account & Join Coach'
                      : 'Sign In & Join Coach'}
                </Button>
              </form>
            </>
          )}
        </section>

        <p className="text-center text-xs text-muted-foreground mt-5">
          Not joining a coach right now?{' '}
          <Link to="/" className="underline hover:text-foreground">
            Back to home
          </Link>
        </p>
      </div>
    </main>
  );
}
