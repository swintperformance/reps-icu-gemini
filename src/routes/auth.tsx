import { useState, type FormEvent } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { ArrowRight, CheckCircle2, Dumbbell, LogOut, ShieldCheck, UserCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/auth-context';
import { supabase } from '@/integrations/supabase/client';
import { resolvePostAuthPath, validateAuthForm, type AppRole } from '@/lib/auth';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/auth')({
  validateSearch: (search: Record<string, unknown>): { redirect?: string } =>
    typeof search['redirect'] === 'string' ? { redirect: search['redirect'] } : {},
  head: () => pageHead('Sign in or create an account', 'Access your reps.icu coach or athlete account.'),
  component: AccountPage,
});

function AccountPage() {
  const auth = useAuth();
  const navigate = useNavigate();
  const search = Route.useSearch();
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<AppRole>('coach');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [message, setMessage] = useState('');

  const switchMode = (next: 'signin' | 'signup' | 'forgot') => {
    setMode(next);
    setError('');
    setMessage('');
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

    setSubmitting(true);
    try {
      const trimmedEmail = email.trim();
      if (mode === 'forgot') {
        const { error: resetError } = await supabase.auth.resetPasswordForEmail(trimmedEmail, {
          redirectTo: `${window.location.origin}/reset-password`,
        });
        if (resetError) {
          setError(resetError.message);
        } else {
          setMessage('Password reset instructions have been sent if an account exists for that email.');
        }
        return;
      }

      if (mode === 'signup') {
        const { data, error: signUpError } = await supabase.auth.signUp({
          email: trimmedEmail,
          password,
          options: {
            emailRedirectTo: window.location.origin,
            data: { full_name: fullName.trim(), role },
          },
        });
        if (signUpError) {
          setError(signUpError.message);
          return;
        }
        if (!data.session) {
          setMessage('Check your email to confirm your account, then return here to sign in.');
          setPassword('');
          return;
        }
        const loaded = await auth.refreshProfile();
        const target = resolvePostAuthPath(loaded?.role ?? role, search.redirect);
        await navigate({ to: target });
        return;
      }

      const { error: signInError } = await supabase.auth.signInWithPassword({
        email: trimmedEmail,
        password,
      });
      if (signInError) {
        setError(signInError.message);
        return;
      }
      const loaded = await auth.refreshProfile();
      const target = resolvePostAuthPath(loaded?.role ?? 'athlete', search.redirect);
      await navigate({ to: target });
    } finally {
      setSubmitting(false);
    }
  };

  if (!auth.loading && auth.isAuthenticated && auth.profile) {
    const workspacePath = resolvePostAuthPath(auth.profile.role, search.redirect);
    return (
      <main className="min-h-dvh px-6 py-12 bg-background">
        <div className="max-w-md mx-auto">
          <Link to="/" className="brand mb-10">reps<span className="text-muted-foreground">.icu</span></Link>
          <section className="border-y border-border py-6 my-6">
            <UserCheck className="text-primary mb-3" />
            <h1 className="text-2xl font-bold">Signed in as {auth.profile.fullName}</h1>
            <p className="text-sm text-muted-foreground mt-2">{auth.profile.email}</p>
            <p className="text-xs font-medium text-foreground mt-3 uppercase tracking-wide">
              {auth.profile.role === 'coach' ? 'Coach account' : 'Athlete account'}
            </p>
          </section>
          <Button className="w-full" asChild>
            <Link to={workspacePath}>Continue to workspace<ArrowRight /></Link>
          </Button>
          <Button variant="outline" className="w-full mt-3" onClick={() => void auth.signOut()}>
            <LogOut />Sign out
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="min-h-dvh px-6 py-12 bg-background">
      <div className="max-w-md mx-auto">
        <Link to="/" className="brand mb-10">reps<span className="text-muted-foreground">.icu</span></Link>
        <div className="flex gap-2 border-b border-border pb-4" role="tablist" aria-label="Account access">
          <Button role="tab" aria-selected={mode === 'signin'} variant={mode === 'signin' ? 'default' : 'ghost'} onClick={() => switchMode('signin')}>Sign In</Button>
          <Button role="tab" aria-selected={mode === 'signup'} variant={mode === 'signup' ? 'default' : 'ghost'} onClick={() => switchMode('signup')}>Sign Up</Button>
        </div>

        <h1 className="text-2xl font-bold mt-8">
          {mode === 'signin' ? 'Sign in to reps.icu' : mode === 'signup' ? 'Create your account' : 'Reset your password'}
        </h1>
        <p className="text-sm text-muted-foreground mt-2">
          {mode === 'signin'
            ? 'Access your coach workspace or athlete training companion.'
            : mode === 'signup'
              ? 'Choose your role to connect your profile in reps.icu.'
              : 'Enter the email on your account and we will send a reset link.'}
        </p>

        {error && (
          <div role="alert" className="mt-5 rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {error}
          </div>
        )}
        {message && (
          <div role="status" className="mt-5 flex items-start gap-2 rounded-md border border-border bg-muted/40 px-4 py-3 text-sm text-foreground">
            <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-primary" />
            <span>{message}</span>
          </div>
        )}

        <form className="mt-6 space-y-4" onSubmit={handleSubmit} noValidate>
          {mode === 'signup' && (
            <>
              <div className="field">
                <label htmlFor="auth-full-name">Full name</label>
                <input id="auth-full-name" className="input" type="text" autoComplete="name" placeholder="Jordan Taylor" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
              </div>
              <fieldset className="space-y-2">
                <legend className="text-xs font-semibold text-foreground">Account type</legend>
                <div className="grid grid-cols-2 gap-3">
                  <button type="button" onClick={() => setRole('coach')} aria-pressed={role === 'coach'} className={`rounded-md border px-3 py-3 text-left transition-colors ${role === 'coach' ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:border-foreground/30'}`}>
                    <div className="flex items-center gap-2 font-semibold text-sm"><Dumbbell size={14} />Coach</div>
                    <p className="text-xs text-muted-foreground mt-1">Manage athletes, programs, and your own training.</p>
                  </button>
                  <button type="button" onClick={() => setRole('athlete')} aria-pressed={role === 'athlete'} className={`rounded-md border px-3 py-3 text-left transition-colors ${role === 'athlete' ? 'border-primary bg-primary/10 text-foreground' : 'border-border text-muted-foreground hover:border-foreground/30'}`}>
                    <div className="flex items-center gap-2 font-semibold text-sm"><ShieldCheck size={14} />Athlete</div>
                    <p className="text-xs text-muted-foreground mt-1">Log sessions, intervals, and bodyweight.</p>
                  </button>
                </div>
              </fieldset>
            </>
          )}

          <div className="field">
            <label htmlFor="auth-email">Email</label>
            <input id="auth-email" className="input" type="email" autoComplete="email" placeholder="you@example.com" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>

          {mode !== 'forgot' && (
            <div className="field">
              <div className="flex items-center justify-between">
                <label htmlFor="auth-password">Password</label>
                {mode === 'signin' && (
                  <button type="button" className="text-xs text-muted-foreground hover:text-foreground underline" onClick={() => switchMode('forgot')}>
                    Forgot password?
                  </button>
                )}
              </div>
              <input id="auth-password" className="input" type="password" autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} placeholder={mode === 'signup' ? 'At least 6 characters' : 'Your password'} value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
          )}

          <Button type="submit" disabled={submitting} className="w-full">
            {submitting
              ? 'Please wait…'
              : mode === 'signin'
                ? 'Sign In'
                : mode === 'signup'
                  ? `Create ${role === 'coach' ? 'Coach' : 'Athlete'} Account`
                  : 'Send Reset Link'}
          </Button>

          {mode === 'forgot' && (
            <Button type="button" variant="ghost" className="w-full" onClick={() => switchMode('signin')}>
              Back to Sign In
            </Button>
          )}
        </form>

        <div className="border-t border-border mt-8 pt-6">
          <p className="text-xs text-muted-foreground mb-3">
            Sample demo data stays separate from signed-in accounts.
          </p>
          <Button variant="outline" className="w-full" asChild>
            <Link to="/">Browse sample-data demo<ArrowRight /></Link>
          </Button>
        </div>
      </div>
    </main>
  );
}