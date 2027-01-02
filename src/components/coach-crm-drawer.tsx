import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Check, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import type { MembershipTier } from "@/lib/coach-crm";
import type { Athlete } from "@/lib/training";

export interface CoachCrmSavePayload {
  athleteId: string;
  fullName: string;
  email: string;
  phone: string;
  crmNotes: string;
  membershipTierId: string | null;
}

interface CoachCrmDrawerProps {
  athlete: Athlete | null;
  tiers: readonly MembershipTier[];
  saving?: boolean;
  onClose: () => void;
  onSave: (payload: CoachCrmSavePayload) => void | Promise<void>;
  onToggleActive: (athlete: Athlete, nextActive: boolean) => void | Promise<void>;
}

export function CoachCrmDrawer({
  athlete,
  tiers,
  saving = false,
  onClose,
  onSave,
  onToggleActive,
}: CoachCrmDrawerProps) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [crmNotes, setCrmNotes] = useState("");
  const [membershipTierId, setMembershipTierId] = useState<string>("");

  useEffect(() => {
    if (!athlete) return;
    setFullName(athlete.name ?? "");
    setEmail(athlete.email ?? "");
    setPhone(athlete.phone ?? "");
    setCrmNotes(athlete.crmNotes ?? "");
    setMembershipTierId(athlete.membershipTierId ?? "");
  }, [athlete]);

  const isActive = athlete ? athlete.isActive !== false : true;

  return (
    <Sheet
      open={Boolean(athlete)}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <SheetContent
        side="right"
        className="w-full sm:max-w-md overflow-y-auto"
        data-testid="crm-drawer"
      >
        <SheetHeader>
          <SheetTitle>{athlete ? `${athlete.name} · CRM` : "Athlete CRM"}</SheetTitle>
          <SheetDescription>
            Update contact info, coaching notes, active status, and membership tier.
          </SheetDescription>
        </SheetHeader>

        {athlete && (
          <form
            className="mt-6 space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              void onSave({
                athleteId: athlete.id,
                fullName: fullName.trim() || athlete.name,
                email: email.trim(),
                phone: phone.trim(),
                crmNotes: crmNotes.trim(),
                membershipTierId: membershipTierId || null,
              });
            }}
          >
            <div className="flex items-center justify-between gap-3 rounded-lg border border-border bg-muted/40 px-3 py-2.5">
              <div>
                <p className="text-xs font-semibold">Roster Status</p>
                <p className="text-[11px] text-muted-foreground">
                  {isActive ? "Active in roster & metrics" : "Inactive (archived from billing)"}
                </p>
              </div>
              <Button
                type="button"
                size="sm"
                variant={isActive ? "default" : "outline"}
                aria-pressed={isActive}
                onClick={() => void onToggleActive(athlete, !isActive)}
              >
                {isActive ? "Active" : "Inactive"}
              </Button>
            </div>

            <label className="block space-y-1">
              <span className="input-label">Full name</span>
              <input
                className="input"
                type="text"
                required
                aria-label="CRM full name"
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="input-label">Email</span>
              <input
                className="input"
                type="email"
                aria-label="CRM email"
                placeholder="athlete@example.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="input-label">Phone</span>
              <input
                className="input"
                type="tel"
                aria-label="CRM phone"
                placeholder="(555) 123-4567"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </label>

            <label className="block space-y-1">
              <span className="input-label">Membership tier</span>
              <select
                className="input"
                aria-label="CRM membership tier"
                value={membershipTierId}
                onChange={(e) => setMembershipTierId(e.target.value)}
              >
                <option value="">Unassigned</option>
                {tiers.map((tier) => (
                  <option key={tier.id} value={tier.id}>
                    {tier.name} (${tier.listPriceMonthly}/mo)
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="input-label">CRM notes</span>
              <textarea
                className="input min-h-[110px] py-2 resize-y"
                aria-label="CRM notes"
                placeholder="Goals, injury context, check-in cadence, billing notes…"
                value={crmNotes}
                onChange={(e) => setCrmNotes(e.target.value)}
              />
            </label>

            <div className="flex items-center justify-between gap-2 pt-3 border-t border-border flex-wrap">
              <Button type="button" variant="outline" size="sm" asChild>
                <Link to="/messages" search={{ athlete: athlete.id }} onClick={onClose}>
                  <MessageSquare size={14} />
                  Message
                </Link>
              </Button>
              <div className="flex items-center gap-2">
                <Button type="button" variant="outline" size="sm" onClick={onClose}>
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={saving || !fullName.trim()}>
                  <Check size={14} />
                  {saving ? "Saving…" : "Save CRM"}
                </Button>
              </div>
            </div>
          </form>
        )}
      </SheetContent>
    </Sheet>
  );
}
