import { useEffect, useState } from "react";
import { AlertTriangle, Trash2 } from "lucide-react";
import { format, parseISO } from "date-fns";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  selectSessionsForProgramRemoval,
  type AssignedProgramBatch,
  type ProgramRemovalMode,
} from "@/lib/training";

function formatStartDate(iso: string): string {
  try {
    return format(parseISO(iso), "MMM d, yyyy");
  } catch {
    return iso;
  }
}

export function RemoveAssignedProgramDialog({
  batch,
  athleteName,
  submitting = false,
  onClose,
  onConfirm,
}: {
  batch: AssignedProgramBatch | null;
  athleteName?: string | undefined;
  submitting?: boolean;
  onClose: () => void;
  onConfirm: (mode: ProgramRemovalMode, idsToRemove: string[], protectedCount: number) => void;
}) {
  const [mode, setMode] = useState<ProgramRemovalMode>("incomplete_future");

  useEffect(() => {
    setMode("incomplete_future");
  }, [batch?.key]);

  if (!batch) return null;

  const incompletePreview = selectSessionsForProgramRemoval(batch.sessions, "incomplete_future");
  const allPreview = selectSessionsForProgramRemoval(batch.sessions, "all");
  const activePreview = mode === "incomplete_future" ? incompletePreview : allPreview;

  return (
    <Dialog open={Boolean(batch)} onOpenChange={(open) => !open && !submitting && onClose()}>
      <DialogContent className="max-w-md" data-testid="remove-program-dialog">
        <DialogTitle className="flex items-center gap-2 text-base">
          <AlertTriangle size={16} className="text-destructive shrink-0" />
          Remove assigned program
        </DialogTitle>
        <DialogDescription className="text-xs leading-relaxed">
          Remove <strong>{batch.programName}</strong>
          {athleteName ? (
            <>
              {" "}
              from <strong>{athleteName}</strong>’s calendar
            </>
          ) : (
            " from this calendar"
          )}{" "}
          (started {formatStartDate(batch.startDate)}).
        </DialogDescription>

        <div className="mt-3 space-y-2" role="radiogroup" aria-label="Removal option">
          <label
            className={`flex items-start gap-2.5 rounded-md border p-3 text-xs cursor-pointer transition-colors ${
              mode === "incomplete_future"
                ? "border-primary bg-primary/5"
                : "border-border hover:bg-muted/40"
            }`}
          >
            <input
              type="radio"
              name="remove-program-mode"
              value="incomplete_future"
              checked={mode === "incomplete_future"}
              onChange={() => setMode("incomplete_future")}
              data-testid="remove-program-option-incomplete"
              className="mt-0.5"
            />
            <div className="space-y-0.5">
              <div className="font-semibold text-foreground">
                Remove future / incomplete workouts only (Recommended)
              </div>
              <div className="text-muted-foreground">
                Removes {incompletePreview.toRemove.length} incomplete{" "}
                {incompletePreview.toRemove.length === 1 ? "workout" : "workouts"} and protects{" "}
                {incompletePreview.protectedSessions.length} completed{" "}
                {incompletePreview.protectedSessions.length === 1 ? "log" : "logs"}.
              </div>
            </div>
          </label>

          <label
            className={`flex items-start gap-2.5 rounded-md border p-3 text-xs cursor-pointer transition-colors ${
              mode === "all"
                ? "border-destructive bg-destructive/5"
                : "border-border hover:bg-muted/40"
            }`}
          >
            <input
              type="radio"
              name="remove-program-mode"
              value="all"
              checked={mode === "all"}
              onChange={() => setMode("all")}
              data-testid="remove-program-option-all"
              className="mt-0.5"
            />
            <div className="space-y-0.5">
              <div className="font-semibold text-foreground">
                Remove all workouts from this assignment
              </div>
              <div className="text-muted-foreground">
                Deletes all {allPreview.toRemove.length}{" "}
                {allPreview.toRemove.length === 1 ? "workout" : "workouts"}
                {incompletePreview.protectedSessions.length > 0
                  ? `, including ${incompletePreview.protectedSessions.length} completed ${incompletePreview.protectedSessions.length === 1 ? "log" : "logs"}`
                  : ""}
                .
              </div>
            </div>
          </label>
        </div>

        <p className="mt-2 text-[11px] text-muted-foreground">
          Your source template in Programs and Workout Library will not be deleted or changed.
        </p>

        <div className="mt-4 flex items-center justify-end gap-2">
          <Button type="button" variant="outline" size="sm" disabled={submitting} onClick={onClose}>
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            size="sm"
            disabled={submitting || activePreview.toRemove.length === 0}
            data-testid="confirm-remove-program-btn"
            onClick={() =>
              onConfirm(
                mode,
                activePreview.toRemove.map((s) => s.id),
                activePreview.protectedSessions.length,
              )
            }
          >
            <Trash2 size={13} />
            {submitting
              ? "Removing…"
              : activePreview.toRemove.length === 0
                ? "Nothing to remove"
                : `Remove ${activePreview.toRemove.length} ${activePreview.toRemove.length === 1 ? "workout" : "workouts"}`}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
