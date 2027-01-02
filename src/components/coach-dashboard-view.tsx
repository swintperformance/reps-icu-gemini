import { useEffect, useMemo, useState } from "react";
import { Link } from "@tanstack/react-router";
import {
  AlertCircle,
  Check,
  Edit3,
  MessageSquare,
  Pencil,
  Search,
  ShieldAlert,
  Users,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { CoachAnalyticsSection } from "@/components/coach-analytics-section";
import { CoachCrmDrawer, type CoachCrmSavePayload } from "@/components/coach-crm-drawer";
import {
  DEFAULT_MEMBERSHIP_TIERS,
  TIER_FILTER_OPTIONS,
  athleteMatchesTierFilter,
  computeAssignmentQueues,
  resolveAthleteTier,
  type AthleteProgramAssignment,
  type MembershipTier,
  type TierFilterOption,
} from "@/lib/coach-crm";
import {
  fetchAthleteProgramAssignments,
  fetchMembershipTiers,
  updateAthleteActiveStatusInSupabase,
  updateAthleteCrmProfileInSupabase,
} from "@/lib/supabase-crm";
import type { Athlete, Exercise, PendingOneRmReview, Program, Scheduled } from "@/lib/training";

interface CoachDashboardViewProps {
  athletes: Athlete[];
  scheduled: Scheduled[];
  programs: Program[];
  pendingReviews: PendingOneRmReview[];
  exercises?: Exercise[];
  searchQuery: string;
  referenceDate: Date;
  onChangeSearchQuery: (q: string) => void;
  onUpdateAthlete: (athlete: Athlete) => void;
  onEditAthleteModal: (athlete: Athlete) => void;
  onAssignProgram: (program: Program, athleteId: string) => void;
  onApproveReview: (reviewId: string, overrideOneRM?: number) => void;
  onRejectReview: (reviewId: string) => void;
  onNotice: (text: string, tone?: "success" | "error") => void;
}

export function CoachDashboardView({
  athletes,
  scheduled,
  programs,
  pendingReviews,
  exercises,
  searchQuery,
  referenceDate,
  onChangeSearchQuery,
  onUpdateAthlete,
  onEditAthleteModal,
  onAssignProgram,
  onApproveReview,
  onRejectReview,
  onNotice,
}: CoachDashboardViewProps) {
  const [tiers, setTiers] = useState<MembershipTier[]>(DEFAULT_MEMBERSHIP_TIERS);
  const [assignments, setAssignments] = useState<AthleteProgramAssignment[]>([]);
  const [tierFilter, setTierFilter] = useState<TierFilterOption>("All");
  const [statusFilter, setStatusFilter] = useState<"all" | "active" | "inactive">("all");
  const [crmTarget, setCrmTarget] = useState<Athlete | null>(null);
  const [crmSaving, setCrmSaving] = useState(false);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [reviewPanelOpen, setReviewPanelOpen] = useState(false);
  const [overrideDrafts, setOverrideDrafts] = useState<Record<string, string>>({});

  // Load live membership_tiers & athlete_program_assignments on mount.
  useEffect(() => {
    let cancelled = false;
    void Promise.all([fetchMembershipTiers(), fetchAthleteProgramAssignments()]).then(
      ([loadedTiers, loadedAssignments]) => {
        if (cancelled) return;
        setTiers(loadedTiers);
        setAssignments(loadedAssignments);
      },
    );
    return () => {
      cancelled = true;
    };
  }, []);

  const queues = useMemo(
    () =>
      computeAssignmentQueues({
        athletes,
        assignments,
        scheduled,
        pendingReviews,
        referenceDate,
      }),
    [athletes, assignments, scheduled, pendingReviews, referenceDate],
  );

  const filteredAthletes = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return athletes.filter((a) => {
      if (!athleteMatchesTierFilter(a, tierFilter, tiers)) return false;
      const active = a.isActive !== false;
      if (statusFilter === "active" && !active) return false;
      if (statusFilter === "inactive" && active) return false;
      if (!q) return true;
      return `${a.name} ${a.email ?? ""} ${a.program} ${a.sport}`.toLowerCase().includes(q);
    });
  }, [athletes, tierFilter, tiers, statusFilter, searchQuery]);

  const handleToggleActive = async (athlete: Athlete, nextActive: boolean) => {
    setTogglingId(athlete.id);
    const previous = athlete;
    const updated: Athlete = { ...athlete, isActive: nextActive };
    onUpdateAthlete(updated);
    if (crmTarget?.id === athlete.id) setCrmTarget(updated);
    const res = await updateAthleteActiveStatusInSupabase({
      athleteId: athlete.id,
      isActive: nextActive,
    });
    setTogglingId(null);
    if (res.error) {
      onUpdateAthlete(previous);
      if (crmTarget?.id === athlete.id) setCrmTarget(previous);
      onNotice(res.error, "error");
      return;
    }
    onNotice(`${athlete.name} marked ${nextActive ? "Active" : "Inactive"}.`);
  };

  const handleSaveCrm = async (payload: CoachCrmSavePayload) => {
    const target = athletes.find((a) => a.id === payload.athleteId);
    if (!target) return;
    setCrmSaving(true);
    const tierObj = tiers.find((t) => t.id === payload.membershipTierId) ?? null;
    const updated: Athlete = {
      ...target,
      name: payload.fullName,
      initials: payload.fullName
        .split(/\s+/)
        .map((w) => w[0] ?? "")
        .join("")
        .slice(0, 2)
        .toUpperCase(),
      email: payload.email,
      phone: payload.phone,
      crmNotes: payload.crmNotes,
      membershipTierId: payload.membershipTierId,
      membershipTierName: tierObj?.name ?? null,
    };
    const res = await updateAthleteCrmProfileInSupabase(payload);
    setCrmSaving(false);
    if (res.error) {
      onNotice(res.error, "error");
      return;
    }
    onUpdateAthlete(updated);
    setCrmTarget(null);
    onNotice(`Saved CRM profile for ${updated.name}.`);
  };

  const pendingCount = queues.pendingApprovals.length;

  return (
    <div className="coach-lean-dashboard" data-testid="coach-lean-dashboard">
      {/* 1. ACTION QUEUE STRIP (top) */}
      <section
        className="coach-todo-section"
        data-testid="coach-action-queue"
        aria-label="Action Queue Strip"
      >
        <div className="coach-todo-grid">
          <div className="coach-todo-card" data-testid="todo-bucket-1rm">
            <div className="coach-todo-card-head">
              <strong className="inline-flex items-center gap-1.5">
                <ShieldAlert size={13} className="text-primary" />
                Pending 1RM approvals
              </strong>
              <span className="coach-todo-count tabular-nums">{pendingCount}</span>
            </div>
            {pendingCount === 0 ? (
              <p className="coach-todo-empty">No pending 1RM approvals.</p>
            ) : (
              <>
                <ul className="coach-todo-list">
                  {queues.pendingApprovals.slice(0, 3).map((rev) => (
                    <li key={rev.id} className="coach-todo-item">
                      <span className="truncate">
                        <strong>{rev.athleteName}</strong> · {rev.exercise} ({rev.proposedOneRM}{" "}
                        {rev.unit})
                      </span>
                      <button
                        type="button"
                        className="coach-todo-link"
                        onClick={() => setReviewPanelOpen(true)}
                      >
                        Review
                      </button>
                    </li>
                  ))}
                </ul>
                <button
                  type="button"
                  className="crm-queue-expand-btn"
                  onClick={() => setReviewPanelOpen((open) => !open)}
                >
                  {reviewPanelOpen
                    ? "Hide review controls"
                    : `Approve / edit / reject (${pendingCount})`}
                </button>
              </>
            )}
          </div>

          <div className="coach-todo-card" data-testid="todo-bucket-no-program">
            <div className="coach-todo-card-head">
              <strong className="inline-flex items-center gap-1.5">
                <AlertCircle size={13} className="text-primary" />
                No active program
              </strong>
              <span className="coach-todo-count tabular-nums">
                {queues.noActiveProgram.length}
              </span>
            </div>
            {queues.noActiveProgram.length === 0 ? (
              <p className="coach-todo-empty">Every active client has an assigned program.</p>
            ) : (
              <ul className="coach-todo-list">
                {queues.noActiveProgram.map((entry) => (
                  <li key={entry.athleteId} className="coach-todo-item">
                    <span className="truncate">{entry.athleteName}</span>
                    {programs[0] && (
                      <button
                        type="button"
                        className="coach-todo-link"
                        onClick={() => onAssignProgram(programs[0]!, entry.athleteId)}
                      >
                        Assign
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="coach-todo-card" data-testid="todo-bucket-expiring">
            <div className="coach-todo-card-head">
              <strong className="inline-flex items-center gap-1.5">
                <Users size={13} className="text-primary" />
                Expiring in &lt; 7 days
              </strong>
              <span className="coach-todo-count tabular-nums">{queues.expiringSoon.length}</span>
            </div>
            {queues.expiringSoon.length === 0 ? (
              <p className="coach-todo-empty">No programs expiring within 7 days.</p>
            ) : (
              <ul className="coach-todo-list">
                {queues.expiringSoon.map((entry) => (
                  <li key={entry.athleteId} className="coach-todo-item">
                    <span className="truncate">{entry.athleteName}</span>
                    <span className="flex items-center gap-2 shrink-0">
                      <span className="badge-status is-warning tabular-nums">
                        {entry.daysLeft} {entry.daysLeft === 1 ? "day" : "days"} left
                      </span>
                      {programs[0] && (
                        <button
                          type="button"
                          className="coach-todo-link"
                          onClick={() => onAssignProgram(programs[0]!, entry.athleteId)}
                        >
                          Extend
                        </button>
                      )}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>

        {/* Inline expandable 1RM approval queue */}
        {reviewPanelOpen && pendingCount > 0 && (
          <div
            className="crm-review-drawer"
            data-testid="inline-1rm-review-queue"
            aria-label="1RM approval queue"
          >
            <div className="crm-review-drawer-head">
              <strong>max_review_queue · Approve, edit, or reject</strong>
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-7 w-7"
                aria-label="Close 1RM review drawer"
                onClick={() => setReviewPanelOpen(false)}
              >
                <X size={14} />
              </Button>
            </div>
            <div className="pending-reviews-list">
              {queues.pendingApprovals.map((rev) => {
                const draft = overrideDrafts[rev.id] ?? `${rev.proposedOneRM}`;
                const parsed = Number(draft);
                const valid = Number.isFinite(parsed) && parsed > 0;
                return (
                  <div key={rev.id} className="pending-review-row">
                    <div className="pending-review-main">
                      <div className="pending-review-top">
                        <strong>{rev.athleteName}</strong>
                        <span>·</span>
                        <span>{rev.exercise}</span>
                      </div>
                      <div className="pending-review-meta tabular-nums">
                        <span>
                          Proposed:{" "}
                          <strong>
                            {rev.proposedOneRM} {rev.unit}
                          </strong>
                        </span>
                        {rev.previousOneRM !== null && (
                          <span>
                            Previous: {rev.previousOneRM} {rev.unit}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="pending-review-actions">
                      <input
                        type="number"
                        min="1"
                        step="0.5"
                        aria-label={`Edit 1RM for ${rev.athleteName} ${rev.exercise}`}
                        className="input h-8 w-24 text-xs tabular-nums"
                        value={draft}
                        onChange={(e) =>
                          setOverrideDrafts((prev) => ({ ...prev, [rev.id]: e.target.value }))
                        }
                      />
                      <Button
                        type="button"
                        size="sm"
                        disabled={!valid}
                        aria-label={`Approve ${rev.athleteName} ${rev.exercise}`}
                        onClick={() => onApproveReview(rev.id, parsed)}
                      >
                        <Check size={13} />
                        Approve
                      </Button>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        aria-label={`Reject ${rev.athleteName} ${rev.exercise}`}
                        onClick={() => onRejectReview(rev.id)}
                      >
                        <X size={13} />
                        Reject
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {/* 2. ROSTER & CRM TABLE (primary) */}
      <section className="crm-section" aria-label="Roster and CRM">
        <div className="crm-section-head">
          <div>
            <h2>Roster &amp; CRM</h2>
            <p>Quick active/inactive status, membership tier filter, slide-over CRM, and direct messaging.</p>
          </div>
          <div className="crm-controls">
            <label className="crm-search">
              <Search size={13} />
              <input
                type="text"
                aria-label="Search roster"
                placeholder="Search clients…"
                value={searchQuery}
                onChange={(e) => onChangeSearchQuery(e.target.value)}
              />
            </label>
            <select
              className="input h-8 w-auto text-xs"
              aria-label="Filter by membership tier"
              data-testid="crm-tier-filter"
              value={tierFilter}
              onChange={(e) => setTierFilter(e.target.value as TierFilterOption)}
            >
              {TIER_FILTER_OPTIONS.map((opt) => (
                <option key={opt} value={opt}>
                  {opt === "All" ? "All tiers" : opt}
                </option>
              ))}
            </select>
            <select
              className="input h-8 w-auto text-xs"
              aria-label="Filter by active status"
              value={statusFilter}
              onChange={(e) =>
                setStatusFilter(e.target.value as "all" | "active" | "inactive")
              }
            >
              <option value="all">All statuses</option>
              <option value="active">Active</option>
              <option value="inactive">Inactive</option>
            </select>
          </div>
        </div>

        <div className="table-wrap">
          <table className="athlete-table" data-testid="coach-crm-table">
            <thead>
              <tr>
                <th>Athlete</th>
                <th>Tier</th>
                <th className="hide-mobile">Program</th>
                <th>Programming</th>
                <th>Status</th>
                <th className="text-right">Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredAthletes.map((a) => {
                const isActive = a.isActive !== false;
                const tier = resolveAthleteTier(a, tiers);
                const progStatus = queues.athleteStatuses[a.id];
                const progText = !isActive
                  ? "Inactive"
                  : progStatus?.status === "no_program"
                    ? "No active program"
                    : progStatus?.status === "expiring_soon"
                      ? `${progStatus.daysLeft} ${progStatus.daysLeft === 1 ? "day" : "days"} left`
                      : "Active";
                const progClass = !isActive
                  ? "badge-status is-inactive"
                  : progStatus?.status === "no_program"
                    ? "badge-status is-empty"
                    : progStatus?.status === "expiring_soon"
                      ? "badge-status is-warning"
                      : "badge-status";
                return (
                  <tr key={a.id} className={!isActive ? "opacity-65" : undefined}>
                    <td>
                      <div className="person">
                        <div className={`avatar ${a.color}`}>{a.initials}</div>
                        <div className="min-w-0">
                          <strong className="truncate block">{a.name}</strong>
                          <small className="truncate block">{a.email || a.sport}</small>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span className="crm-tier-pill">{tier?.name ?? "Unassigned"}</span>
                    </td>
                    <td className="hide-mobile text-[11px]">{a.program}</td>
                    <td>
                      <span className={progClass}>{progText}</span>
                    </td>
                    <td>
                      <button
                        type="button"
                        disabled={togglingId === a.id}
                        aria-pressed={isActive}
                        aria-label={`Toggle active status for ${a.name}`}
                        data-testid={`active-toggle-${a.id}`}
                        className={`crm-active-toggle ${isActive ? "is-active" : "is-inactive"}`}
                        onClick={() => void handleToggleActive(a, !isActive)}
                      >
                        {isActive ? "Active" : "Inactive"}
                      </button>
                    </td>
                    <td>
                      <div className="inline-flex items-center justify-end gap-1">
                        <Button
                          variant="outline"
                          size="sm"
                          className="h-7 px-2 text-[11px]"
                          aria-label={`Open CRM for ${a.name}`}
                          onClick={() => setCrmTarget(a)}
                        >
                          <Edit3 size={12} />
                          CRM
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title={`Message ${a.name}`}
                          aria-label={`Message ${a.name}`}
                          asChild
                        >
                          <Link to="/messages" search={{ athlete: a.id }}>
                            <MessageSquare size={14} />
                          </Link>
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-7 w-7"
                          title={`Edit maxes: ${a.name}`}
                          aria-label={`Edit athlete: ${a.name}`}
                          onClick={() => onEditAthleteModal(structuredClone(a))}
                        >
                          <Pencil size={13} />
                        </Button>
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          {filteredAthletes.length === 0 && (
            <div className="empty-state">
              <Users />
              <h3>No athletes match this filter</h3>
              <p className="text-xs text-muted-foreground mt-1">
                Try switching the tier filter, status filter, or search query.
              </p>
            </div>
          )}
        </div>
        <div className="table-footer">
          Showing {filteredAthletes.length} of {athletes.length} athletes
          {tierFilter !== "All" ? ` · Tier: ${tierFilter}` : ""}
        </div>
      </section>

      {/* 3. ANALYTICS SECTION (3 Tabs + Shared Global Filters) */}
      <CoachAnalyticsSection
        athletes={athletes}
        scheduled={scheduled}
        pendingReviews={pendingReviews}
        tiers={tiers}
        {...(exercises ? { exercises } : {})}
        referenceDate={referenceDate}
      />

      <CoachCrmDrawer
        athlete={crmTarget}
        tiers={tiers}
        saving={crmSaving}
        onClose={() => setCrmTarget(null)}
        onSave={handleSaveCrm}
        onToggleActive={handleToggleActive}
      />
    </div>
  );
}
