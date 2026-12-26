import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ExerciseLibraryView } from "@/components/exercise-library-view";
import { V7_EXERCISE_CATEGORIES, type Exercise } from "@/lib/exercise-library";

const sampleV7Exercises: Exercise[] = [
  {
    id: "v7-mp-1",
    name: "Thoracic Open Book",
    category: "Mobility/Isometric",
    subCategory: "Mobility - Thoracic",
    catalogVersion: "v7",
    isStock: true,
    defaultEffort: "Movement Prep (MP)",
    loadBasis: "time_only",
    defaultTrackingMode: "interval",
    defaultLoadType: "none",
    requiresWeight: false,
    defaultReps: "8/side",
    defaultWorkSeconds: 40,
    defaultIntervalSeconds: 60,
    defaultRestSeconds: 20,
    eTier: 0,
    fStruct: 0,
    mTier: 0.25,
    isUnilateral: true,
    implementCount: 1,
    repMultiplier: 1,
    plyoRating: null,
    bodyweightFactor: 0,
    gifUrl: "https://cdn.example.com/open-book.gif",
    youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
  },
  {
    id: "custom-core-1",
    name: "Coach Side Plank Pulse",
    category: "Core",
    subCategory: "Core - Lateral",
    isStock: false,
    defaultEffort: "Repetition Effort (RE)",
    loadBasis: "time_only",
    requiresWeight: false,
    defaultLoadType: "none",
    eTier: 0.35,
    fStruct: 0.35,
    mTier: 0.4,
    isUnilateral: true,
    implementCount: 1,
    plyoRating: null,
    bodyweightFactor: 0.2,
  },
];

describe("ExerciseLibraryView v7 catalog support", () => {
  it("renders MP filter, all 9 v7 sub-category filter chips, custom rows, media links, and v7 editor metrics", () => {
    const onOpenEditor = vi.fn();
    const { rerender } = render(
      <ExerciseLibraryView
        exercises={sampleV7Exercises}
        editorTarget={null}
        onOpenEditor={onOpenEditor}
        onCloseEditor={vi.fn()}
      />,
    );

    const subGroup = screen.getByRole("group", { name: "v7 exercise sub-category filter" });
    for (const label of V7_EXERCISE_CATEGORIES) {
      expect(within(subGroup).getByRole("button", { name: label })).toBeInTheDocument();
    }

    // Filter by v7 sub-category
    fireEvent.click(within(subGroup).getByRole("button", { name: "Mobility - Thoracic" }));
    expect(screen.getByText("Thoracic Open Book")).toBeInTheDocument();
    expect(screen.queryByText("Coach Side Plank Pulse")).not.toBeInTheDocument();

    // Media preview GIF and video button render safely
    expect(screen.getByAltText("Thoracic Open Book preview")).toHaveAttribute(
      "src",
      "https://cdn.example.com/open-book.gif",
    );
    expect(
      screen.getByRole("button", { name: "Watch reference video for Thoracic Open Book" }),
    ).toBeInTheDocument();

    // Reset sub-category filter & filter to MP
    fireEvent.click(within(subGroup).getByRole("button", { name: "All sub-categories" }));
    const effortGroup = screen.getByRole("group", { name: "Exercise effort filter" });
    fireEvent.click(within(effortGroup).getByRole("button", { name: "MP" }));
    expect(screen.getByText("Thoracic Open Book")).toBeInTheDocument();
    expect(screen.queryByText("Coach Side Plank Pulse")).not.toBeInTheDocument();

    // Reset effort & filter to custom exercises
    fireEvent.click(within(effortGroup).getByRole("button", { name: "All efforts" }));
    const sourceGroup = screen.getByRole("group", { name: "Exercise source filter" });
    fireEvent.click(within(sourceGroup).getByRole("button", { name: "With My Overrides" }));
    expect(screen.getByText("Coach Side Plank Pulse")).toBeInTheDocument();
    expect(screen.queryByText("Thoracic Open Book")).not.toBeInTheDocument();

    // Open editor modal to verify v7 read-only metrics
    rerender(
      <ExerciseLibraryView
        exercises={sampleV7Exercises}
        editorTarget={sampleV7Exercises[0]!}
        onOpenEditor={onOpenEditor}
        onCloseEditor={vi.fn()}
      />,
    );
    const metrics = screen.getByTestId("locked-formula-metrics");
    expect(metrics).toHaveTextContent("Mobility - Thoracic");
    expect(metrics).toHaveTextContent("v7");
    expect(metrics).toHaveTextContent("40s");
    expect(metrics).toHaveTextContent("60s");
    expect(metrics).toHaveTextContent("20s");
    expect(metrics).toHaveTextContent("8/side");
  });
});
