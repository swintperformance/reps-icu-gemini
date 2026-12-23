import { createFileRoute } from "@tanstack/react-router";
import { TrainingApp } from '@/components/training-app';

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "reps.icu" },
      {
        name: "description",
        content:
          "Manage athletes, training programs, and scheduled workouts in your reps.icu coaching workspace.",
      },
      { property: "og:title", content: "reps.icu" },
      {
        property: "og:description",
        content:
          "Manage athletes, training programs, and scheduled workouts in your reps.icu coaching workspace.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: Index,
});

// IMPORTANT: Replace this placeholder. See ./README.md for routing conventions.
function Index() {
  return <TrainingApp page="Dashboard" />;
}
