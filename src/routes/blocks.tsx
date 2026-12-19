import { createFileRoute } from "@tanstack/react-router";
import { TrainingApp } from "@/components/training-app";
import { pageHead } from "@/lib/page-head";

export const Route = createFileRoute("/blocks")({
  head: () =>
    pageHead(
      "Saved blocks library",
      "Create, edit, duplicate, and organize reusable workout blocks for program templates.",
    ),
  component: () => <TrainingApp page="Blocks" />,
});
