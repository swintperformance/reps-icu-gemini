import { useEffect, useState } from 'react';
import { Link } from '@tanstack/react-router';
import { Check, Copy, ExternalLink, QrCode, X } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog';
import { buildCoachInviteUrl } from '@/lib/onboarding';

export function CoachInviteQrModal({
  open,
  coachName,
  inviteCode,
  onOpenChange,
  onEnsureCode,
  onNotice,
}: {
  open: boolean;
  coachName: string;
  inviteCode: string | null;
  onOpenChange: (open: boolean) => void;
  onEnsureCode?: () => Promise<{ inviteCode: string | null; error: string | null }>;
  onNotice?: (text: string) => void;
}) {
  const [resolvedCode, setResolvedCode] = useState<string | null>(inviteCode);
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setResolvedCode(inviteCode);
  }, [inviteCode]);

  useEffect(() => {
    if (!open || !onEnsureCode || inviteCode) return;
    let active = true;
    void onEnsureCode().then((res) => {
      if (!active) return;
      if (res.error) setError(res.error);
      else if (res.inviteCode) setResolvedCode(res.inviteCode);
    });
    return () => {
      active = false;
    };
  }, [inviteCode, onEnsureCode, open]);

  const origin = typeof window !== 'undefined' ? window.location.origin : '';
  const inviteUrl = resolvedCode && origin ? buildCoachInviteUrl(origin, resolvedCode) : null;

  const handleCopy = async () => {
    if (!inviteUrl) return;
    try {
      await navigator.clipboard.writeText(inviteUrl);
      setCopied(true);
      onNotice?.('Permanent coach invite link copied.');
      setTimeout(() => setCopied(false), 2500);
    } catch {
      onNotice?.(`Share this invite link: ${inviteUrl}`);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md" data-testid="coach-invite-qr-modal">
        <div className="flex items-start justify-between gap-3">
          <div>
            <DialogTitle className="flex items-center gap-2 text-lg font-bold">
              <QrCode size={18} className="text-primary" />
              Coach Invite QR Code
            </DialogTitle>
            <DialogDescription className="mt-1 text-xs text-muted-foreground">
              Permanent invite link for <strong>{coachName}</strong>. It never rotates automatically.
            </DialogDescription>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Close QR modal"
            onClick={() => onOpenChange(false)}
          >
            <X size={16} />
          </Button>
        </div>

        {error && (
          <div
            role="alert"
            className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-xs text-destructive"
          >
            {error}
          </div>
        )}

        <div className="mt-2 flex flex-col items-center rounded-xl border border-border bg-white p-6">
          {inviteUrl ? (
            <QRCodeSVG
              value={inviteUrl}
              size={208}
              level="M"
              includeMargin
              bgColor="#ffffff"
              fgColor="#111827"
              title={`Join ${coachName} on reps.icu`}
            />
          ) : (
            <div className="h-[208px] w-[208px] grid place-items-center text-xs text-neutral-600 text-center">
              Generating permanent invite link…
            </div>
          )}
          <p className="mt-3 text-[11px] font-medium text-neutral-700 text-center">
            Scan to sign up as an athlete connected to {coachName}
          </p>
        </div>

        {resolvedCode && (
          <div className="space-y-2 mt-2">
            <label className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground block">
              Permanent invite code: <span className="font-mono text-foreground">{resolvedCode}</span>
            </label>
            <div className="flex items-center gap-2">
              <input
                readOnly
                value={inviteUrl ?? ''}
                aria-label="Permanent coach invite URL"
                className="input flex-1 min-w-0 font-mono text-xs"
                onFocus={(e) => e.currentTarget.select()}
              />
              <Button type="button" size="sm" onClick={() => void handleCopy()} disabled={!inviteUrl}>
                {copied ? <Check size={14} /> : <Copy size={14} />}
                {copied ? 'Copied' : 'Copy'}
              </Button>
            </div>
          </div>
        )}

        <div className="mt-2 flex items-center justify-between gap-2 pt-3 border-t border-border">
          {resolvedCode ? (
            <Button variant="outline" size="sm" asChild>
              <Link to="/join" search={{ coach: resolvedCode }} onClick={() => onOpenChange(false)}>
                <ExternalLink size={13} />
                Preview /join page
              </Link>
            </Button>
          ) : (
            <span />
          )}
          <Button type="button" variant="ghost" size="sm" onClick={() => onOpenChange(false)}>
            Done
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
