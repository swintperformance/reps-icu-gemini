import { useEffect, useState, type FormEvent } from 'react';
import { Link } from '@tanstack/react-router';
import {
  ArrowRight,
  Check,
  CheckCircle2,
  Copy,
  Dumbbell,
  Link2,
  LogIn,
  LogOut,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { CoachInviteQrModal } from '@/components/coach-invite-qr-modal';
import { useAuth } from '@/components/auth-context';
import { hasExternalCoach, roleDisplayLabel } from '@/lib/auth';
import { buildCoachInviteUrl, resolvePermanentInviteCode } from '@/lib/onboarding';

export function AccountSettings({ onNotice }: { onNotice: (text: string) => void }) {
  const auth = useAuth();
  const profile = auth.profile;

  const [fullName, setFullName] = useState(profile?.fullName ?? '');
  const [dob, setDob] = useState(profile?.dateOfBirth ?? '');
  const [bodyweight, setBodyweight] = useState(profile?.bodyweight != null ? String(profile.bodyweight) : '');
  const [weightUnit, setWeightUnit] = useState<'lb' | 'kg'>(profile?.weightUnit ?? 'lb');
  const [rounding, setRounding] = useState<2.5 | 5>(profile?.weightRoundingIncrement ?? 5);
  const [saving, setSaving] = useState(false);
  const [enablingCoach, setEnablingCoach] = useState(false);
  const [copiedInvite, setCopiedInvite] = useState(false);
  const [qrOpen, setQrOpen] = useState(false);
  const [error, setError] = useState('');
  const [coachUpgradeError, setCoachUpgradeError] = useState('');

  useEffect(() => {
    if (!profile) return;
    setFullName(profile.fullName);
    setDob(profile.dateOfBirth ?? '');
    setBodyweight(profile.bodyweight != null ? String(profile.bodyweight) : '');
    setWeightUnit(profile.weightUnit);
    setRounding(profile.weightRoundingIncrement);
  }, [profile]);

  const isCoachCapable = Boolean(profile && (profile.role === 'coach' || profile.role === 'both'));
  useEffect(() => {
    if (!isCoachCapable || !profile || profile.inviteCode) return;
    void auth.ensureCoachInviteCode();
  }, [auth, isCoachCapable, profile]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const coachInviteCode = resolvePermanentInviteCode(profile) ?? '';
  const coachInviteUrl =
    isCoachCapable && origin && coachInviteCode
      ? buildCoachInviteUrl(origin, coachInviteCode)
      : null;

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

  const handleEnableCoachDashboard = async () => {
    setCoachUpgradeError('');
    setEnablingCoach(true);
    try {
      const { error: upgradeError } = await auth.enableCoachDashboard();
      if (upgradeError) {
        setCoachUpgradeError(upgradeError);
      } else {
        onNotice('Coach Dashboard enabled. You can now switch between Coach and Athlete views.');
      }
    } finally {
      setEnablingCoach(false);
    }
  };

  const handleCopyInviteLink = async () => {
    if (!coachInviteUrl) return;
    try {
      await navigator.clipboard.writeText(coachInviteUrl);
      setCopiedInvite(true);
      onNotice('Coach invite link copied to clipboard.');
      setTimeout(() => setCopiedInvite(false), 2500);
    } catch {
      onNotice(`Share this link: ${coachInviteUrl}`);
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
                ? `${profile.email} · ${hasExternalCoach(profile) ? 'Connected to coach' : 'Independent profile'} · Live Supabase`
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
              ? 'Your account has both Coach and Athlete access. Coach-assigned sessions remain clearly separated from personal drafts on your calendar.'
              : profile.role === 'coach'
                ? 'Your account is set up as a Coach workspace.'
                : 'Your account is set up as an Athlete companion.'}
          </p>

          {profile.role === 'athlete' && (
            <div
              className="mt-4 rounded-lg border border-border bg-card p-4"
              data-testid="enable-coach-dashboard-card"
            >
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-md bg-primary/15 text-primary grid place-items-center shrink-0">
                  <Dumbbell size={16} />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-semibold">Want to build your own programs or coach others?</h3>
                  <p className="text-xs text-muted-foreground mt-1 leading-5">
                    Enable the Coach Dashboard to upgrade your account to Coach &amp; Athlete while
                    keeping coach-assigned workouts clearly separate from personal drafts.
                  </p>
                  {coachUpgradeError && (
                    <div
                      role="alert"
                      className="mt-3 rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
                    >
                      {coachUpgradeError}
                    </div>
                  )}
                  <Button
                    type="button"
                    size="sm"
                    className="mt-3"
                    disabled={enablingCoach}
                    onClick={() => void handleEnableCoachDashboard()}
                  >
                    <Dumbbell size={14} />
                    {enablingCoach ? 'Enabling…' : 'Enable Coach Dashboard'}
                  </Button>
                </div>
              </div>
            </div>
          )}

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

          {coachInviteUrl && (
            <div className="mt-8 rounded-lg border border-border bg-card p-4" data-testid="coach-invite-card">
              <div className="flex items-start gap-3">
                <div className="h-9 w-9 rounded-md bg-muted text-foreground grid place-items-center shrink-0">
                  <Link2 size={16} />
                </div>
                <div className="flex-1 min-w-0">
                  <h3 className="text-sm font-semibold">Athlete invite link</h3>
                  <p className="text-xs text-muted-foreground mt-1 leading-5">
                    Share this link or turn it into a QR code so athletes join directly into the
                    streamlined Athlete workspace linked to you.
                  </p>
                  <div className="mt-3 flex items-center gap-2 flex-wrap sm:flex-nowrap">
                    <input
                      readOnly
                      value={coachInviteUrl}
                      aria-label="Coach invite link"
                      className="input flex-1 min-w-0 font-mono text-xs"
                      onFocus={(e) => e.currentTarget.select()}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => void handleCopyInviteLink()}
                    >
                      {copiedInvite ? <Check size={14} /> : <Copy size={14} />}
                      {copiedInvite ? 'Copied' : 'Copy link'}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => setQrOpen(true)}
                    >
                      <QrCode size={14} />
                      QR Code
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {coachInviteUrl && profile && (
            <CoachInviteQrModal
              open={qrOpen}
              coachName={profile.fullName}
              inviteCode={coachInviteCode || null}
              onOpenChange={setQrOpen}
              onEnsureCode={auth.ensureCoachInviteCode}
              onNotice={onNotice}
            />
          )}
        </>
      )}
    </section>
  );
}