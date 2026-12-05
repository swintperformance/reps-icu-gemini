import { useEffect, useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { ArrowRight, CheckCircle2, Database, LogIn, LogOut, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/auth-context';

export function AccountSettings({ onNotice }: { onNotice: (text: string) => void }) {
  const auth = useAuth();
  const profile = auth.profile;

  const [fullName, setFullName] = useState(profile?.fullName ?? '');
  const [dob, setDob] = useState(profile?.dateOfBirth ?? '');
  const [bodyweight, setBodyweight] = useState(profile?.bodyweight != null ? String(profile.bodyweight) : '');
  const [weightUnit, setWeightUnit] = useState<'lb' | 'kg'>(profile?.weightUnit ?? 'lb');
  const [rounding, setRounding] = useState<2.5 | 5>(profile?.weightRoundingIncrement ?? 5);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.fullName);
    setDob(profile.dateOfBirth ?? '');
    setBodyweight(profile.bodyweight != null ? String(profile.bodyweight) : '');
    setWeightUnit(profile.weightUnit);
    setRounding(profile.weightRoundingIncrement);
  }, [profile]);

  const handleProfileSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (!fullName.trim()) {
      setError('Enter your full name.');
      return;
    }
    const parsedBw = bodyweight.trim() === '' ? null : Number(bodyweight);
    if (parsedBw !== null && (!Number.isFinite(parsedBw) || parsedBw <= 0)) {
      setError('Bodyweight must be a positive number.');
      return;
    }

    setSaving(true);
    try {
      const { error: updateError } = await auth.updateProfile({
        fullName: fullName.trim(),
        dateOfBirth: dob.trim() ? dob.trim() : null,
        bodyweight: parsedBw,
        weightUnit,
        weightRoundingIncrement: rounding,
      });
      if (updateError) {
        setError(updateError);
      } else {
        onNotice('Profile saved to your Supabase account.');
      }
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="max-w-2xl">
      <h2 className="font-bold text-lg mb-3">Account & database connection</h2>
      <div className="flex items-center justify-between gap-4 border-y border-border py-5 flex-wrap">
        <div className="flex items-center gap-3">
          {auth.isAuthenticated ? (
            <CheckCircle2 className="text-success shrink-0" />
          ) : (
            <ShieldCheck className="text-muted-foreground shrink-0" />
          )}
          <div>
            <p className="text-sm font-semibold">
              {auth.isAuthenticated && profile
                ? `Signed in as ${profile.fullName} (${profile.role === 'coach' ? 'Coach' : 'Athlete'})`
                : 'Supabase connected · Not signed in'}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {auth.isAuthenticated && profile
                ? `${profile.email} · Connected to your reps.icu profiles table.`
                : 'Sign in or create a coach or athlete account to sync your profile with Supabase.'}
            </p>
          </div>
        </div>
        {auth.isAuthenticated ? (
          <Button variant="outline" size="sm" onClick={() => void auth.signOut()}>
            <LogOut size={14} />Sign Out
          </Button>
        ) : (
          <Button size="sm" asChild>
            <Link to="/auth"><LogIn size={14} />Sign In / Sign Up<ArrowRight /></Link>
          </Button>
        )}
      </div>

      {auth.isAuthenticated && profile && (
        <>
          <div className="mt-6 rounded-md border border-border p-4 flex items-center justify-between gap-4 flex-wrap">
            <div className="flex items-center gap-3">
              <Database size={18} className="text-muted-foreground shrink-0" />
              <div>
                <p className="text-sm font-semibold">Sample demo data: {auth.demoMode ? 'On' : 'Off'}</p>
                <p className="text-xs text-muted-foreground mt-1">
                  {auth.demoMode
                    ? 'Showing sample athletes and programs for preview without changing your database.'
                    : 'Showing your live account workspace separately from sample demo fixtures.'}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => {
                const next = !auth.demoMode;
                auth.setDemoMode(next);
                onNotice(next ? 'Sample demo data enabled for preview.' : 'Switched to your live account workspace.');
              }}
            >
              {auth.demoMode ? 'Use live account data' : 'Preview sample data'}
            </Button>
          </div>

          <form className="mt-8 space-y-4" onSubmit={handleProfileSubmit} noValidate>
            <h2 className="font-bold text-lg">Your profile</h2>
            {error && (
              <div role="alert" className="rounded-md border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive">
                {error}
              </div>
            )}
            <div className="field">
              <label htmlFor="settings-name">Full name</label>
              <input id="settings-name" className="input" value={fullName} onChange={(e) => setFullName(e.target.value)} required />
            </div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="settings-dob">Date of birth</label>
                <input id="settings-dob" className="input" type="date" value={dob} onChange={(e) => setDob(e.target.value)} />
              </div>
              <div className="field">
                <label htmlFor="settings-bw">Bodyweight</label>
                <input id="settings-bw" className="input" type="number" min="1" step="0.1" placeholder={weightUnit} value={bodyweight} onChange={(e) => setBodyweight(e.target.value)} />
              </div>
            </div>
            <div className="form-grid">
              <div className="field">
                <label htmlFor="settings-unit">Weight unit</label>
                <select id="settings-unit" className="input" value={weightUnit} onChange={(e) => setWeightUnit(e.target.value === 'kg' ? 'kg' : 'lb')}>
                  <option value="lb">Pounds (lb)</option>
                  <option value="kg">Kilograms (kg)</option>
                </select>
              </div>
              <div className="field">
                <label htmlFor="settings-rounding">Weight rounding increment</label>
                <select id="settings-rounding" className="input" value={String(rounding)} onChange={(e) => setRounding(Number(e.target.value) === 2.5 ? 2.5 : 5)}>
                  <option value="5">5 {weightUnit} (default)</option>
                  <option value="2.5">2.5 {weightUnit}</option>
                </select>
              </div>
            </div>
            <Button type="submit" disabled={saving}>{saving ? 'Saving profile…' : 'Save profile'}</Button>
          </form>
        </>
      )}

      <h2 className="font-bold text-lg mt-8 mb-4">Coach & athlete workspaces</h2>
      <p className="text-sm text-muted-foreground leading-7">
        {auth.isAuthenticated && !auth.isCoach
          ? 'Your account is set up as an athlete. Use the Athlete companion to log workouts and bodyweight.'
          : 'Use the workspace switcher to move between coaching and your own training companion.'}
      </p>
      <div className="flex gap-3 mt-5 flex-wrap">
        {(!auth.isAuthenticated || auth.isCoach) && (
          <Button asChild><Link to="/">Coach workspace<ArrowRight /></Link></Button>
        )}
        <Button variant={auth.isAuthenticated && !auth.isCoach ? 'default' : 'outline'} asChild>
          <Link to="/athlete">Athlete companion<ArrowRight /></Link>
        </Button>
      </div>
    </section>
  );
}