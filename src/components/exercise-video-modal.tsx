import { ExternalLink } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { isSafeMediaUrl, toYouTubeNoCookieEmbedUrl } from "@/lib/exercise-library";

export function ExerciseVideoModal({
  open,
  onOpenChange,
  exerciseName,
  videoUrl,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  exerciseName: string;
  videoUrl: string | null | undefined;
}) {
  const safeUrl = isSafeMediaUrl(videoUrl);
  const embedUrl = toYouTubeNoCookieEmbedUrl(videoUrl);

  return (
    <Dialog open={open && Boolean(safeUrl)} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-3xl">
        <DialogHeader>
          <DialogTitle>{exerciseName}</DialogTitle>
          <DialogDescription>Exercise reference video</DialogDescription>
        </DialogHeader>
        {embedUrl ? (
          <div className="relative w-full overflow-hidden rounded-md border border-border bg-black aspect-video">
            <iframe
              src={embedUrl}
              title={`${exerciseName} video`}
              className="h-full w-full border-0"
              allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          </div>
        ) : safeUrl ? (
          <div className="rounded-md border border-border bg-muted/40 p-5 text-sm">
            <p className="text-muted-foreground mb-3">
              This video link cannot be embedded directly inside the app.
            </p>
            <Button asChild size="sm" variant="outline">
              <a href={safeUrl} target="_blank" rel="noopener noreferrer">
                <ExternalLink size={14} />
                Open video link
              </a>
            </Button>
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
