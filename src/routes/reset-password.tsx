import { useEffect, useState, type FormEvent } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { ArrowRight, CheckCircle2, KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { supabase } from '@/integrations/supabase/client';
import { validatePasswordReset } from '@/lib/auth';
import { friendlyAuthError } from '@/lib/supabase-errors';
import { pageHead } from '@/lib/page-head';

export const Route = createFileRoute('/reset-password')({
  head: () => pageHead('Set a new password', 'Complete your reps.icu password reset.'),
  component: ResetPasswordPage,
});

function ResetPasswordPage() {
  const navigate = useNavigate();
  const [recoveryReady, setRecoveryReady] = useState(false);
  const [checking, setChecking] = useState(true);
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  useEffect(() => {
    const hashHasRecovery = window.location.hash.includes('type=recovery');
    if (hashHasRecovery) setRecoveryReady(true);

    let active = true;
    void supabase.auth.getSession().then(({ data }) => {
      if (!active) return;
      if (data.session && hashHasRecovery) setRecoveryReady(true);
      setChecking(false);
    });

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event) => {
      if (!active) return;
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryReady(true);
        setChecking(false);
      }
    });

    return () => {
      active = false;
      subscription.unsubscribe();
    };
  }, []);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    const validationError = validatePasswordReset(password, confirmPassword);
    if (validationError) {
      setError(validationError);
      return;
    }

    setSubmitting(true);
    try {
      const { error: updateError } = await supabase.auth.updateUser({ password });
      if (updateError) {
        setError(friendlyAuthError('reset', updateError));
        return;
      }
      setDone(true);
      setPassword('');
      setConfirmPassword('');
    } catch (err) {
      setError(friendlyAuthError('reset', err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="min-h-dvh px-6 py-12 bg-background">
      <div className="max-w-md mx-auto">
        <Link to="/" className="brand mb-10">reps<span className="text-muted-foreground">.icu</span></Link>
        <h1 className="text-2xl font-bold flex items-center gap-2"><KeyRound size={20} />Set a new password</h1>

        {done ? (
          <section className="border-y border-border py-6 my-6 space-y-4">
            <div className="flex items-start gap-2 text-sm">
              <CheckCircle2 size={18} className="text-primary shrink-0 mt-0.5" />
              <span>Your password has been updated. You can now continue to your workspace.</span>
            </div>
            <Button className="w-full" onClick={() => void navigate({ to: '/auth', replace: true })}>
              Continue<ArrowRight />
            </Button>
          </section>
        ) : !checking && !recoveryReady ? (
          <section className="border-y border-border py-6 my-6 space-y-4">
            <p className="text-sm text-muted-foreground leading-6">
              This password reset link is missing or expired. Request a new reset link from the sign-in screen.
            </p>
            <Button variant="outline" className="w-full" asChild>
              <Link to="/auth">Return to Sign In<ArrowRight /></Link>
            </Button>
          </section>
        ) : (
          <form className="mt-6 space-y-4" onSubmit={handleSubmit} noValidate>
            {error && (
              <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                {error}
              </div>
            )}
            <div className="field">
              <label htmlFor="reset-password">New password</label>
              <input suppressHydrationWarning id="reset-password" className="input" type="password" autoComplete="new-password" placeholder="At least 6 characters" value={password} onChange={(e) => setPassword(e.target.value)} required />
            </div>
            <div className="field">
              <label htmlFor="reset-confirm">Confirm new password</label>
              <input suppressHydrationWarning id="reset-confirm" className="input" type="password" autoComplete="new-password" placeholder="Re-enter password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required />
            </div>
            <Button type="submit" disabled={submitting} className="w-full">
              {submitting ? 'Updating password…' : 'Update password'}
            </Button>
          </form>
        )}
      </div>
    </main>
  );
}