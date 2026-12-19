import { useState } from "react";
import { AlertTriangle, Check, ShieldAlert, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PendingOneRmReview } from "@/lib/training";

type PendingOneRmReviewsPanelProps = {
  reviews: PendingOneRmReview[];
  onApprove: (reviewId: string, overrideOneRM?: number) => void;
  onDismiss: (reviewId: string) => void;
  hideWhenEmpty?: boolean;
};

export function PendingOneRmReviewsPanel({
  reviews,
  onApprove,
  onDismiss,
  hideWhenEmpty = false,
}: PendingOneRmReviewsPanelProps) {
  const [overrideDrafts, setOverrideDrafts] = useState<Record<string, string>>({});
  const pending = reviews.filter((r) => r.status === "pending");

  if (hideWhenEmpty && pending.length === 0) {
    return null;
  }

  return (
    <section
      className="pending-reviews-card"
      data-testid="pending-1rm-reviews-panel"
      aria-label="Pending 1RM Reviews"
    >
      <div className="pending-reviews-head">
        <div>
          <div className="pending-reviews-title-row">
            <ShieldAlert size={16} className="text-primary" />
            <h3>Pending 1RM Reviews</h3>
            <span
              className="pending-reviews-count tabular-nums"
              data-testid="pending-reviews-count"
            >
              {pending.length}
            </span>
          </div>
          <p className="pending-reviews-subtitle">
            Athlete Reps (AMRAP) and Load (Rep-Max) test submissions wait here for coach approval
            before updating athlete 1RMs.
          </p>
        </div>
      </div>

      {pending.length === 0 ? (
        <div className="pending-reviews-empty">
          No pending 1RM reviews. Sets marked <strong>Reps</strong> or <strong>Load</strong> in a
          workout will queue here once logged by an athlete.
        </div>
      ) : (
        <div className="pending-reviews-list">
          {pending.map((review) => {
            const draftValue = overrideDrafts[review.id] ?? `${review.proposedOneRM}`;
            const parsedOverride = Number(draftValue);
            const isValidOverride = Number.isFinite(parsedOverride) && parsedOverride > 0;
            const testLabel = review.testMode === "rep_out" ? "Reps · AMRAP" : "Load · Rep-Max";
            const deltaText =
              review.deltaPercent !== null
                ? `${review.deltaPercent >= 0 ? "+" : ""}${review.deltaPercent}%`
                : "New 1RM";

            return (
              <div
                key={review.id}
                className="pending-review-row"
                data-testid={`pending-review-${review.id}`}
              >
                <div className="pending-review-main">
                  <div className="pending-review-top">
                    <strong className="pending-review-athlete">{review.athleteName}</strong>
                    <span className="pending-review-dot">·</span>
                    <span className="pending-review-exercise">{review.exercise}</span>
                    <span
                      className={`pending-review-mode ${review.testMode === "rep_out" ? "rep-out" : "rep-max"}`}
                    >
                      {testLabel}
                    </span>
                  </div>
                  <div className="pending-review-meta tabular-nums">
                    <span>
                      Logged:{" "}
                      <strong>
                        {review.loggedWeight} {review.unit} × {review.loggedReps}
                        {review.rir !== undefined ? ` @ ${review.rir} RIR` : ""}
                      </strong>
                    </span>
                    <span>
                      Current 1RM:{" "}
                      <strong>
                        {review.previousOneRM !== null
                          ? `${review.previousOneRM} ${review.unit}`
                          : "None"}
                      </strong>
                    </span>
                    <span>
                      Proposed e1RM:{" "}
                      <strong className="text-foreground">
                        {review.proposedOneRM} {review.unit}
                      </strong>{" "}
                      <span
                        className={`pending-review-delta ${
                          review.deltaPercent !== null && review.deltaPercent >= 15
                            ? "is-jump"
                            : review.deltaPercent !== null && review.deltaPercent <= -15
                              ? "is-drop"
                              : ""
                        }`}
                      >
                        ({deltaText})
                      </span>
                    </span>
                    <span className="pending-review-session">
                      {review.workoutName} · {review.workoutDate}
                    </span>
                  </div>

                  {review.warnings.length > 0 && (
                    <div className="pending-review-warnings">
                      {review.warnings.map((w) => (
                        <span
                          key={w.code}
                          className={`pending-review-warning ${w.severity === "high" ? "severity-high" : ""}`}
                        >
                          <AlertTriangle size={11} />
                          {w.message}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div className="pending-review-actions">
                  <label className="pending-review-override-field">
                    <span>Approved 1RM ({review.unit})</span>
                    <input
                      type="number"
                      inputMode="decimal"
                      enterKeyHint="done"
                      autoComplete="off"
                      min="1"
                      step="0.5"
                      aria-label={`Approved 1RM for ${review.athleteName} ${review.exercise}`}
                      className="input h-8 w-24 text-xs tabular-nums"
                      value={draftValue}
                      onChange={(e) =>
                        setOverrideDrafts((prev) => ({
                          ...prev,
                          [review.id]: e.target.value,
                        }))
                      }
                    />
                  </label>
                  <Button
                    type="button"
                    size="sm"
                    disabled={!isValidOverride}
                    aria-label={`Approve ${review.athleteName} ${review.exercise} 1RM`}
                    onClick={() => onApprove(review.id, parsedOverride)}
                  >
                    <Check size={13} />
                    Approve
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Dismiss ${review.athleteName} ${review.exercise} 1RM`}
                    onClick={() => onDismiss(review.id)}
                  >
                    <X size={13} />
                    Dismiss
                  </Button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
