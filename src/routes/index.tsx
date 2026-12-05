import { createFileRoute } from "@tanstack/react-router";
import { TrainingApp } from '@/components/training-app';
import { pageHead } from '@/lib/page-head';

// The home route ships no og:image, so serve-time hosting can inject the
// project's social preview (explicit og:image or latest screenshot).
export const Route = createFileRoute("/")({
  head: () => pageHead('Coach dashboard', 'Manage athletes, training programs, and scheduled workouts in your reps.icu coaching workspace.'),
  component: Index,
});

// IMPORTANT: Replace this placeholder. See ./README.md for routing conventions.
function Index() {
  return <TrainingApp page="Dashboard" />;
}
