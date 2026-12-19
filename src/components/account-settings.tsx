import { useEffect, useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import { ArrowRight, CheckCircle2, LogIn, LogOut, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/components/auth-context';
import { roleDisplayLabel } from '@/lib/auth';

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
      <h2 className="font-bold text-lg mb-3">Account & profile</h2>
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
                ? `Signed in as ${profile.fullName} (${roleDisplayLabel(profile.role)})`
                : 'Not signed in'}
            </p>
            <p className="text-xs text-muted-foreground mt-1">
              {auth.isAuthenticated && profile
                ? `${profile.email} · Synced with your live Supabase account.`
                : 'Sign in or create a coach or athlete account to access your workouts.'}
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
              <input id="settings-bw" className="input" type="number" inputMode="decimal" enterKeyHint="done" autoComplete="off" min="1" step="0.1" placeholder={weightUnit} value={bodyweight} onChange={(e) => setBodyweight(e.target.value)} />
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
      )}

      {auth.isAuthenticated && profile && (
        <>
          <h2 className="font-bold text-lg mt-8 mb-4">Workspace access</h2>
          <p className="text-sm text-muted-foreground leading-7">
            {profile.role === 'both'
              ? 'Your account has both Coach and Athlete access. Use the switcher below or in the sidebar to change views.'
              : profile.role === 'coach'
                ? 'Your account is set up as a Coach workspace.'
                : 'Your account is set up as an Athlete companion.'}
          </p>
          <div className="flex gap-3 mt-5 flex-wrap">
            {(profile.role === 'coach' || profile.role === 'both') && (
              <Button
                variant={auth.activeViewRole === 'coach' ? 'default' : 'outline'}
                onClick={() => auth.setActiveViewRole('coach')}
                asChild
              >
                <Link to="/">Coach workspace<ArrowRight /></Link>
              </Button>
            )}
            {(profile.role === 'athlete' || profile.role === 'both') && (
              <Button
                variant={auth.activeViewRole === 'athlete' ? 'default' : 'outline'}
                onClick={() => auth.setActiveViewRole('athlete')}
                asChild
              >
                <Link to="/athlete">Athlete companion<ArrowRight /></Link>
              </Button>
            )}
          </div>
        </>
      )}
    </section>
  );
}