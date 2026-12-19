import { createFileRoute } from "@tanstack/react-router";
import { TrainingApp } from "@/components/training-app";
import { pageHead } from "@/lib/page-head";

export const Route = createFileRoute("/reports")({
  head: () =>
    pageHead(
      "Projected vs. Completed Reports",
      "Compare planned and completed workload, three-pillar balance, fatigue/fitness trends, and pending 1RM reviews across athletes.",
    ),
  component: () => <TrainingApp page="Reports" />,
});
