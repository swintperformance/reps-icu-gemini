import { useState, type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { AuthProvider } from "@/components/auth-context";
import { BlockLibraryView } from "@/components/block-library-view";
import { ExerciseEditorModal, ExerciseLibraryView } from "@/components/exercise-library-view";
import { PendingOneRmReviewsPanel } from "@/components/pending-reviews-panel";
import { ProgramBuilderWorkspace } from "@/components/program-builder-views";
import { RemoveAssignedProgramDialog } from "@/components/remove-program-dialog";
import { SessionBlocks } from "@/components/session-blocks";
import { AssignDialog, ProgramEditor, TrainingApp } from "@/components/training-app";
import { TrainingProvider } from "@/components/training-context";
import { WorkloadPanel, WorkoutStress } from "@/components/workload-panel";
import { WorkoutBuilderPanel } from "@/components/workout-builder-panel";
import { sessionSteps } from "@/lib/session-timer";
import {
  cloneWorkout,
  sampleAthletes,
  sampleExercises,
  samplePrograms,
  sampleSavedBlocks,
  sampleWorkouts,
  type Exercise,
  type Program,
  type SavedBlock,
  type Scheduled,
  type Workout,
} from "@/lib/training";

vi.mock("@tanstack/react-router", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@tanstack/react-router")>();
  return {
    ...actual,
    Link: ({ children, ...props }: { children: ReactNode } & Record<string, unknown>) => (
      <a {...props}>{children}</a>
    ),
    useRouter: () => ({ invalidate: vi.fn() }),
    useNavigate: () => vi.fn(),
  };
});

const mockHolder = vi.hoisted(() => ({ current: null as null | ReturnType<typeof import("./mock-supabase-workspace").createMockSupabase> }));

vi.mock("@/integrations/supabase/client", async () => {
  const { createMockSupabase } = await import("./mock-supabase-workspace");
  mockHolder.current = createMockSupabase("coach");
  return { supabase: mockHolder.current.supabase };
});

describe("Structured Drag-and-Drop Workout Builder & Program Builder Views", () => {
  it("removes Athlete Preview and standalone Rest buttons from WorkoutBuilderPanel while preserving diagnostics and type-ahead resolution", () => {
    const onSave = vi.fn();

    render(
      <WorkoutBuilderPanel
        value="new"
        athletes={sampleAthletes}
        exercises={sampleExercises}
        programs={samplePrograms}
        savedBlocks={sampleSavedBlocks}
        onClose={() => undefined}
        onSave={onSave}
      />,
    );

    // Structured builder with coach diagnostics and NO Athlete Preview or standalone Rest button
    expect(screen.queryByLabelText("Workout text prescription")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Athlete Preview/i })).not.toBeInTheDocument();
    expect(screen.queryByTestId("athlete-preview-frame")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Add rest block/i })).not.toBeInTheDocument();
    expect(screen.getByText("Structured Block Builder")).toBeInTheDocument();
    expect(screen.getByTestId("coach-diagnostics")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Back Squat")).toBeInTheDocument();

    // Switch preview athlete to Emma Wilson (no saved 1RMs) -> shows missing 1RM warning
    fireEvent.change(screen.getByLabelText("Preview athlete"), { target: { value: "5" } });
    expect(screen.getByText(/No saved 1RM for Emma Wilson/i)).toBeInTheDocument();

    // Stock exercise shows Category + Default Effort metadata and resolves DE_plyo
    const addExInput = screen.getByLabelText("Add exercise to block 1");
    fireEvent.focus(addExInput);
    fireEvent.change(addExInput, { target: { value: "Squat Jump" } });
    const squatJumpOption = screen.getByRole("option", { name: /Squat Jump/i });
    expect(squatJumpOption).toHaveTextContent(/Power\/Plyo/i);
    expect(squatJumpOption).toHaveTextContent(/Dynamic Effort \(DE\)/i);
    fireEvent.mouseDown(squatJumpOption);
    expect(screen.getByDisplayValue("Squat Jump")).toBeInTheDocument();
    expect(screen.getByText(/DE_plyo/i)).toBeInTheDocument();

    // Custom exercise pins "Create new exercise" at top of the type-ahead options
    fireEvent.focus(addExInput);
    fireEvent.change(addExInput, { target: { value: "Cossack Squat" } });
    const addListbox = screen.getByRole("listbox", { name: /Add exercise to block 1 options/i });
    const cossackOptions = within(addListbox).getAllByRole("option");
    expect(cossackOptions[0]).toHaveTextContent(/Create new exercise: “Cossack Squat”/i);
    fireEvent.mouseDown(cossackOptions[0]!);
    expect(screen.getByDisplayValue("Cossack Squat")).toBeInTheDocument();

    // End-of-workout inline + Block / + Exercise flow
    const endAdd = screen.getAllByRole("button", { name: "+ Block" })[1]!;
    fireEvent.click(endAdd);
    const picker = screen.getByTestId("workout-inline-block-picker");
    const blockInput = within(picker).getByRole("combobox");
    expect(blockInput).toHaveFocus();
    const options = within(picker).getAllByRole("option");
    expect(options[0]).toHaveTextContent(/Create new block/i);
    expect(within(picker).getByRole("button", { name: "Back" })).toBeInTheDocument();
    fireEvent.click(within(picker).getByRole("button", { name: "Back" }));
    expect(screen.queryByTestId("workout-inline-block-picker")).not.toBeInTheDocument();
  });

  it("supports Saved Block type-ahead insertion, saving custom blocks, and drag-and-drop reordering of blocks and exercises", () => {
    function Harness() {
      const [saved, setSaved] = useState<SavedBlock[]>(sampleSavedBlocks);
      return (
        <WorkoutBuilderPanel
          value={{ id: "w-dnd", name: "DND Session", category: "Power", blocks: [] }}
          athletes={sampleAthletes}
          exercises={sampleExercises}
          programs={samplePrograms}
          savedBlocks={saved}
          onSaveBlockTemplate={(tpl) => setSaved((prev) => [tpl, ...prev])}
          onClose={() => undefined}
          onSave={() => undefined}
        />
      );
    }

    render(<Harness />);

    const insertInput = screen.getByLabelText("Insert saved block");
    fireEvent.focus(insertInput);
    fireEvent.change(insertInput, { target: { value: "Core Preparation" } });
    fireEvent.mouseDown(screen.getByRole("option", { name: /Core Preparation Block/i }));

    expect(screen.getByDisplayValue("Core Preparation Block")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Wide Base Diagonal Chop R")).toBeInTheDocument();
    expect(screen.getByDisplayValue("Wide Base Diagonal Chop L")).toBeInTheDocument();

    fireEvent.dragStart(screen.getByTestId("drag-exercise-0-1"));
    const exCard0 = screen.getByTestId("exercise-card-0-0");
    fireEvent.dragOver(exCard0);
    fireEvent.drop(exCard0);

    expect(screen.getByLabelText("Block 1 exercise 1")).toHaveValue("Wide Base Diagonal Chop L");
    expect(screen.getByLabelText("Block 1 exercise 2")).toHaveValue("Wide Base Diagonal Chop R");

    fireEvent.focus(insertInput);
    fireEvent.change(insertInput, { target: { value: "Power Preparation" } });
    fireEvent.mouseDown(screen.getByRole("option", { name: /Power Preparation Block/i }));

    expect(screen.getByLabelText("Block 1 title")).toHaveValue("Core Preparation Block");
    expect(screen.getByLabelText("Block 2 title")).toHaveValue("Power Preparation Block");

    fireEvent.dragStart(screen.getByTestId("drag-block-1"));
    const block0 = screen.getByTestId("builder-block-0");
    fireEvent.dragOver(block0);
    fireEvent.drop(block0);

    expect(screen.getByLabelText("Block 1 title")).toHaveValue("Power Preparation Block");
    expect(screen.getByLabelText("Block 2 title")).toHaveValue("Core Preparation Block");

    fireEvent.click(within(block0).getByRole("button", { name: /Save block/i }));
    fireEvent.change(screen.getByLabelText("Saved block template name"), {
      target: { value: "Explosive Med Ball Circuit" },
    });
    fireEvent.click(screen.getByRole("button", { name: /Confirm Save/i }));

    fireEvent.focus(insertInput);
    fireEvent.change(insertInput, { target: { value: "Explosive Med Ball" } });
    expect(screen.getByRole("option", { name: /Explosive Med Ball Circuit/i })).toBeInTheDocument();
  });

  it("renders compact Week: 1..N selector, Copy workout to all weeks sync, and direct inline + Block / + Exercise without + Build or standalone Rest", () => {
    const baseProgram: Program = {
      id: "p-week-test",
      name: "Week Test",
      weeks: 4,
      blockLength: 4,
      category: "Strength",
      days: [{ day: 0, workout: cloneWorkout(sampleWorkouts[0]!) }],
    };

    function Harness() {
      const [program, setProgram] = useState(baseProgram);
      return (
        <ProgramBuilderWorkspace
          program={program}
          tab="week"
          workouts={sampleWorkouts}
          athletes={sampleAthletes}
          exercises={sampleExercises}
          savedBlocks={sampleSavedBlocks}
          onChangeProgram={setProgram}
          onEditWorkout={() => undefined}
        />
      );
    }

    render(<Harness />);

    // No + Build, no Build, no Athlete Preview
    expect(screen.queryByRole("button", { name: /\+?\s*Build/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Athlete Preview/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Copy Week/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Repeat this week/i })).not.toBeInTheDocument();

    // Compact "Week:" selector with buttons "1", "2", "3", "4"
    const weekGroup = screen.getByRole("group", { name: "Week selector" });
    expect(within(weekGroup).getByText("Week:")).toBeInTheDocument();
    expect(within(weekGroup).getByRole("button", { name: "1" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(within(weekGroup).getByRole("button", { name: "4" })).toBeInTheDocument();

    const grid = screen.getByTestId("week-day-grid");
    expect(grid.style.gridTemplateColumns).toContain("minmax(255px, 1.55fr)");
    expect(grid.style.gridTemplateColumns).toContain("minmax(150px, 0.78fr)");

    const cols = Array.from(grid.children) as HTMLElement[];
    expect(cols).toHaveLength(7);
    expect(cols[0]?.getAttribute("data-has-workout")).toBe("true");
    expect(cols[1]?.getAttribute("data-has-workout")).toBe("false");

    // Empty Day 2: clicking "+ Block" opens auto-focused inline input with Back button to right and "Create new block" pinned at top
    fireEvent.click(within(cols[1]!).getByRole("button", { name: "+ Block" }));
    const blockPicker = screen.getByTestId("week-empty-inline-block-1");
    const blockInput = within(blockPicker).getByRole("combobox");
    expect(blockInput).toHaveFocus();
    const blockOptions = within(blockPicker).getAllByRole("option");
    expect(blockOptions[0]).toHaveTextContent(/Create new block/i);
    expect(within(blockPicker).getByRole("button", { name: "Back" })).toBeInTheDocument();

    // Clicking Back exits without adding
    fireEvent.click(within(blockPicker).getByRole("button", { name: "Back" }));
    expect(cols[1]?.getAttribute("data-has-workout")).toBe("false");

    // Re-open "+ Block" on Day 2, filter saved block and insert
    fireEvent.click(within(cols[1]!).getByRole("button", { name: "+ Block" }));
    const blockPicker2 = screen.getByTestId("week-empty-inline-block-1");
    fireEvent.change(within(blockPicker2).getByRole("combobox"), {
      target: { value: "Core Preparation" },
    });
    // "Create new block" stays pinned at top even while filtering
    expect(within(blockPicker2).getAllByRole("option")[0]).toHaveTextContent(/Create new block/i);
    fireEvent.click(within(blockPicker2).getByRole("option", { name: /Core Preparation Block/i }));
    expect(
      Array.from(screen.getByTestId("week-day-grid").children)[1]?.getAttribute("data-has-workout"),
    ).toBe("true");

    // Empty Day 3: clicking "+ Exercise" opens auto-focused inline input with Back button and exercise matching
    const colsAfterBlock = Array.from(
      screen.getByTestId("week-day-grid").children,
    ) as HTMLElement[];
    fireEvent.click(within(colsAfterBlock[2]!).getByRole("button", { name: "+ Exercise" }));
    const exPicker = screen.getByTestId("week-empty-inline-exercise-2");
    const exInput = within(exPicker).getByRole("combobox");
    expect(exInput).toHaveFocus();
    expect(within(exPicker).getByRole("button", { name: "Back" })).toBeInTheDocument();
    fireEvent.change(exInput, { target: { value: "Bulgarian" } });
    fireEvent.click(within(exPicker).getByRole("option", { name: /Bulgarian Split Squat/i }));
    expect(
      Array.from(screen.getByTestId("week-day-grid").children)[2]?.getAttribute("data-has-workout"),
    ).toBe("true");

    // Toggle "Copy workout to all weeks" ON -> syncs Week 1 days across Weeks 2..4 and mirrors subsequent additions!
    const syncToggle = screen.getByRole("button", { name: /Copy workout to all weeks/i });
    fireEvent.click(syncToggle);
    expect(syncToggle).toHaveAttribute("aria-pressed", "true");

    // Add a custom block to Day 1 while sync is ON
    const day1Col = Array.from(screen.getByTestId("week-day-grid").children)[0] as HTMLElement;
    const day1AddBlocks = within(day1Col).getAllByRole("button", { name: "+ Block" });
    fireEvent.click(day1AddBlocks[day1AddBlocks.length - 1]!);
    const day1PickerContainer = within(day1Col).getByTestId("week-workout-inline-block-0");
    const day1CardPicker = within(day1PickerContainer).getByRole("listbox");
    fireEvent.change(within(day1PickerContainer).getByRole("combobox"), {
      target: { value: "Finisher Circuit" },
    });
    fireEvent.click(within(day1CardPicker).getAllByRole("option")[0]!);

    // Switch to Week 3 ("3") -> Day 1, Day 2, Day 3 and the new "Finisher Circuit" are mirrored!
    fireEvent.click(within(weekGroup).getByRole("button", { name: "3" }));
    expect(within(weekGroup).getByRole("button", { name: "3" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    const wk3Cols = Array.from(screen.getByTestId("week-day-grid").children) as HTMLElement[];
    expect(wk3Cols[0]?.getAttribute("data-has-workout")).toBe("true");
    expect(within(wk3Cols[0]!).getByDisplayValue(/Finisher Circuit/i)).toBeInTheDocument();
    expect(wk3Cols[1]?.getAttribute("data-has-workout")).toBe("true");
    expect(wk3Cols[2]?.getAttribute("data-has-workout")).toBe("true");
  });

  it("renders compact Day: 1..7 selector in Load Progression View, uniform week columns, and synchronized week building", () => {
    const initial: Program = {
      id: "p-prog-test",
      name: "Progression Test",
      weeks: 5,
      blockLength: 5,
      category: "Strength",
      days: [{ day: 0, workout: cloneWorkout(sampleWorkouts[0]!) }],
    };

    function Harness() {
      const [program, setProgram] = useState(initial);
      return (
        <ProgramBuilderWorkspace
          program={program}
          tab="progression"
          workouts={sampleWorkouts}
          athletes={sampleAthletes}
          exercises={sampleExercises}
          savedBlocks={sampleSavedBlocks}
          onChangeProgram={setProgram}
          onEditWorkout={() => undefined}
        />
      );
    }

    render(<Harness />);

    const progGrid = screen.getByTestId("progression-grid");
    expect(progGrid.getAttribute("data-block-length")).toBe("5");
    expect(progGrid.style.gridTemplateColumns).toContain("repeat(5, minmax(235px, 1fr))");

    // No Copy Forward / All -> / Deload Week badges / + Build / Rest buttons
    expect(screen.queryByRole("button", { name: /Copy Week 1 forward/i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Cascade Week/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/DELOAD WEEK/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /\+?\s*Build/i })).not.toBeInTheDocument();

    // Compact "Day:" selector with "1".."7"
    const dayGroup = screen.getByRole("group", { name: "Day selector" });
    expect(within(dayGroup).getByText("Day:")).toBeInTheDocument();
    for (let d = 1; d <= 7; d += 1) {
      expect(within(dayGroup).getByRole("button", { name: String(d) })).toBeInTheDocument();
    }
    expect(within(dayGroup).getByRole("button", { name: "1" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );

    const week1Col = screen.getByTestId("prog-cell-0");
    expect(within(week1Col).getByRole("heading", { name: "Week 1" })).toBeInTheDocument();

    // Toggle "Copy workout to all weeks" ON -> Week 2..5 on Day 1 populate immediately
    fireEvent.click(screen.getByRole("button", { name: /Copy workout to all weeks/i }));
    const week5Col = screen.getByTestId("prog-cell-28");
    expect(within(week5Col).queryByText("No workout assigned")).not.toBeInTheDocument();

    // Add an exercise inline inside Week 1 Block 1 -> mirrors to Week 5 Block 1 too!
    fireEvent.click(within(week1Col).getAllByRole("button", { name: "+ Exercise" })[0]!);
    const blockExPicker = screen.getByTestId("prog-block-inline-exercise-0-0");
    expect(within(blockExPicker).getByRole("combobox")).toHaveFocus();
    fireEvent.change(within(blockExPicker).getByRole("combobox"), {
      target: { value: "Face Pull" },
    });
    fireEvent.click(within(blockExPicker).getByRole("option", { name: /Face Pull/i }));

    expect(within(screen.getByTestId("prog-cell-28")).getByText("Face Pull")).toBeInTheDocument();

    // Apply +5% load progression to Week 1
    fireEvent.click(screen.getByRole("button", { name: "+5% load" }));
    expect(screen.getAllByDisplayValue("80%").length).toBeGreaterThan(0);

    // Switch to All Days Matrix and drag a block from Week 1 Day 1 into Week 3 Day 2 cell (dayOffset = 15)
    fireEvent.click(screen.getByRole("button", { name: "All Days" }));
    fireEvent.dragStart(screen.getByTestId("drag-prog-block-0-0"));
    const wk3Day2Cell = screen.getByTestId("prog-cell-15");
    fireEvent.dragOver(wk3Day2Cell);
    fireEvent.drop(wk3Day2Cell);
    expect(within(wk3Day2Cell).getByText("Week 3")).toBeInTheDocument();
  }, 15000);

  it("omits Week X/Y · Day Z subheader, shows right-aligned Mech 0.0 on empty Week/Progression headers, and supports mobile swipe navigation", () => {
    const program: Program = {
      id: "p-shell-test",
      name: "Shell Meso",
      weeks: 4,
      blockLength: 4,
      category: "Strength",
      days: [{ day: 0, workout: cloneWorkout(sampleWorkouts[0]!) }],
    };

    render(
      <ProgramBuilderWorkspace
        program={program}
        tab="week"
        workouts={sampleWorkouts}
        athletes={sampleAthletes}
        exercises={sampleExercises}
        savedBlocks={sampleSavedBlocks}
        onChangeProgram={() => undefined}
        onEditWorkout={() => undefined}
      />,
    );

    expect(screen.queryByTestId("builder-position-indicator")).not.toBeInTheDocument();
    expect(screen.queryByText(/Week \d+\/\d+ · Day \d+/)).not.toBeInTheDocument();

    // Empty Week View columns display Mech 0.0 instead of Open
    const weekGrid = screen.getByTestId("week-day-grid");
    const day2Col = weekGrid.querySelector('[data-day-slot="1"]') as HTMLElement;
    expect(within(day2Col).getByText("Mech 0.0")).toBeInTheDocument();
    expect(within(day2Col).queryByText("Open")).not.toBeInTheDocument();

    const weekGroup = screen.getByRole("group", { name: "Week selector" });
    fireEvent.click(within(weekGroup).getByRole("button", { name: "3" }));

    const weekGridScroll = weekGrid.parentElement!;
    expect(screen.getByTestId("week-mobile-nav")).toHaveTextContent("Day 1");
    expect(screen.getByTestId("week-mobile-nav")).not.toHaveTextContent("Week 3");

    fireEvent.touchStart(weekGridScroll, { changedTouches: [{ clientX: 280, clientY: 120 }] });
    fireEvent.touchEnd(weekGridScroll, { changedTouches: [{ clientX: 140, clientY: 125 }] });
    expect(screen.getByTestId("week-mobile-nav")).toHaveTextContent("Day 2");

    fireEvent.touchStart(weekGridScroll, { changedTouches: [{ clientX: 100, clientY: 120 }] });
    fireEvent.touchEnd(weekGridScroll, { changedTouches: [{ clientX: 240, clientY: 118 }] });
    expect(screen.getByTestId("week-mobile-nav")).toHaveTextContent("Day 1");

    fireEvent.click(screen.getByRole("tab", { name: "LOAD PROGRESSION VIEW" }));
    expect(screen.getByRole("group", { name: "Day selector" })).toBeInTheDocument();
    expect(screen.getByTestId("prog-mobile-nav")).toHaveTextContent("Week 1");
    expect(screen.queryByText("No workout assigned")).not.toBeInTheDocument();
    expect(within(screen.getByTestId("prog-cell-7")).getByText("Mech 0.0")).toBeInTheDocument();
    expect(within(screen.getByTestId("prog-cell-7")).queryByText("Open")).not.toBeInTheDocument();

    const progScroll = screen.getByTestId("progression-grid").parentElement!;
    fireEvent.touchStart(progScroll, { changedTouches: [{ clientX: 280, clientY: 120 }] });
    fireEvent.touchEnd(progScroll, { changedTouches: [{ clientX: 140, clientY: 125 }] });
    expect(screen.getByTestId("prog-mobile-nav")).toHaveTextContent("Week 2");

    fireEvent.click(
      within(screen.getByRole("group", { name: "Day selector" })).getByRole("button", {
        name: "4",
      }),
    );
    expect(within(screen.getByTestId("prog-cell-3")).getByText("Mech 0.0")).toBeInTheDocument();
  });

  it("streamlines ProgramSetupModal with Mesocycle length and transitions via Start directly into the full-width builder screen", () => {
    const queryClient = new QueryClient();
    render(
      <QueryClientProvider client={queryClient}>
        <AuthProvider>
          <TrainingProvider>
            <ProgramEditor
              value="new"
              initialStage="setup"
              onClose={() => undefined}
              onSave={() => undefined}
            />
          </TrainingProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    expect(screen.getByRole("heading", { name: "Build a program" })).toBeInTheDocument();
    expect(screen.getByLabelText("Program name")).toBeInTheDocument();
    expect(screen.getByLabelText("Mesocycle length")).toBeInTheDocument();
    expect(screen.queryByText("Block length")).not.toBeInTheDocument();
    expect(screen.queryByText("Total weeks")).not.toBeInTheDocument();
    expect(screen.queryByText("Focus")).not.toBeInTheDocument();
    expect(screen.queryByTestId("coach-shell-topbar")).not.toBeInTheDocument();

    fireEvent.change(screen.getByLabelText("Program name"), {
      target: { value: "Autumn Hypertrophy Block" },
    });
    fireEvent.change(screen.getByLabelText("Mesocycle length"), { target: { value: "5" } });
    fireEvent.click(screen.getByRole("button", { name: /Start/i }));

    const builderScreen = screen.getByTestId("program-builder-screen");
    expect(builderScreen).toBeInTheDocument();
    expect(within(builderScreen).getByLabelText("Program name")).toHaveValue(
      "Autumn Hypertrophy Block",
    );
    expect(screen.queryByTestId("builder-position-indicator")).not.toBeInTheDocument();
    expect(
      within(screen.getByRole("group", { name: "Week selector" })).getByRole("button", {
        name: "5",
      }),
    ).toBeInTheDocument();
  });

  it("supports inline editable block title, Rounds stepper syncing all exercise sets, and inline Interval editing in Load Progression View", () => {
    const program: Program = {
      id: "p-block-hdr-edit",
      name: "Block Header Meso",
      weeks: 4,
      blockLength: 4,
      category: "Strength",
      days: [{ day: 0, workout: cloneWorkout(sampleWorkouts[0]!) }],
    };

    function Harness() {
      const [prog, setProg] = useState(program);
      return (
        <ProgramBuilderWorkspace
          program={prog}
          tab="progression"
          workouts={sampleWorkouts}
          athletes={sampleAthletes}
          exercises={sampleExercises}
          savedBlocks={sampleSavedBlocks}
          onChangeProgram={setProg}
          onEditWorkout={() => undefined}
        />
      );
    }

    render(<Harness />);

    const block0 = screen.getByTestId("prog-block-0-0");
    const titleInput = screen.getByTestId("prog-block-title-0-0") as HTMLInputElement;
    expect(titleInput.value).toBe("TIER 1 STRENGTH BLOCK");
    expect(within(block0).queryByRole("button", { name: /Edit /i })).not.toBeInTheDocument();

    fireEvent.change(titleInput, { target: { value: "PRIMARY SQUAT COMPLEX" } });
    expect(titleInput.value).toBe("PRIMARY SQUAT COMPLEX");

    const roundsInput = screen.getByTestId("prog-block-rounds-0-0") as HTMLInputElement;
    expect(roundsInput.value).toBe("4");
    expect(within(block0).getAllByText("Set 4")).toHaveLength(3);
    expect(within(block0).queryByText("Set 5")).not.toBeInTheDocument();

    // Increasing rounds from 4 -> 5 duplicates trailing sets across every exercise in the block
    fireEvent.click(screen.getByTestId("prog-block-rounds-up-0-0"));
    expect(roundsInput.value).toBe("5");
    expect(within(block0).getAllByText("Set 5")).toHaveLength(3);

    // Decreasing rounds from 5 -> 4 removes trailing sets across every exercise in the block
    fireEvent.click(screen.getByTestId("prog-block-rounds-down-0-0"));
    expect(roundsInput.value).toBe("4");
    expect(within(block0).queryByText("Set 5")).not.toBeInTheDocument();

    // Interval inline input formats & updates block roundInterval cleanly
    const intervalInput = screen.getByTestId("prog-block-interval-0-0") as HTMLInputElement;
    expect(intervalInput.value).toBe("01:45");
    fireEvent.change(intervalInput, { target: { value: "00:40" } });
    fireEvent.blur(intervalInput);
    expect(intervalInput.value).toBe("00:40");
  });

  it("keeps pure timer and Calibrated v1 workload integration for rest periods without standalone Rest buttons in the UI", async () => {
    const { estimateWorkoutSeconds, sessionSteps } = await import("@/lib/session-timer");
    const { calculateWorkload } = await import("@/lib/strength-workload-adapter");
    const { newRestBlock, newRestSubExercise } = await import("@/lib/training");

    const baseWorkout = cloneWorkout(sampleWorkouts[0]!);
    const baseSeconds = estimateWorkoutSeconds(baseWorkout);
    const baseWorkload = calculateWorkload(
      baseWorkout,
      sampleAthletes[0]!,
      "planned",
      sampleExercises,
    );

    const withInBlockRest = cloneWorkout(baseWorkout);
    withInBlockRest.blocks[0]!.subExercises = [
      ...(withInBlockRest.blocks[0]!.subExercises ?? []),
      newRestSubExercise(30),
    ];
    const withRestBlock = cloneWorkout(withInBlockRest);
    withRestBlock.blocks.splice(1, 0, newRestBlock(60));

    expect(estimateWorkoutSeconds(withInBlockRest)).toBe(baseSeconds + 30);
    expect(estimateWorkoutSeconds(withRestBlock)).toBe(baseSeconds + 90);
    expect(
      sessionSteps(withRestBlock).filter((s) => s.intervalKind === "rest").length,
    ).toBeGreaterThanOrEqual(2);

    const restWorkload = calculateWorkload(
      withRestBlock,
      sampleAthletes[0]!,
      "planned",
      sampleExercises,
    );
    expect(restWorkload.S_mech).toBeCloseTo(baseWorkload.S_mech, 5);
    expect(restWorkload.unknownLoads).toBe(baseWorkload.unknownLoads);
    expect(restWorkload.restDensityFactor).toBeLessThan(baseWorkload.restDensityFactor);
    expect(restWorkload.S_met).toBeLessThan(baseWorkload.S_met);
  });

  it("supports intra-workout block sliding, exercise intra/cross-block drag, and standalone extraction with distinct drop indicators in Load Progression and Week Views", () => {
    const program: Program = {
      id: "p-intra-dnd",
      name: "Intra DnD Meso",
      weeks: 4,
      blockLength: 4,
      category: "Strength",
      days: [{ day: 0, workout: cloneWorkout(sampleWorkouts[0]!) }],
    };

    function Harness() {
      const [prog, setProg] = useState(program);
      return (
        <ProgramBuilderWorkspace
          program={prog}
          tab="progression"
          workouts={sampleWorkouts}
          athletes={sampleAthletes}
          exercises={sampleExercises}
          savedBlocks={sampleSavedBlocks}
          onChangeProgram={setProg}
          onEditWorkout={() => undefined}
        />
      );
    }

    render(<Harness />);

    // Day selector, Copy workout to all weeks, and quick-adjustment chips all live inside the consolidated progression-toolbar
    const toolbar = screen.getByTestId("progression-toolbar");
    expect(within(toolbar).getByRole("group", { name: "Day selector" })).toBeInTheDocument();
    expect(
      within(toolbar).getByRole("button", { name: /Copy workout to all weeks/i }),
    ).toBeInTheDocument();
    expect(within(toolbar).getByRole("button", { name: "+2.5% load" })).toBeInTheDocument();
    expect(within(toolbar).getByRole("button", { name: "All Days" })).toBeInTheDocument();
    expect(screen.queryByText(/Progress week:/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Target week to progress")).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Deload Wk/i })).not.toBeInTheDocument();

    const wk1Col = screen.getByTestId("prog-cell-0");
    // Initially Block 0 = TIER 1 STRENGTH BLOCK (Back Squat, Single-Leg RDL, Hip Flexor Stretch), Block 1 = TIER 2 STRENGTH BLOCK (Bench Press, ...)
    const initialBlocks = within(wk1Col).getAllByTestId(/^prog-block-0-/);
    expect(
      within(initialBlocks[0]!).getByDisplayValue("TIER 1 STRENGTH BLOCK"),
    ).toBeInTheDocument();
    expect(
      within(initialBlocks[1]!).getByDisplayValue("TIER 2 STRENGTH BLOCK"),
    ).toBeInTheDocument();

    // 1) Drag Block 1 into adjacent slot 0 (above Block 0) -> swaps vertical order cleanly!
    fireEvent.dragStart(screen.getByTestId("drag-prog-block-0-1"));
    const adjSlot0 = screen.getByTestId("prog-adj-0-0");
    fireEvent.dragOver(adjSlot0);
    expect(adjSlot0).toHaveAttribute("data-drop-kind", "adjacent");
    expect(adjSlot0).toHaveTextContent("Drop block here");
    fireEvent.drop(adjSlot0);

    const afterBlockSlide = within(wk1Col).getAllByTestId(/^prog-block-0-/);
    expect(
      within(afterBlockSlide[0]!).getByDisplayValue("TIER 2 STRENGTH BLOCK"),
    ).toBeInTheDocument();
    expect(
      within(afterBlockSlide[1]!).getByDisplayValue("TIER 1 STRENGTH BLOCK"),
    ).toBeInTheDocument();

    // 2) Drag an exercise (SA DB Row, block 0 item 1) onto an exercise row in Block 1 (inside-block drop!)
    fireEvent.dragStart(screen.getByTestId("drag-prog-exercise-0-0-1"));
    const targetExRow = screen.getByTestId("prog-ex-row-0-1-0");
    fireEvent.dragOver(targetExRow);
    expect(targetExRow).toHaveAttribute("data-drop-kind", "in-block");
    fireEvent.drop(targetExRow);

    expect(within(screen.getByTestId("prog-block-0-1")).getByText("SA DB Row")).toBeInTheDocument();
    expect(
      within(screen.getByTestId("prog-block-0-0")).queryByText("SA DB Row"),
    ).not.toBeInTheDocument();

    // 3) Drag Single-Leg RDL out of Block 1 onto adjacent slot 0 -> becomes its own standalone block above Block 0!
    // Block 1 items are now [SA DB Row (0), Back Squat (1), Single-Leg RDL (2), Hip Flexor Stretch (3)]
    fireEvent.dragStart(screen.getByTestId("drag-prog-exercise-0-1-2"));
    const adjTop = screen.getByTestId("prog-adj-0-0");
    fireEvent.dragOver(adjTop);
    expect(adjTop).toHaveAttribute("data-drop-kind", "adjacent");
    expect(adjTop).toHaveTextContent("Drop adjacent as standalone exercise");
    fireEvent.drop(adjTop);

    const afterStandalone = within(wk1Col).getAllByTestId(/^prog-block-0-/);
    expect(afterStandalone).toHaveLength(3);
    expect(within(afterStandalone[0]!).getByDisplayValue("Single-Leg RDL")).toBeInTheDocument();
    expect(within(afterStandalone[2]!).queryByText("Single-Leg RDL")).not.toBeInTheDocument();

    // 4) Switch to Week View and verify vertical block reordering within the same day card
    fireEvent.click(screen.getByRole("tab", { name: "WEEK VIEW" }));
    const weekCard = screen.getByTestId("week-workout-card-0");
    const weekBlocksBefore = within(weekCard).getAllByTestId(/^week-block-0-/);
    expect(within(weekBlocksBefore[0]!).getByDisplayValue(/Single-Leg RDL/i)).toBeInTheDocument();
    expect(
      within(weekBlocksBefore[1]!).getByDisplayValue(/TIER 2 STRENGTH BLOCK/i),
    ).toBeInTheDocument();

    fireEvent.dragStart(screen.getByTestId("drag-program-block-0-1"));
    const weekAdj0 = screen.getByTestId("week-adj-0-0");
    fireEvent.dragOver(weekAdj0);
    fireEvent.drop(weekAdj0);

    const weekBlocksAfter = within(weekCard).getAllByTestId(/^week-block-0-/);
    expect(
      within(weekBlocksAfter[0]!).getByDisplayValue(/TIER 2 STRENGTH BLOCK/i),
    ).toBeInTheDocument();
    expect(within(weekBlocksAfter[1]!).getByDisplayValue(/Single-Leg RDL/i)).toBeInTheDocument();
  });

  it("supports cross-block exercise drag and adjacent standalone extraction in WorkoutBuilderPanel", () => {
    render(
      <WorkoutBuilderPanel
        value={cloneWorkout(sampleWorkouts[0]!)}
        athletes={sampleAthletes}
        exercises={sampleExercises}
        programs={samplePrograms}
        savedBlocks={sampleSavedBlocks}
        onClose={() => undefined}
        onSave={() => undefined}
      />,
    );

    // Drag Single-Leg RDL (block 0, item 1) into Block 1 (over Bench Press card 1-0) -> inside-block indicator & move
    fireEvent.dragStart(screen.getByTestId("drag-exercise-0-1"));
    const targetCard = screen.getByTestId("exercise-card-1-0");
    fireEvent.dragOver(targetCard);
    expect(targetCard).toHaveAttribute("data-drop-kind", "in-block");
    fireEvent.drop(targetCard);

    expect(
      within(screen.getByTestId("builder-block-1")).getByDisplayValue("Single-Leg RDL"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId("builder-block-0")).queryByDisplayValue("Single-Leg RDL"),
    ).not.toBeInTheDocument();

    // Drag Single-Leg RDL from Block 1 (item 0) into adjacent slot 2 (below Block 1) -> standalone block!
    fireEvent.dragStart(screen.getByTestId("drag-exercise-1-0"));
    const adjBottom = screen.getByTestId("builder-adjacent-drop-2");
    fireEvent.dragOver(adjBottom);
    expect(adjBottom).toHaveAttribute("data-drop-kind", "adjacent");
    expect(adjBottom).toHaveTextContent("Drop adjacent as standalone exercise");
    fireEvent.drop(adjBottom);

    expect(screen.getByTestId("builder-block-2")).toBeInTheDocument();
    expect(screen.getByLabelText("Block 3 title")).toHaveValue("Single-Leg RDL");
    expect(screen.getByLabelText("Block 3 exercise 1")).toHaveValue("Single-Leg RDL");
  });

  it("uses compact Rnds/Int labels, exercise delete buttons, Week View inline card parity, and aligned 3-bar stress graphs without Coach Stress Diagnostics", () => {
    const program: Program = {
      id: "p-parity-bars",
      name: "Parity Meso",
      weeks: 4,
      blockLength: 4,
      category: "Strength",
      days: [{ day: 0, workout: cloneWorkout(sampleWorkouts[0]!) }],
    };

    function Harness() {
      const [prog, setProg] = useState(program);
      return (
        <ProgramBuilderWorkspace
          program={prog}
          tab="week"
          workouts={sampleWorkouts}
          athletes={sampleAthletes}
          exercises={sampleExercises}
          savedBlocks={sampleSavedBlocks}
          onChangeProgram={setProg}
          onEditWorkout={() => undefined}
        />
      );
    }

    render(<Harness />);

    // Bottom Coach Stress & Load Diagnostics panel is removed; no Edit buttons in Week View
    expect(screen.queryByText("Coach Stress & Load Diagnostics")).not.toBeInTheDocument();
    expect(screen.queryByText(/Selected Session Diagnostics/i)).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /^Edit$/i })).not.toBeInTheDocument();

    // Compact "Rnds" and "Int" labels (never "Rounds" or "Interval") in Week View
    expect(screen.getAllByText("Rnds").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Int").length).toBeGreaterThan(0);
    expect(screen.queryByText("Rounds")).not.toBeInTheDocument();
    expect(screen.queryByText("Interval")).not.toBeInTheDocument();

    // Aligned 7-day stress bar graph row with Mech / Neuro / Met bars
    const weekStressRow = screen.getByTestId("week-stress-bars");
    expect(weekStressRow.style.gridTemplateColumns).toBe(
      screen.getByTestId("week-day-grid").style.gridTemplateColumns,
    );
    const day1Bar = screen.getByTestId("week-stress-bar-0");
    expect(within(day1Bar).getByText("Mech")).toBeInTheDocument();
    expect(within(day1Bar).getByText("Neuro")).toBeInTheDocument();
    expect(within(day1Bar).getByText("Met")).toBeInTheDocument();
    expect(
      Number(
        within(day1Bar).getByText("Neuro").previousElementSibling?.previousElementSibling
          ?.textContent ?? 0,
      ),
    ).toBeGreaterThan(0);
    expect(screen.getByTestId("week-stress-bar-6")).toBeInTheDocument();

    // Direct inline editing of Block title, Rounds, Weight, and Reps inside Week View updates stress bar live
    const weekBlockTitle = screen.getByTestId("week-block-title-0-0") as HTMLInputElement;
    fireEvent.change(weekBlockTitle, { target: { value: "LOWER PRIMARY" } });
    expect(weekBlockTitle.value).toBe("LOWER PRIMARY");

    const initialMechLabel = day1Bar.getAttribute("aria-label") ?? "";
    const weightInput = screen.getByTestId("week-set-weight-0-0-0-0") as HTMLInputElement;
    fireEvent.change(weightInput, { target: { value: "90%" } });
    fireEvent.blur(weightInput);
    expect(weightInput.value).toBe("90%");
    expect(screen.getByTestId("week-stress-bar-0").getAttribute("aria-label")).not.toBe(
      initialMechLabel,
    );

    // Exercise delete trash button deletes an exercise from Week View block cleanly
    expect(screen.getByText("Single-Leg RDL")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("week-ex-remove-0-0-1"));
    expect(screen.queryByText("Single-Leg RDL")).not.toBeInTheDocument();

    // Switch to Load Progression View -> Rnds/Int, no Coach Stress Diagnostics, aligned week stress bars
    fireEvent.click(screen.getByRole("tab", { name: "LOAD PROGRESSION VIEW" }));
    expect(screen.queryByText("Coach Stress & Load Diagnostics")).not.toBeInTheDocument();
    expect(screen.getAllByText("Rnds").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Int").length).toBeGreaterThan(0);
    expect(screen.queryByText("Rounds")).not.toBeInTheDocument();
    expect(screen.queryByText("Interval")).not.toBeInTheDocument();

    const progStressRow = screen.getByTestId("progression-stress-bars");
    expect(progStressRow.style.gridTemplateColumns).toBe(
      screen.getByTestId("progression-grid").style.gridTemplateColumns,
    );
    expect(screen.getByTestId("prog-stress-bar-0")).toBeInTheDocument();
    expect(screen.getByTestId("prog-stress-bar-3")).toBeInTheDocument();
    expect(within(screen.getByTestId("prog-stress-bar-0")).getByText("Mech")).toBeInTheDocument();
    expect(within(screen.getByTestId("prog-stress-bar-0")).getByText("Neuro")).toBeInTheDocument();
    expect(within(screen.getByTestId("prog-stress-bar-0")).getByText("Met")).toBeInTheDocument();

    // Deleting an exercise in Load Progression View works cleanly
    fireEvent.click(screen.getByTestId("prog-ex-remove-0-0-1"));
    expect(screen.queryByText("Hip Flexor Stretch")).not.toBeInTheDocument();
  });

  it("shows workout and block durations, updates durations on Rnds/Int changes, swaps exercises in place, and removes duplicate + Block buttons", () => {
    const workout = cloneWorkout(sampleWorkouts[0]!);
    const program: Program = {
      id: "p-duration-swap",
      name: "Duration & Swap Meso",
      weeks: 4,
      blockLength: 4,
      category: "Strength",
      days: [{ day: 0, workout }],
    };

    function Harness() {
      const [prog, setProg] = useState(program);
      return (
        <ProgramBuilderWorkspace
          program={prog}
          tab="week"
          workouts={sampleWorkouts}
          athletes={sampleAthletes}
          exercises={sampleExercises}
          savedBlocks={sampleSavedBlocks}
          onChangeProgram={setProg}
          onEditWorkout={() => undefined}
        />
      );
    }

    render(<Harness />);

    // Day 1 workout duration & Block durations match expected initial math (sampleWorkouts[0])
    const day1DurationEl = screen.getByTestId("week-day-duration-0");
    const block0DurationEl = screen.getByTestId("week-block-duration-0-0");
    const initialDayText = day1DurationEl.textContent ?? "";
    const initialBlockText = block0DurationEl.textContent ?? "";
    expect(initialDayText).not.toBe("00:00");
    expect(initialBlockText).not.toBe("00:00");

    // Remove duplicate "+ Block" inside block footers; only workout footer has "+ Block"
    const day1Col = Array.from(screen.getByTestId("week-day-grid").children)[0] as HTMLElement;
    const blockCards = day1Col.querySelectorAll(".coach-prog-block-card");
    expect(blockCards.length).toBeGreaterThan(0);
    blockCards.forEach((card) => {
      expect(
        within(card as HTMLElement).queryByRole("button", { name: "+ Block" }),
      ).not.toBeInTheDocument();
      expect(
        within(card as HTMLElement).getByRole("button", { name: "+ Exercise" }),
      ).toBeInTheDocument();
    });
    expect(within(day1Col).getAllByRole("button", { name: "+ Block" })).toHaveLength(1);

    // Changing Rnds and Int updates both block duration and Day 1 workout duration immediately
    fireEvent.click(screen.getByTestId("week-block-rounds-up-0-0"));
    expect(screen.getByTestId("week-block-duration-0-0").textContent).not.toBe(initialBlockText);
    expect(screen.getByTestId("week-day-duration-0").textContent).not.toBe(initialDayText);

    const block0Interval = screen.getByTestId("week-block-interval-0-0") as HTMLInputElement;
    fireEvent.change(block0Interval, { target: { value: "02:00" } });
    fireEvent.blur(block0Interval);
    expect(screen.getByTestId("week-block-duration-0-0").textContent).toBe("10:30");

    // Swap first exercise (Back Squat -> Front Squat) preserves slot index 0 and existing %1RM weights
    fireEvent.click(screen.getByTestId("week-ex-swap-0-0-0"));
    const swapPicker = screen.getByTestId("week-ex-swap-picker-0-0-0");
    const swapInput = within(swapPicker).getByRole("combobox");
    expect(swapInput).toHaveFocus();
    fireEvent.change(swapInput, { target: { value: "Front Squat" } });
    fireEvent.click(within(swapPicker).getByRole("option", { name: /Front Squat/i }));

    const firstRow = screen.getByTestId("week-ex-row-0-0-0");
    expect(within(firstRow).getByText("Front Squat")).toBeInTheDocument();
    expect(screen.queryByText("Back Squat")).not.toBeInTheDocument();
    expect((screen.getByTestId("week-set-weight-0-0-0-0") as HTMLInputElement).value).toBe("75%");
    const updatedDayText = screen.getByTestId("week-day-duration-0").textContent ?? "";

    // Switch to Load Progression View -> duration & Swap parity intact
    fireEvent.click(screen.getByRole("tab", { name: "LOAD PROGRESSION VIEW" }));
    expect(screen.getByTestId("prog-cell-duration-0").textContent).toBe(updatedDayText);
    expect(screen.getByTestId("prog-block-duration-0-0").textContent).toBe("10:30");
    expect(screen.getByTestId("prog-ex-swap-0-0-0")).toBeInTheDocument();

    // Opening Swap then clicking Back cancels cleanly
    fireEvent.click(screen.getByTestId("prog-ex-swap-0-0-0"));
    const progSwapPicker = screen.getByTestId("prog-ex-swap-picker-0-0-0");
    fireEvent.click(within(progSwapPicker).getByRole("button", { name: "Back" }));
    expect(screen.queryByTestId("prog-ex-swap-picker-0-0-0")).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId("prog-ex-row-0-0-0")).getByText("Front Squat"),
    ).toBeInTheDocument();
  });

  it("saves blocks to library, removes video thumbs, applies 6 effort presets +Attr toggles, and enforces block-over-exercise timer precedence", () => {
    const workout = cloneWorkout(sampleWorkouts[0]!);
    const savedList: SavedBlock[] = [...sampleSavedBlocks];
    const program: Program = {
      id: "p-presets-timer",
      name: "Presets & Timer Meso",
      weeks: 4,
      blockLength: 4,
      category: "Strength",
      days: [{ day: 0, workout }],
    };

    function Harness() {
      const [prog, setProg] = useState(program);
      const [savedBlocksState, setSavedBlocksState] = useState<SavedBlock[]>(savedList);
      return (
        <ProgramBuilderWorkspace
          program={prog}
          tab="week"
          workouts={sampleWorkouts}
          athletes={sampleAthletes}
          exercises={sampleExercises}
          savedBlocks={savedBlocksState}
          onSaveBlockTemplate={(sb) =>
            setSavedBlocksState((prev) => [sb, ...prev.filter((x) => x.name !== sb.name)])
          }
          onChangeProgram={setProg}
          onEditWorkout={() => undefined}
        />
      );
    }

    render(<Harness />);

    // 1. Thumbnail preview is removed in builder cards
    expect(screen.queryByText(/Exercise Video \/ Image/i)).not.toBeInTheDocument();

    // 2. Effort Level dropdown has exact 6 options
    const effortSelect = screen.getByTestId("week-ex-effort-0-0-0") as HTMLSelectElement;
    const optionLabels = Array.from(effortSelect.options).map((o) => o.text);
    expect(optionLabels).toEqual([
      "Max Effort",
      "Dynamic Effort - Heavy",
      "Dynamic Effort - Light",
      "Dynamic Effort - Plyometric",
      "Repetition Effort",
      "Movement Prep (MP)",
    ]);

    // 3. Switch to Dynamic Effort - Heavy -> shows %1RM, Reps, Int
    fireEvent.change(effortSelect, { target: { value: "de_heavy" } });
    const row0 = screen.getByTestId("week-ex-row-0-0-0");
    const setsHead = row0.querySelector(".coach-prog-sets-head") as HTMLElement;
    expect(within(setsHead).getByText("%1RM")).toBeInTheDocument();
    expect(within(setsHead).getByText("Reps")).toBeInTheDocument();
    expect(within(setsHead).getByText("Int")).toBeInTheDocument();

    // Toggle +Attr -> enable RIR and confirm editable RIR column appears
    fireEvent.click(screen.getByTestId("week-ex-attr-btn-0-0-0"));
    fireEvent.click(screen.getByTestId("week-ex-attr-opt-0-0-0-rir"));
    expect(within(setsHead).getByText("RIR")).toBeInTheDocument();
    const rirInput = screen.getByTestId("week-set-rir-0-0-0-0") as HTMLInputElement;
    fireEvent.change(rirInput, { target: { value: "1" } });
    fireEvent.blur(rirInput);
    expect(rirInput.value).toBe("1");

    // 4. Switch to Movement Prep (MP) -> defaults strictly to interval-only (Int)
    fireEvent.change(effortSelect, { target: { value: "movement" } });
    expect(within(setsHead).getByText("Int")).toBeInTheDocument();
    expect(within(setsHead).queryByText("Time")).toBeNull();
    expect(within(setsHead).queryByText("Rest")).toBeNull();
    expect(within(setsHead).queryByText("Weight")).toBeNull();
    expect(within(setsHead).queryByText("%1RM")).toBeNull();
    expect(within(setsHead).queryByText("Reps")).toBeNull();

    // Coach can still toggle advanced fields (e.g., Weight) back on via +Attr, and remove them again
    fireEvent.click(screen.getByTestId("week-ex-attr-opt-0-0-0-weight"));
    expect(within(setsHead).getByText("Weight")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("week-ex-attr-opt-0-0-0-weight"));
    expect(within(setsHead).queryByText("Weight")).toBeNull();

    // Switch back to Max Effort -> restores %1RM & Reps
    fireEvent.change(effortSelect, { target: { value: "max_effort" } });
    expect(screen.getByTestId("week-set-weight-0-0-0-0")).toBeInTheDocument();

    // 5. Timer Precedence: set block interval 04:00 (240s) + exercise Int 01:30 (90s) via +Attr
    const blockIntervalInput = screen.getByTestId("week-block-interval-0-0") as HTMLInputElement;
    fireEvent.change(blockIntervalInput, { target: { value: "04:00" } });
    fireEvent.blur(blockIntervalInput);
    fireEvent.click(screen.getByTestId("week-ex-attr-opt-0-0-0-interval"));
    const setIntInput = screen.getByTestId("week-set-interval-0-0-0-0") as HTMLInputElement;
    fireEvent.change(setIntInput, { target: { value: "01:30" } });
    fireEvent.blur(setIntInput);

    // 4 rounds * 4:00 + 30s restAfterSeconds = 16:30 (block interval owns clock; exercise Int 01:30 not double-counted)
    expect(screen.getByTestId("week-block-duration-0-0").textContent).toBe("16:30");
    expect(within(setsHead).getByText("Int")).toHaveClass("coach-attr-overridden");

    // Clear block interval -> falls back to exercise interval (90 + 3*60) + stretch workSeconds (4*30) + 30s restAfter = 420s (07:00)
    fireEvent.change(blockIntervalInput, { target: { value: "" } });
    fireEvent.blur(blockIntervalInput);
    expect(screen.getByTestId("week-block-duration-0-0").textContent).toBe("07:00");
    expect(within(setsHead).getByText("Int")).not.toHaveClass("coach-attr-overridden");

    // 6. Save block to library -> appears immediately in Day 2 "+ Block" picker and inserts cleanly
    const titleInput = screen.getByTestId("week-block-title-0-0") as HTMLInputElement;
    fireEvent.change(titleInput, { target: { value: "CUSTOM ME BLOCK" } });
    fireEvent.click(screen.getByTestId("week-block-save-0-0"));

    const day2Col = Array.from(screen.getByTestId("week-day-grid").children)[1] as HTMLElement;
    fireEvent.click(within(day2Col).getByRole("button", { name: "+ Block" }));
    const day2Picker = screen.getByTestId("week-empty-inline-block-1");
    const savedOption = within(day2Picker).getByRole("option", { name: /CUSTOM ME BLOCK/i });
    expect(savedOption).toBeInTheDocument();
    fireEvent.click(savedOption);
    expect(within(day2Col).getByDisplayValue("CUSTOM ME BLOCK")).toBeInTheDocument();

    // Verify Load Progression View parity too (no thumbnails, Effort dropdown present)
    fireEvent.click(screen.getByRole("tab", { name: "LOAD PROGRESSION VIEW" }));
    expect(screen.queryByText(/Exercise Video \/ Image/i)).not.toBeInTheDocument();
    expect(screen.getByTestId("prog-ex-effort-0-0-0")).toBeInTheDocument();
  });

  it("supports Test Set toggles, Final RIR auto/manual override, inline custom exercise creation + edit modal, and Saved Blocks CRUD", () => {
    const workout = cloneWorkout(sampleWorkouts[0]!);
    const program: Program = {
      id: "p-final-test",
      name: "Final Features Meso",
      weeks: 4,
      blockLength: 4,
      category: "Strength",
      days: [{ day: 0, workout }],
    };

    function Harness() {
      const [prog, setProg] = useState(program);
      const [exercisesState, setExercisesState] = useState<Exercise[]>(sampleExercises);
      return (
        <ProgramBuilderWorkspace
          program={prog}
          tab="week"
          workouts={sampleWorkouts}
          athletes={sampleAthletes}
          exercises={exercisesState}
          savedBlocks={sampleSavedBlocks}
          onCreateExercise={(input) => {
            const clean = typeof input === "string" ? input : input.name;
            const created: Exercise = {
              id: `custom-${clean.toLowerCase().replace(/\s+/g, "-")}`,
              name: clean,
              category: "Power/Plyo",
              isStock: false,
              defaultEffort: "Dynamic Effort (DE)",
              deSubType: "DE_plyo",
              loadBasis: "external_only",
              implementCount: 1,
              eTier: 1.0,
              mTier: 1.0,
              isUnilateral: false,
              plyoRating: 0.4,
              bodyweightFactor: 0,
            };
            setExercisesState((prev) => [...prev, created]);
            return created;
          }}
          onChangeProgram={setProg}
          onEditWorkout={() => undefined}
        />
      );
    }

    render(<Harness />);

    // 1. Switch Test Mode dropdown on set 0 (NT -> Reps -> Load) and verify parity across Progression View
    const testSelect = screen.getByTestId("week-set-test-0-0-0-0") as HTMLSelectElement;
    expect(testSelect.value).toBe("none");
    fireEvent.change(testSelect, { target: { value: "rep_out" } });
    expect(testSelect.value).toBe("rep_out");

    // 2. Toggle Final RIR editor -> override value -> reset to Auto
    const finalToggle = screen.getByTestId("week-final-rir-toggle-0-0-0");
    expect(finalToggle.textContent).toContain("proj");
    fireEvent.click(finalToggle);
    const finalInput = screen.getByTestId("week-final-rir-input-0-0-0") as HTMLInputElement;
    fireEvent.change(finalInput, { target: { value: "0" } });
    expect(finalToggle.textContent).toContain("custom");
    expect(finalToggle.textContent).toContain("0");

    // Switch to Load Progression View and verify Test Mode & Final RIR parity
    fireEvent.click(screen.getByRole("tab", { name: "LOAD PROGRESSION VIEW" }));
    const progSelect = screen.getByTestId("prog-set-test-0-0-0-0") as HTMLSelectElement;
    expect(progSelect.value).toBe("rep_out");
    fireEvent.change(progSelect, { target: { value: "rep_max" } });
    expect(progSelect.value).toBe("rep_max");
    expect(screen.getByTestId("prog-final-rir-toggle-0-0-0").textContent).toContain("0");

    // 3. Inline "+ Exercise" create new exercise -> saves to library & applies defaults synchronously
    const day2Col = screen.getByTestId("prog-cell-7");
    fireEvent.click(within(day2Col).getByRole("button", { name: "+ Exercise" }));
    const picker = screen.getByTestId("prog-empty-inline-exercise-7");
    const combo = within(picker).getByRole("combobox");
    fireEvent.change(combo, { target: { value: "Depth Drop Plyo" } });
    fireEvent.click(within(picker).getByRole("option", { name: /Create new exercise/i }));

    expect(within(day2Col).getByText("Depth Drop Plyo")).toBeInTheDocument();

    // 4. Verify Block Edit pencil button opens locked ExerciseEditorModal inside builder
    fireEvent.click(screen.getByTestId("prog-ex-edit-0-0-0"));
    expect(screen.getByTestId("locked-formula-metrics")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Default Attributes" })).toBeInTheDocument();
  });

  it("renders BlockLibraryView with search, create/duplicate/delete, and AssignDialog day mapping", async () => {
    const savedSpy = vi.fn();
    const dupSpy = vi.fn((sb: SavedBlock) => ({ ...sb, id: "dup-1", name: `${sb.name} (Copy)` }));
    const delSpy = vi.fn();

    render(
      <BlockLibraryView
        savedBlocks={sampleSavedBlocks}
        exercises={sampleExercises}
        editorTarget={null}
        onOpenEditor={() => undefined}
        onCloseEditor={() => undefined}
        onSaveBlockTemplate={savedSpy}
        onDuplicateBlockTemplate={dupSpy}
        onDeleteBlockTemplate={delSpy}
      />,
    );

    expect(screen.getByTestId("block-library-view")).toBeInTheDocument();
    expect(screen.getByText("Tier 1 Strength Block")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Duplicate Tier 1 Strength Block" }));
    expect(dupSpy).toHaveBeenCalledTimes(1);

    const assignSpy = vi.fn();
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <TrainingProvider>
            <AssignDialog value={samplePrograms[0]!} onClose={() => undefined} onSave={assignSpy} />
          </TrainingProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    await screen.findByRole("option", { name: /Alex Morgan/i });
    fireEvent.click(await screen.findByRole("button", { name: /Customize weekly day mapping/i }));
    const mapDay1 = screen.getByLabelText("Map Program Day 1") as HTMLSelectElement;
    fireEvent.change(mapDay1, { target: { value: "1" } });
    fireEvent.click(screen.getByRole("button", { name: "Assign program" }));
    expect(assignSpy).toHaveBeenCalledTimes(1);
    expect(assignSpy.mock.calls[0]?.[3]).toEqual({ 0: 1 });
  });

  it("renders SessionBlocks Reps/Load test modes and PendingOneRmReviewsPanel coach approval queue", () => {
    const workout = cloneWorkout(sampleWorkouts[0]!);
    workout.blocks = [workout.blocks[0]!];
    workout.blocks[0]!.sets[0]!.testMode = "rep_out";
    workout.blocks[0]!.sets[0]!.weight = 225;
    workout.blocks[0]!.sets[0]!.reps = 15;
    workout.blocks[0]!.sets[1]!.testMode = "rep_max";

    const scheduledSession = {
      ...workout,
      id: "sched-test-1",
      athleteId: sampleAthletes[0]!.id,
      date: "2026-11-25",
      completed: false,
    };

    render(
      <SessionBlocks
        workout={scheduledSession}
        athlete={sampleAthletes[0]!}
        steps={sessionSteps(scheduledSession)}
        activeStepIndex={0}
        onChangeWorkout={() => undefined}
      />,
    );

    expect(screen.getByText("Reps Test")).toBeInTheDocument();
    expect(screen.getByText("Load Test")).toBeInTheDocument();
    expect(screen.getByText(/Proposed e1RM:/i)).toBeInTheDocument();
    expect(screen.getByText(/exceeds typical Epley accuracy range/i)).toBeInTheDocument();

    const approveSpy = vi.fn();
    const dismissSpy = vi.fn();
    render(
      <PendingOneRmReviewsPanel
        reviews={[
          {
            id: "rev-1",
            athleteId: "1",
            athleteName: "Alex Morgan",
            workoutId: "sched-test-1",
            workoutName: "Lower Body Strength",
            workoutDate: "2026-11-25",
            blockId: "b1",
            itemId: "b1",
            setIndex: 0,
            sourceSetId: "sched-test-1:b1:b1:0",
            exercise: "Back Squat",
            exerciseId: "back squat",
            testMode: "rep_out",
            loggedWeight: 225,
            loggedReps: 15,
            rir: 0,
            unit: "lb",
            previousOneRM: 315,
            currentOneRm: 315,
            proposedOneRM: 340,
            suggestedOneRm: 340,
            deltaPercent: 7.9,
            deltaPct: 7.9,
            warnings: [
              {
                code: "high_reps",
                severity: "warning",
                message: "15 reps exceeds typical Epley accuracy range (>12 reps).",
              },
            ],
            status: "pending",
            submittedAt: "2026-11-25T10:00:00Z",
          },
        ]}
        onApprove={approveSpy}
        onDismiss={dismissSpy}
      />,
    );

    expect(screen.getByTestId("pending-1rm-reviews-panel")).toBeInTheDocument();
    const overrideInput = screen.getByLabelText("Approved 1RM for Alex Morgan Back Squat");
    fireEvent.change(overrideInput, { target: { value: "335" } });
    fireEvent.click(screen.getByRole("button", { name: "Approve Alex Morgan Back Squat 1RM" }));
    expect(approveSpy).toHaveBeenCalledWith("rev-1", 335);
  });

  it("renders WorkloadPanel three stress tracks with Planned vs Completed overlays and WorkoutStress S_neuro", () => {
    const workout = cloneWorkout(sampleWorkouts[0]!);
    const athlete = sampleAthletes[0]!;
    const completedSession = {
      ...workout,
      id: "sched-v2-1",
      athleteId: athlete.id,
      date: "2026-11-24",
      completed: true,
      blocks: workout.blocks.map((b) => ({
        ...b,
        sets: b.sets.map((s) => ({ ...s, done: true })),
      })),
    };
    const plannedFutureSession = {
      ...workout,
      id: "sched-v2-2",
      athleteId: athlete.id,
      date: "2026-11-27",
      completed: false,
    };

    if (typeof globalThis.ResizeObserver === "undefined") {
      globalThis.ResizeObserver = class {
        observe() {}
        unobserve() {}
        disconnect() {}
      } as unknown as typeof ResizeObserver;
    }

    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <TrainingProvider>
            <WorkoutStress workout={completedSession} athlete={athlete} />
            <WorkloadPanel
              athlete={athlete}
              sessions={[completedSession, plannedFutureSession]}
              anchor="2026-11-25"
              viewerRole="coach"
            />
          </TrainingProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    const summary = screen.getByLabelText("Workout workload");
    expect(within(summary).getByText(/Mechanical/i)).toBeInTheDocument();
    expect(within(summary).getByText(/Neuromuscular/i)).toBeInTheDocument();
    expect(within(summary).getByText(/Metabolic/i)).toBeInTheDocument();

    expect(screen.getByTestId("pmc-track-metabolic")).toBeInTheDocument();
    expect(screen.getByTestId("pmc-track-neuromuscular")).toBeInTheDocument();
    expect(screen.getByTestId("pmc-track-mechanical")).toBeInTheDocument();

    const neuroTrack = screen.getByTestId("pmc-track-neuromuscular");
    expect(
      within(neuroTrack).getByText(/28-day fitness · 3.5-day fatigue \(norm 20\)/i),
    ).toBeInTheDocument();
    expect(within(neuroTrack).getAllByText(/Plan /i).length).toBeGreaterThanOrEqual(3);

    const overlaySwitch = screen.getByLabelText("neuromuscular planned vs completed overlay");
    expect(overlaySwitch).toHaveAttribute("aria-checked", "true");
    fireEvent.click(overlaySwitch);
    expect(overlaySwitch).toHaveAttribute("aria-checked", "false");
  });

  it("supports SessionBlocks per-set RIR tap override, ephemeral null-1RM Session e1RM, and locked ExerciseEditorModal with coach Default Attributes", async () => {
    const workout = cloneWorkout(sampleWorkouts[0]!);
    workout.blocks = [workout.blocks[0]!];
    const noMaxAthlete = { ...sampleAthletes[0]!, maxes: {} };
    const scheduled = {
      ...workout,
      id: "sched-rir-test",
      athleteId: noMaxAthlete.id,
      date: "2026-11-25",
      completed: false,
    };

    function RirHarness() {
      const [current, setCurrent] = useState(scheduled);
      return (
        <SessionBlocks
          workout={current}
          athlete={noMaxAthlete}
          steps={sessionSteps(current)}
          activeStepIndex={0}
          onChangeWorkout={setCurrent}
        />
      );
    }

    render(<RirHarness />);

    // Saved 1RM is missing -> weight stays blank (Open) and per-set RIR chip opens tap-to-override
    const set1Weight = screen.getByLabelText("Back Squat set 1 weight") as HTMLInputElement;
    expect(set1Weight.value).toBe("");
    fireEvent.change(set1Weight, { target: { value: "225" } });

    const rirChip = screen.getByTestId(`player-set-rir-btn-0-${workout.blocks[0]!.id}-0`);
    fireEvent.click(rirChip);
    const rirOverrideInput = screen.getByLabelText("Back Squat set 1 RIR override");
    fireEvent.change(rirOverrideInput, { target: { value: "2" } });
    expect(screen.getByText(/Session e1RM: .* \(session-only\)/i)).toBeInTheDocument();

    // ExerciseEditorModal locks all formula metrics (read-only) and saves/resets Default Attributes only
    const saveDefaultsSpy = vi.fn();
    const resetDefaultsSpy = vi.fn();
    const targetEx = sampleExercises[0]!;
    const { unmount: unmountModal } = render(
      <ExerciseEditorModal
        value={targetEx}
        coachOverride={["weight", "reps"]}
        onClose={() => undefined}
        onSaveCoachDefaults={saveDefaultsSpy}
        onResetCoachDefaults={resetDefaultsSpy}
      />,
    );
    expect(screen.queryByLabelText("Implements")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("E-Tier")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("M-Tier")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Default effort level")).not.toBeInTheDocument();
    expect(screen.getByTestId("locked-formula-metrics")).toBeInTheDocument();
    expect(screen.getByTestId("default-attributes-source")).toHaveTextContent("Coach override");

    fireEvent.click(screen.getByLabelText("Default attribute interval"));
    fireEvent.click(screen.getByRole("button", { name: "Save default attributes" }));
    expect(saveDefaultsSpy).toHaveBeenCalledWith(targetEx.id, ["interval", "weight", "reps"]);

    const resetBtn = screen.getByRole("button", { name: "Reset to bank default" });
    await vi.waitFor(() => {
      expect(resetBtn).not.toBeDisabled();
    });
    fireEvent.click(resetBtn);
    expect(resetDefaultsSpy).toHaveBeenCalledWith(targetEx.id);
    unmountModal();

    // ExerciseLibraryView removes public.exercises mutation buttons (Duplicate / Delete / Create custom)
    render(
      <ExerciseLibraryView
        exercises={sampleExercises}
        coachExerciseDefaults={{ [targetEx.id]: ["weight", "reps"] }}
        editorTarget={null}
        onOpenEditor={() => undefined}
        onCloseEditor={() => undefined}
      />,
    );
    expect(screen.queryByRole("button", { name: /Duplicate /i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Delete /i })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Create custom exercise/i })).not.toBeInTheDocument();
    expect(screen.getByText("Coach override")).toBeInTheDocument();
  });

  it("recalculates Final RIR immediately on %1RM changes and keeps the RIR box visible & populated when clicking Auto", () => {
    function RirBuilderHarness() {
      const [prog, setProg] = useState<Program>(() => structuredClone(samplePrograms[0]!));
      return (
        <ProgramBuilderWorkspace
          program={prog}
          tab="week"
          workouts={sampleWorkouts}
          athletes={sampleAthletes}
          exercises={sampleExercises}
          savedBlocks={sampleSavedBlocks}
          onSaveBlockTemplate={(sb) => sb}
          onCreateExercise={() => sampleExercises[0]!}
          onChangeProgram={setProg}
          onEditWorkout={() => undefined}
        />
      );
    }

    render(<RirBuilderHarness />);

    // Open Final RIR editor -> starts in proj mode and input shows live projected RIR (not blank)
    const toggle = screen.getByTestId("week-final-rir-toggle-0-0-0");
    expect(toggle.textContent).toContain("proj");
    fireEvent.click(toggle);

    const editor = screen.getByTestId("week-final-rir-editor-0-0-0");
    const input = screen.getByTestId("week-final-rir-input-0-0-0") as HTMLInputElement;
    const autoBtn = screen.getByTestId("week-final-rir-auto-0-0-0");
    const initialRir = Number(input.value);
    expect(Number.isFinite(initialRir)).toBe(true);
    expect(autoBtn).toHaveAttribute("aria-pressed", "true");

    // Increasing %1RM from 75% to 95% immediately drops estimated Final RIR without manual override
    const set4Pct = screen.getByTestId("week-set-weight-0-0-0-3") as HTMLInputElement;
    fireEvent.change(set4Pct, { target: { value: "95%" } });
    const updatedAutoRir = Number(
      (screen.getByTestId("week-final-rir-input-0-0-0") as HTMLInputElement).value,
    );
    expect(updatedAutoRir).toBeLessThan(initialRir);
    expect(screen.getByTestId("week-final-rir-toggle-0-0-0").textContent).toContain("proj");

    // Manual override switches to custom; clicking Auto keeps box & button mounted and populates live estimated RIR
    fireEvent.change(screen.getByTestId("week-final-rir-input-0-0-0"), { target: { value: "4" } });
    expect(screen.getByTestId("week-final-rir-toggle-0-0-0").textContent).toContain("custom");
    expect(screen.getByTestId("week-final-rir-auto-0-0-0")).toHaveAttribute(
      "aria-pressed",
      "false",
    );

    fireEvent.click(screen.getByTestId("week-final-rir-auto-0-0-0"));
    expect(editor).toBeInTheDocument();
    expect(screen.getByTestId("week-final-rir-toggle-0-0-0").textContent).toContain("proj");
    expect(screen.getByTestId("week-final-rir-auto-0-0-0")).toHaveAttribute("aria-pressed", "true");
    expect(
      Number((screen.getByTestId("week-final-rir-input-0-0-0") as HTMLInputElement).value),
    ).toBe(updatedAutoRir);

    // Verify Load Progression View parity
    fireEvent.click(screen.getByRole("tab", { name: "LOAD PROGRESSION VIEW" }));
    const progToggle = screen.getByTestId("prog-final-rir-toggle-0-0-0");
    expect(progToggle.textContent).toContain("proj");
    expect(progToggle.textContent).toContain(`${updatedAutoRir}`);

    // Verify SessionBlocks Auto button resets manual override and keeps RIR box open & populated
    const workout = cloneWorkout(sampleWorkouts[0]!);
    workout.blocks = [workout.blocks[0]!];
    const scheduled = {
      ...workout,
      id: "sched-auto-player",
      athleteId: sampleAthletes[0]!.id,
      date: "2026-11-25",
      completed: false,
    };

    function PlayerAutoHarness() {
      const [current, setCurrent] = useState(scheduled);
      return (
        <SessionBlocks
          workout={current}
          athlete={sampleAthletes[0]!}
          steps={sessionSteps(current)}
          activeStepIndex={0}
          onChangeWorkout={setCurrent}
        />
      );
    }

    render(<PlayerAutoHarness />);
    fireEvent.click(screen.getByTestId(`player-set-rir-btn-0-${workout.blocks[0]!.id}-0`));
    const playerSetInput = screen.getByLabelText(
      "Back Squat set 1 RIR override",
    ) as HTMLInputElement;
    const autoValue = playerSetInput.value;
    expect(autoValue).not.toBe("");
    fireEvent.change(playerSetInput, { target: { value: "0.5" } });
    expect(playerSetInput.value).toBe("0.5");

    const playerAutoBtn = screen.getByTestId(`player-set-rir-auto-0-${workout.blocks[0]!.id}-0`);
    fireEvent.click(playerAutoBtn);
    expect(
      screen.getByTestId(`player-set-rir-editor-0-${workout.blocks[0]!.id}-0`),
    ).toBeInTheDocument();
    expect((screen.getByLabelText("Back Squat set 1 RIR override") as HTMLInputElement).value).toBe(
      autoValue,
    );
  });

  it("renders Dashboard To-Do queue, full roster with filters, block timer toggle, restInterval attribute, active exercise highlight, and mobile keyboard hints", async () => {
    render(
      <QueryClientProvider client={new QueryClient()}>
        <AuthProvider>
          <TrainingProvider>
            <TrainingApp page="Dashboard" />
          </TrainingProvider>
        </AuthProvider>
      </QueryClientProvider>,
    );

    const todoQueue = await screen.findByTestId("coach-todo-queue");
    expect(todoQueue).toBeInTheDocument();
    expect(screen.getByTestId("todo-bucket-1rm")).toBeInTheDocument();
    expect(screen.getByTestId("todo-bucket-no-program")).toBeInTheDocument();
    expect(screen.getByTestId("todo-bucket-expiring")).toBeInTheDocument();

    // Full athlete roster rendered without 5-row truncation (all 6 sample athletes shown)
    expect(await screen.findByText(/Showing 6 of 6 athletes/i)).toBeInTheDocument();
    for (const a of sampleAthletes) {
      expect(screen.getAllByText(a.name).length).toBeGreaterThanOrEqual(1);
    }

    const filters = screen.getByTestId("dashboard-roster-filters");
    expect(within(filters).getByRole("button", { name: /All \(6\)/i })).toBeInTheDocument();
    expect(within(filters).getByRole("button", { name: /No active program/i })).toBeInTheDocument();

    // SessionBlocks active exercise row highlight, timer toggle, and mobile numeric keyboard attributes
    const workout = cloneWorkout(sampleWorkouts[0]!);
    workout.blocks = [workout.blocks[0]!];
    const scheduled = {
      ...workout,
      id: "sched-pass5-player",
      athleteId: sampleAthletes[0]!.id,
      date: "2026-11-25",
      completed: false,
    };
    const toggleTimerSpy = vi.fn();

    render(
      <SessionBlocks
        workout={scheduled}
        athlete={sampleAthletes[0]!}
        steps={sessionSteps(scheduled)}
        activeStepIndex={0}
        onChangeWorkout={() => undefined}
        onToggleBlockTimer={toggleTimerSpy}
      />,
    );

    const activeExerciseRow = document.querySelector('[data-exercise-active="true"]');
    expect(activeExerciseRow).not.toBeNull();
    expect(activeExerciseRow?.textContent).toContain("Back Squat");

    const playerTimerToggle = screen.getByTestId("player-block-timer-toggle-0");
    fireEvent.click(playerTimerToggle);
    expect(toggleTimerSpy).toHaveBeenCalledWith(0);

    const weightInput = screen.getByLabelText("Back Squat set 1 weight") as HTMLInputElement;
    const repsInput = screen.getByLabelText("Back Squat set 1 reps") as HTMLInputElement;
    expect(weightInput).toHaveAttribute("inputmode", "decimal");
    expect(weightInput).toHaveAttribute("enterkeyhint", "done");
    expect(weightInput).toHaveAttribute("autocomplete", "off");
    expect(repsInput).toHaveAttribute("inputmode", "numeric");
    expect(repsInput).toHaveAttribute("enterkeyhint", "done");
    expect(repsInput).toHaveAttribute("autocomplete", "off");

    // ProgramBuilderWorkspace exposes Timer toggle and Rest Int attribute
    function Pass5BuilderHarness() {
      const [prog, setProg] = useState<Program>(() => structuredClone(samplePrograms[0]!));
      return (
        <ProgramBuilderWorkspace
          program={prog}
          tab="week"
          workouts={sampleWorkouts}
          athletes={sampleAthletes}
          exercises={sampleExercises}
          savedBlocks={sampleSavedBlocks}
          onSaveBlockTemplate={(sb) => sb}
          onCreateExercise={() => sampleExercises[0]!}
          onChangeProgram={setProg}
          onEditWorkout={() => undefined}
        />
      );
    }

    render(<Pass5BuilderHarness />);
    const blockTimerToggle = screen.getByTestId("week-block-timer-toggle-0-0");
    expect(blockTimerToggle).toHaveAttribute("aria-pressed", "true");
    fireEvent.click(blockTimerToggle);
    expect(screen.getByTestId("week-block-timer-toggle-0-0")).toHaveAttribute(
      "aria-pressed",
      "false",
    );
  });

  it("unmounts Rounds, Interval, and block timer controls when switching a block to list while keeping per-exercise sets editable", () => {
    function ListBlockHarness() {
      const [prog, setProg] = useState<Program>(() => structuredClone(samplePrograms[0]!));
      return (
        <ProgramBuilderWorkspace
          program={prog}
          tab="week"
          workouts={sampleWorkouts}
          athletes={sampleAthletes}
          exercises={sampleExercises}
          savedBlocks={sampleSavedBlocks}
          onSaveBlockTemplate={(sb) => sb}
          onCreateExercise={() => sampleExercises[0]!}
          onChangeProgram={setProg}
          onEditWorkout={() => undefined}
        />
      );
    }

    const { unmount } = render(<ListBlockHarness />);
    expect(screen.getByTestId("week-block-rounds-0-0")).toBeInTheDocument();
    expect(screen.getByTestId("week-block-interval-0-0")).toBeInTheDocument();
    expect(screen.getByTestId("week-block-timer-toggle-0-0")).toBeInTheDocument();

    fireEvent.change(screen.getByTestId("week-block-type-0-0"), { target: { value: "list" } });

    expect(screen.queryByTestId("week-block-rounds-0-0")).not.toBeInTheDocument();
    expect(screen.queryByTestId("week-block-interval-0-0")).not.toBeInTheDocument();
    expect(screen.queryByTestId("week-block-timer-toggle-0-0")).not.toBeInTheDocument();
    expect(screen.queryByText(/0 rounds/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/N\/A interval/i)).not.toBeInTheDocument();

    const firstExAddSet = screen.getAllByRole("button", { name: /Add set to /i })[0]!;
    expect(firstExAddSet).toBeInTheDocument();
    unmount();

    const listWorkout: Scheduled = {
      ...structuredClone(sampleWorkouts[0]!),
      athleteId: sampleAthletes[0]!.id,
      date: "2026-12-23",
      completed: false,
      blocks: [
        {
          ...structuredClone(sampleWorkouts[0]!.blocks[0]!),
          blockType: "list",
          roundInterval: null,
        },
      ],
    };
    render(
      <SessionBlocks
        workout={listWorkout}
        athlete={sampleAthletes[0]}
        steps={sessionSteps(listWorkout)}
        activeStepIndex={0}
        onChangeWorkout={() => undefined}
      />,
    );
    expect(screen.getByTestId("player-block-type-0")).toHaveTextContent("List");
    expect(screen.queryByTestId("player-block-timer-mode-0")).not.toBeInTheDocument();
  });

  it("renders compact L/R toggle in card header for bilateral/unilateral/split exercises, hides on Cat-Cow, offers + Attr fallback, and recalculates durations", () => {
    const workout: Workout = {
      id: "w-bilat-ui",
      name: "Prep Day",
      category: "Mobility",
      blocks: [
        {
          id: "blk-prep",
          blockType: "list",
          title: "PREP",
          exercise: "Lat Stretch",
          isUnilateral: false,
          percent: null,
          effort: "MP",
          effortMode: "MP",
          sets: [
            {
              reps: 1,
              weight: null,
              weightSource: null,
              done: false,
              interval: 45,
              intervalSec: 45,
              workSeconds: 30,
              workIntervalSec: 30,
              restIntervalSec: 15,
            },
          ],
          subExercises: [
            {
              id: "sub-cat",
              exercise: "Cat-Cow",
              isUnilateral: false,
              percent: null,
              effort: "MP",
              effortMode: "MP",
              sets: [
                {
                  reps: 1,
                  weight: null,
                  weightSource: null,
                  done: false,
                  interval: 30,
                  intervalSec: 30,
                  workSeconds: 30,
                  workIntervalSec: 30,
                  restIntervalSec: 0,
                },
              ],
            },
            {
              id: "sub-sl",
              exercise: "Single-Leg RDL",
              isUnilateral: true,
              side_mode: "none",
              percent: null,
              effort: "RE",
              sets: [
                {
                  reps: 8,
                  weight: null,
                  weightSource: null,
                  done: false,
                  interval: 60,
                  intervalSec: 60,
                  workSeconds: 0,
                },
              ],
            },
            {
              id: "sub-custom",
              exercise: "Custom Mystery Drill",
              percent: null,
              effort: "MP",
              effortMode: "MP",
              sets: [
                {
                  reps: 1,
                  weight: null,
                  weightSource: null,
                  done: false,
                  interval: 20,
                  intervalSec: 20,
                  workSeconds: 0,
                },
              ],
            },
          ],
        },
      ],
    };

    const prog: Program = {
      id: "p-bilat-ui",
      name: "Prep Program",
      weeks: 1,
      blockLength: 4,
      category: "Mobility",
      days: [{ day: 0, workout }],
    };

    function BilatHarness() {
      const [state, setState] = useState(prog);
      return (
        <ProgramBuilderWorkspace
          program={state}
          tab="week"
          workouts={[workout]}
          athletes={sampleAthletes}
          exercises={sampleExercises}
          savedBlocks={sampleSavedBlocks}
          onSaveBlockTemplate={(sb) => sb}
          onCreateExercise={() => sampleExercises[0]!}
          onChangeProgram={setState}
          onEditWorkout={() => undefined}
        />
      );
    }

    const { unmount } = render(<BilatHarness />);

    // ONLY unilateral Single-Leg RDL (isUnilateral: true) shows compact L/R in card header (.coach-prog-ex-name-row)
    const slToggle = screen.getByTestId("week-ex-side-toggle-0-0-2");
    expect(slToggle).toHaveTextContent("L/R");
    expect(slToggle).toHaveAttribute("aria-pressed", "false");
    expect(slToggle.closest(".coach-prog-ex-name-row")).not.toBeNull();

    // Bilateral Lat Stretch, centered Cat-Cow, and metadata-less Custom Mystery Drill NEVER show header L/R
    expect(screen.queryByTestId("week-ex-side-toggle-0-0-0")).not.toBeInTheDocument();
    expect(screen.queryByTestId("week-ex-side-toggle-0-0-1")).not.toBeInTheDocument();
    expect(screen.queryByTestId("week-ex-side-toggle-0-0-3")).not.toBeInTheDocument();

    // Initial total: 45 + 30 + 60 + 20 = 155s -> 02:35
    expect(screen.getByTestId("week-block-duration-0-0")).toHaveTextContent("02:35");
    expect(screen.getByTestId("week-day-duration-0")).toHaveTextContent("02:35");

    // Toggle header L/R ON -> Single-Leg RDL doubles (60 -> 120s), total becomes 215s (03:35)
    fireEvent.click(slToggle);
    expect(slToggle).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByTestId("week-block-duration-0-0")).toHaveTextContent("03:35");
    expect(screen.getByTestId("week-day-duration-0")).toHaveTextContent("03:35");

    // Bilateral Lat Stretch and metadata-less Custom Mystery Drill also NEVER show L/R inside + Attr menu
    fireEvent.click(screen.getByTestId("week-ex-attr-btn-0-0-0"));
    expect(screen.queryByTestId("week-ex-attr-side-toggle-0-0-0")).not.toBeInTheDocument();
    fireEvent.click(screen.getByTestId("week-ex-attr-btn-0-0-3"));
    expect(screen.queryByTestId("week-ex-attr-side-toggle-0-0-3")).not.toBeInTheDocument();

    // Delete individual exercise -> immediately removes with Undo toast; clicking Undo restores it
    expect(screen.getByText("Custom Mystery Drill")).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("week-ex-remove-0-0-3"));
    expect(screen.queryByText("Custom Mystery Drill")).not.toBeInTheDocument();
    const undoToast = screen.getByTestId("program-builder-undo-toast");
    expect(undoToast).toHaveTextContent("Removed Custom Mystery Drill.");
    fireEvent.click(within(undoToast).getByRole("button", { name: "Undo" }));
    expect(screen.getByText("Custom Mystery Drill")).toBeInTheDocument();
    unmount();

    // Athlete view remains strictly read-only (no side toggle buttons)
    const scheduled: Scheduled = {
      ...workout,
      athleteId: sampleAthletes[0]!.id,
      date: "2026-12-24",
      completed: false,
    };
    const { unmount: unmountAthlete } = render(
      <SessionBlocks
        workout={scheduled}
        athlete={sampleAthletes[0]}
        steps={sessionSteps(scheduled)}
        activeStepIndex={0}
        onChangeWorkout={() => undefined}
      />,
    );
    expect(screen.queryByRole("button", { name: /L\/R/i })).not.toBeInTheDocument();
    unmountAthlete();
  });

  it("opens RemoveAssignedProgramDialog protecting completed logs by default and allowing full removal", () => {
    const onConfirm = vi.fn();
    const batch = {
      key: "prog-1::ath-1::2026-12-01",
      programId: "prog-1",
      programName: "Strength Block",
      athleteId: "ath-1",
      startDate: "2026-12-01",
      completedCount: 1,
      incompleteCount: 2,
      sessions: [
        {
          id: "done-1",
          name: "Day 1",
          category: "Strength",
          blocks: [],
          athleteId: "ath-1",
          date: "2026-12-01",
          completed: true,
          completedAt: "2026-12-01T10:00:00Z",
          programId: "prog-1",
        },
        {
          id: "todo-1",
          name: "Day 2",
          category: "Strength",
          blocks: [],
          athleteId: "ath-1",
          date: "2026-12-03",
          completed: false,
          programId: "prog-1",
        },
        {
          id: "todo-2",
          name: "Day 3",
          category: "Strength",
          blocks: [],
          athleteId: "ath-1",
          date: "2026-12-05",
          completed: false,
          programId: "prog-1",
        },
      ],
    };

    render(
      <RemoveAssignedProgramDialog
        batch={batch}
        athleteName="Alex"
        onClose={() => undefined}
        onConfirm={onConfirm}
      />,
    );

    // Default option protects completed logs
    expect(screen.getByTestId("remove-program-option-incomplete")).toBeChecked();
    expect(screen.getByTestId("confirm-remove-program-btn")).toHaveTextContent("Remove 2 workouts");
    fireEvent.click(screen.getByTestId("confirm-remove-program-btn"));
    expect(onConfirm).toHaveBeenCalledWith("incomplete_future", ["todo-1", "todo-2"], 1);

    // Switching to "all" removes every session in the assignment
    onConfirm.mockClear();
    fireEvent.click(screen.getByTestId("remove-program-option-all"));
    expect(screen.getByTestId("confirm-remove-program-btn")).toHaveTextContent("Remove 3 workouts");
    fireEvent.click(screen.getByTestId("confirm-remove-program-btn"));
    expect(onConfirm).toHaveBeenCalledWith("all", ["done-1", "todo-1", "todo-2"], 0);
  });

  it("renders single-row compact builder block header and Athlete View Interval parity with read-only L/R badge", () => {
    const weightedCatalogEx: Exercise = {
      ...sampleExercises[0]!,
      id: "ex-weighted-prep",
      name: "Weighted Mobility Prep",
      category: "Mobility/Isometric",
      requiresWeight: true,
      defaultLoadType: "1rm",
      loadBasis: "1rm",
      isUnilateral: true,
    };

    const workout: Workout = {
      id: "w-interval-parity",
      name: "Interval Parity",
      category: "Mobility",
      blocks: [
        {
          id: "blk-list-int",
          title: "PREP LIST",
          blockType: "list",
          exercise: "Weighted Mobility Prep",
          isUnilateral: true,
          side_mode: "per_side",
          side_labels: ["L", "R"],
          attributes: ["interval"],
          percent: null,
          effort: "MP",
          effortMode: "MP",
          sets: [
            {
              reps: 1,
              weight: null,
              weightSource: null,
              done: false,
              interval: 45,
              intervalSec: 45,
              workSeconds: 0,
            },
          ],
        },
        {
          id: "blk-circuit-hdr",
          title: "STRENGTH",
          blockType: "circuit",
          roundInterval: 180,
          exercise: "Back Squat",
          isUnilateral: false,
          percent: 75,
          effort: "RE",
          sets: [
            { reps: 5, weight: null, weightSource: null, done: false, interval: 180, workSeconds: 0 },
            { reps: 5, weight: null, weightSource: null, done: false, interval: 180, workSeconds: 0 },
          ],
        },
      ],
    };

    const prog: Program = {
      id: "p-hdr-parity",
      name: "Header Parity",
      weeks: 1,
      blockLength: 4,
      category: "Strength",
      days: [{ day: 0, workout }],
    };

    const { unmount } = render(
      <ProgramBuilderWorkspace
        program={prog}
        tab="week"
        workouts={[workout]}
        athletes={sampleAthletes}
        exercises={[...sampleExercises, weightedCatalogEx]}
        savedBlocks={sampleSavedBlocks}
        onChangeProgram={() => undefined}
        onEditWorkout={() => undefined}
      />,
    );

    // Single compact block header row holds title wrap, controls inline (type/Rnds/Int), and actions (duration/save/delete)
    const blockHead = screen
      .getByTestId("week-block-title-0-1")
      .closest(".coach-prog-block-head") as HTMLElement;
    expect(blockHead).not.toBeNull();
    expect(blockHead.querySelector(".coach-prog-block-title-wrap")).not.toBeNull();
    expect(blockHead.querySelector(".coach-prog-block-controls-inline")).not.toBeNull();
    expect(blockHead.querySelector(".coach-prog-block-actions")).not.toBeNull();
    expect(within(blockHead).getByTestId("week-block-type-0-1")).toBeInTheDocument();
    expect(within(blockHead).getByTestId("week-block-rounds-0-1")).toBeInTheDocument();
    expect(within(blockHead).getByTestId("week-block-interval-0-1")).toBeInTheDocument();
    expect(within(blockHead).getByTestId("week-block-duration-0-1")).toBeInTheDocument();
    expect(within(blockHead).getByTestId("week-block-save-0-1")).toBeInTheDocument();
    unmount();

    // Athlete View list mode shows Interval (45s) instead of Weight ("Open") and Time ("— s"),
    // and shows read-only 2× L/R badge without duplicating set rows
    const scheduled: Scheduled = {
      ...workout,
      blocks: [workout.blocks[0]!],
      athleteId: sampleAthletes[0]!.id,
      date: "2026-12-24",
      completed: false,
    };
    const { unmount: unmountAthlete } = render(
      <SessionBlocks
        workout={scheduled}
        athlete={sampleAthletes[0]}
        exercises={[...sampleExercises, weightedCatalogEx]}
        steps={sessionSteps(scheduled)}
        activeStepIndex={0}
        onChangeWorkout={() => undefined}
      />,
    );
    expect(screen.getByText("Interval")).toBeInTheDocument();
    expect(screen.queryByText("Weight")).not.toBeInTheDocument();
    expect(screen.queryByText("Time")).not.toBeInTheDocument();
    expect(screen.queryByPlaceholderText("Open")).not.toBeInTheDocument();
    const intervalInput = screen.getByLabelText("Weighted Mobility Prep set 1 interval") as HTMLInputElement;
    expect(intervalInput.value).toBe("45");
    expect(screen.getByTestId("player-side-badge-0-blk-list-int")).toHaveTextContent("R/L");
    expect(screen.queryByRole("button", { name: /L\/R/i })).not.toBeInTheDocument();
    expect(screen.getAllByText("Set 1")).toHaveLength(1);
    unmountAthlete();

    // Verbose limb labels (e.g., Bird Dog "R Arm / L Leg") still render as a compact "R/L" pill
    // with min-w-0 containment while keeping 2x timer queue side segments intact.
    const birdDogScheduled: Scheduled = {
      ...scheduled,
      id: "sched-bird-dog-badge",
      blocks: [
        {
          id: "blk-bd",
          title: "Core Prep",
          blockType: "list",
          exercise: "Bird Dog",
          effort: "Movement Prep",
          attributes: ["interval"],
          percent: null,
          isUnilateral: true,
          side_mode: "per_side",
          side_labels: ["R Arm / L Leg", "L Arm / R Leg"],
          timerEnabled: true,
          sets: [{ reps: 1, workSeconds: 0, weight: null, weightSource: null, done: false, interval: 60, intervalSec: 60 }],
        },
      ],
    };
    const birdDogSteps = sessionSteps(birdDogScheduled);
    expect(birdDogSteps[0]?.sideSegments).toHaveLength(2);
    expect(birdDogSteps[0]?.sideSegments?.[0]?.label).toBe("Bird Dog — R Arm / L Leg");
    expect(birdDogSteps[0]?.sideSegments?.[1]?.label).toBe("Bird Dog — L Arm / R Leg");

    const { unmount: unmountBd } = render(
      <SessionBlocks
        workout={birdDogScheduled}
        athlete={sampleAthletes[0]}
        exercises={sampleExercises}
        steps={birdDogSteps}
        activeStepIndex={0}
        onChangeWorkout={() => undefined}
      />,
    );
    const bdBadge = screen.getByTestId("player-side-badge-0-blk-bd");
    expect(bdBadge.textContent).toBe("R/L");
    expect(bdBadge).toHaveAttribute("title", "Runs R Arm / L Leg then L Arm / R Leg (2×)");
    expect(bdBadge.closest(".player-exercise-left")).toHaveClass("min-w-0");
    expect(bdBadge.parentElement).toHaveClass("min-w-0", "flex", "flex-wrap");
    expect(screen.getByLabelText("Bird Dog set 1 interval")).toHaveValue(60);
    unmountBd();
  });

  it("highlights and auto-scrolls strictly to the active exerciseId and setIndex in LIST blocks", () => {
    const scrollSpy = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollSpy;
    try {
      const listSession: Scheduled = {
        id: "sched-list-scroll",
        name: "Prep",
        category: "Mobility/Isometric",
        athleteId: sampleAthletes[0]!.id,
        date: "2026-12-24",
        completed: false,
        blocks: [
          {
            id: "ex-cat-cow",
            title: "Movement Prep",
            blockType: "list",
            exercise: "Cat-Cow",
            percent: null,
            effort: "MP",
            effortMode: "MP",
            attributes: ["interval"],
            sets: [
              { reps: 1, workSeconds: 0, weight: null, weightSource: null, done: false, interval: 20, intervalSec: 20 },
              { reps: 1, workSeconds: 0, weight: null, weightSource: null, done: false, interval: 20, intervalSec: 20 },
            ],
            subExercises: [
              {
                id: "ex-bird-dog",
                exercise: "Bird Dog",
                isUnilateral: true,
                side_mode: "per_side",
                side_labels: ["R", "L"],
                percent: null,
                effort: "MP",
                effortMode: "MP",
                attributes: ["interval"],
                sets: [
                  { reps: 1, workSeconds: 0, weight: null, weightSource: null, done: false, interval: 30, intervalSec: 30 },
                ],
              },
            ],
          },
        ],
      };
      const steps = sessionSteps(listSession);
      const { container, rerender, unmount } = render(
        <SessionBlocks
          workout={listSession}
          athlete={sampleAthletes[0]}
          exercises={sampleExercises}
          steps={steps}
          activeStepIndex={0}
          onChangeWorkout={() => undefined}
        />,
      );
      expect(container.querySelector('[data-exercise-active="true"]')).toHaveAttribute("data-exercise-id", "ex-cat-cow");
      expect(container.querySelector('[data-step-state="active"]')).toHaveAttribute("data-set-index", "0");
      expect(scrollSpy).toHaveBeenCalledTimes(1);

      // Advance to Bird Dog Set 1 (step 2) -> highlight leaves Cat-Cow immediately and auto-scrolls
      rerender(
        <SessionBlocks
          workout={listSession}
          athlete={sampleAthletes[0]}
          exercises={sampleExercises}
          steps={steps}
          activeStepIndex={2}
          onChangeWorkout={() => undefined}
        />,
      );
      expect(container.querySelector('[data-exercise-active="true"]')).toHaveAttribute("data-exercise-id", "ex-bird-dog");
      expect(container.querySelector('[data-step-state="active"]')).toHaveAttribute("data-set-index", "0");
      expect(container.querySelector('[data-exercise-id="ex-cat-cow"]')).not.toHaveAttribute("data-exercise-active");
      expect(scrollSpy).toHaveBeenCalledTimes(2);
      unmount();
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it("early-scrolls to the next exercise card without moving active highlight and yields to manual scroll", () => {
    const scrollSpy = vi.fn();
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = scrollSpy;
    try {
      const listSession: Scheduled = {
        id: "sched-early-scroll",
        name: "Prep",
        category: "Mobility/Isometric",
        athleteId: sampleAthletes[0]!.id,
        date: "2026-12-24",
        completed: false,
        blocks: [
          {
            id: "ex-cat-cow",
            title: "Movement Prep",
            blockType: "list",
            exercise: "Cat-Cow",
            percent: null,
            effort: "MP",
            effortMode: "MP",
            attributes: ["interval"],
            sets: [
              { reps: 1, workSeconds: 0, weight: null, weightSource: null, done: false, interval: 20, intervalSec: 20 },
            ],
            subExercises: [
              {
                id: "ex-bird-dog",
                exercise: "Bird Dog",
                percent: null,
                effort: "MP",
                effortMode: "MP",
                attributes: ["interval"],
                sets: [
                  { reps: 1, workSeconds: 0, weight: null, weightSource: null, done: false, interval: 30, intervalSec: 30 },
                ],
              },
            ],
          },
        ],
      };
      const steps = sessionSteps(listSession);
      const { container, rerender, unmount } = render(
        <SessionBlocks
          workout={listSession}
          athlete={sampleAthletes[0]}
          exercises={sampleExercises}
          steps={steps}
          activeStepIndex={0}
          earlyScrollExerciseId={null}
          onChangeWorkout={() => undefined}
        />,
      );
      scrollSpy.mockClear();

      // Trigger early scroll to ex-bird-dog while ex-cat-cow is STILL running
      rerender(
        <SessionBlocks
          workout={listSession}
          athlete={sampleAthletes[0]}
          exercises={sampleExercises}
          steps={steps}
          activeStepIndex={0}
          earlyScrollExerciseId="ex-bird-dog"
          onChangeWorkout={() => undefined}
        />,
      );
      expect(scrollSpy).toHaveBeenCalledTimes(1);
      expect(scrollSpy).toHaveBeenCalledWith({ behavior: "smooth", block: "start" });
      expect(container.querySelector('[data-exercise-active="true"]')).toHaveAttribute("data-exercise-id", "ex-cat-cow");
      expect(container.querySelector('[data-exercise-id="ex-bird-dog"]')).not.toHaveAttribute("data-exercise-active");

      // Simulate manual user scroll -> yields auto-scroll
      scrollSpy.mockClear();
      fireEvent.wheel(container.firstElementChild as Element);
      rerender(
        <SessionBlocks
          workout={listSession}
          athlete={sampleAthletes[0]}
          exercises={sampleExercises}
          steps={steps}
          activeStepIndex={0}
          earlyScrollExerciseId={null}
          onChangeWorkout={() => undefined}
        />,
      );
      rerender(
        <SessionBlocks
          workout={listSession}
          athlete={sampleAthletes[0]}
          exercises={sampleExercises}
          steps={steps}
          activeStepIndex={0}
          earlyScrollExerciseId="ex-bird-dog"
          onChangeWorkout={() => undefined}
        />,
      );
      expect(scrollSpy).not.toHaveBeenCalled();
      unmount();
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });

  it("supports + Rest inside blocks and compact + Rest divider between blocks with interval-only cards and immediate duration updates", () => {
    const initialWorkout: Workout = {
      id: "w-rest-builder",
      name: "Rest Builder Check",
      category: "Movement",
      blocks: [
        {
          id: "blk-a",
          title: "Block A",
          blockType: "list",
          exercise: "Cat-Cow",
          percent: null,
          effort: "MP",
          effortMode: "MP",
          roundInterval: null,
          sets: [
            { reps: 1, weight: null, weightSource: null, done: false, interval: 60, intervalSec: 60, workSeconds: 0 },
          ],
        },
        {
          id: "blk-b",
          title: "Block B",
          blockType: "list",
          exercise: "Dead Bug",
          percent: null,
          effort: "MP",
          effortMode: "MP",
          roundInterval: null,
          sets: [
            { reps: 1, weight: null, weightSource: null, done: false, interval: 60, intervalSec: 60, workSeconds: 0 },
          ],
        },
      ],
    };

    render(
      <WorkoutBuilderPanel
        value={initialWorkout}
        athletes={sampleAthletes}
        exercises={sampleExercises}
        programs={samplePrograms}
        savedBlocks={sampleSavedBlocks}
        onClose={() => undefined}
        onSave={() => undefined}
      />,
    );

    // Baseline: 60s + 60s = 02:00
    expect(screen.getByTestId("coach-diagnostics")).toHaveTextContent("Est. 02:00");

    // 1. Add in-block rest inside Block 1 -> 02:30, interval-only controls (no category, + Attr, L/R, weight/rep/set editors)
    fireEvent.click(screen.getByTestId("builder-add-rest-0"));
    expect(screen.getByTestId("coach-diagnostics")).toHaveTextContent("Est. 02:30");

    const inBlockRestCard = screen.getByTestId("exercise-card-0-1");
    expect(inBlockRestCard).toHaveAttribute("data-item-kind", "rest");
    expect(within(inBlockRestCard).getByLabelText("Block 1 rest slot 2 seconds")).toHaveValue(30);
    expect(within(inBlockRestCard).queryByText(/\+ Attr/i)).not.toBeInTheDocument();
    expect(within(inBlockRestCard).queryByRole("button", { name: /L\/R/i })).not.toBeInTheDocument();
    expect(within(inBlockRestCard).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(inBlockRestCard).queryByLabelText(/weight|reps/i)).not.toBeInTheDocument();

    // Update in-block rest to 45s -> 02:45
    fireEvent.change(within(inBlockRestCard).getByLabelText("Block 1 rest slot 2 seconds"), {
      target: { value: "45" },
    });
    expect(screen.getByTestId("coach-diagnostics")).toHaveTextContent("Est. 02:45");

    // 2. Insert between-block rest divider between Block 1 and Block 2 -> 03:45 (adds 60s)
    const divider = screen.getByTestId("builder-rest-divider-0");
    fireEvent.click(within(divider).getByRole("button", { name: /Insert rest between block 1 and block 2/i }));
    expect(screen.getByTestId("coach-diagnostics")).toHaveTextContent("Est. 03:45");

    const betweenRestCard = screen.getByTestId("builder-block-1");
    expect(betweenRestCard).toHaveAttribute("data-block-kind", "rest");
    expect(within(betweenRestCard).getByLabelText("Rest block 2 seconds")).toHaveValue(60);
    expect(within(betweenRestCard).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(betweenRestCard).queryByText(/\+ Attr/i)).not.toBeInTheDocument();
    expect(within(betweenRestCard).queryByRole("button", { name: /L\/R/i })).not.toBeInTheDocument();

    // Delete between-block rest -> back to 02:45
    fireEvent.click(within(betweenRestCard).getByRole("button", { name: "Remove block 2" }));
    expect(screen.getByTestId("coach-diagnostics")).toHaveTextContent("Est. 02:45");
  });

  it("renders active in-block and between-block rest phases in Athlete View without check-offs or attribute editors", async () => {
    const { sessionSteps } = await import("@/lib/session-timer");
    const { newRestBlock, newRestSubExercise } = await import("@/lib/training");
    const restItem = newRestSubExercise(30);
    restItem.id = "rest-inblock-1";
    const listSession: Scheduled = {
      id: "sched-rest-runner",
      name: "Rest Runner Session",
      category: "Movement",
      date: "2026-12-28",
      athleteId: sampleAthletes[0]!.id,
      completed: false,
      blocks: [
        {
          id: "blk-list-1",
          title: "PREP",
          blockType: "list",
          exercise: "Cat-Cow",
          percent: null,
          effort: "MP",
          effortMode: "MP",
          roundInterval: null,
          sets: [
            { reps: 1, weight: null, weightSource: null, done: false, interval: 45, intervalSec: 45, workSeconds: 0 },
          ],
          subExercises: [
            restItem,
            {
              id: "ex-dead-bug",
              kind: "exercise",
              exercise: "Dead Bug",
              percent: null,
              effort: "MP",
              effortMode: "MP",
              sets: [
                { reps: 1, weight: null, weightSource: null, done: false, interval: 45, intervalSec: 45, workSeconds: 0 },
              ],
            },
          ],
        },
        newRestBlock(60, "Rest"),
        {
          id: "blk-list-2",
          title: "MAIN",
          blockType: "list",
          exercise: "Glute Bridge",
          percent: null,
          effort: "MP",
          effortMode: "MP",
          roundInterval: null,
          sets: [
            { reps: 1, weight: null, weightSource: null, done: false, interval: 45, intervalSec: 45, workSeconds: 0 },
          ],
        },
      ],
    };
    const steps = sessionSteps(listSession);
    const inBlockIdx = steps.findIndex((s) => s.restItemId === "rest-inblock-1");
    const betweenIdx = steps.findIndex((s) => s.intervalKind === "rest" && !s.restItemId);
    expect(inBlockIdx).toBe(1);
    expect(betweenIdx).toBe(3);

    const { container, rerender } = render(
      <SessionBlocks
        workout={listSession}
        athlete={sampleAthletes[0]}
        exercises={sampleExercises}
        steps={steps}
        activeStepIndex={inBlockIdx}
        onChangeWorkout={() => undefined}
      />,
    );

    const inBlockEl = container.querySelector('[data-item-kind="rest"]') as HTMLElement;
    expect(inBlockEl).toHaveAttribute("data-step-state", "active");
    expect(inBlockEl).toHaveClass("player-inblock-rest-active");
    expect(within(inBlockEl).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(inBlockEl).queryByRole("button")).not.toBeInTheDocument();
    expect(within(inBlockEl).queryByRole("spinbutton")).not.toBeInTheDocument();

    rerender(
      <SessionBlocks
        workout={listSession}
        athlete={sampleAthletes[0]}
        exercises={sampleExercises}
        steps={steps}
        activeStepIndex={betweenIdx}
        onChangeWorkout={() => undefined}
      />,
    );
    const betweenEl = container.querySelector(".player-rest-banner") as HTMLElement;
    expect(betweenEl).toHaveAttribute("data-step-state", "active");
    expect(betweenEl).toHaveClass("player-rest-banner-active");
    expect(within(betweenEl).queryByRole("checkbox")).not.toBeInTheDocument();
    expect(within(betweenEl).queryByRole("button")).not.toBeInTheDocument();
  });

  it("renders explicit + Rest, between-block divider, and + Block Rest in ProgramBuilderWorkspace Week View with editable interval-only rows", () => {
    const baseProgram: Program = {
      id: "p-rest-controls",
      name: "Rest Controls Meso",
      weeks: 4,
      blockLength: 4,
      category: "Strength",
      days: [{ day: 0, workout: cloneWorkout(sampleWorkouts[0]!) }],
    };

    function Harness() {
      const [program, setProgram] = useState(baseProgram);
      return (
        <ProgramBuilderWorkspace
          program={program}
          tab="week"
          workouts={sampleWorkouts}
          athletes={sampleAthletes}
          exercises={sampleExercises}
          savedBlocks={sampleSavedBlocks}
          onChangeProgram={setProgram}
          onEditWorkout={() => undefined}
        />
      );
    }

    render(<Harness />);

    // In-block + Rest button beside + Exercise inserts editable interval-only rest row
    const addInBlockBtn = screen.getByTestId("week-add-rest-0-0");
    expect(addInBlockBtn).toHaveTextContent("+ Rest");
    fireEvent.click(addInBlockBtn);

    const restItemRow = screen.getByTestId("week-inblock-rest-0-0-3");
    expect(restItemRow).toHaveAttribute("data-item-kind", "rest");
    expect(within(restItemRow).getByRole("spinbutton")).toHaveValue(30);
    expect(within(restItemRow).queryByRole("combobox")).not.toBeInTheDocument();
    expect(within(restItemRow).queryByText(/\+ Attr/i)).not.toBeInTheDocument();
    expect(within(restItemRow).queryByRole("button", { name: /L\/R/i })).not.toBeInTheDocument();

    // Update interval to 45s and delete works
    fireEvent.change(within(restItemRow).getByRole("spinbutton"), { target: { value: "45" } });
    expect(within(restItemRow).getByRole("spinbutton")).toHaveValue(45);
    fireEvent.click(within(restItemRow).getByRole("button", { name: /Remove rest item 4/i }));
    expect(screen.queryByTestId("week-inblock-rest-0-0-3")).not.toBeInTheDocument();

    // Between-block + Rest divider inserts editable rest block with delete button
    const divider = screen.getByTestId("week-rest-divider-0-0");
    fireEvent.click(within(divider).getByRole("button", { name: /Insert rest between block 1 and block 2/i }));
    const restBlockInput = screen.getByTestId("week-rest-block-input-0-1");
    expect(restBlockInput).toHaveValue(60);
    fireEvent.change(restBlockInput, { target: { value: "90" } });
    expect(restBlockInput).toHaveValue(90);
    fireEvent.click(screen.getByRole("button", { name: "Remove rest block 2" }));
    expect(screen.queryByTestId("week-rest-block-input-0-1")).not.toBeInTheDocument();

    // Dedicated + Block Rest appends a rest block at the end
    fireEvent.click(screen.getByTestId("week-add-block-rest-0"));
    expect(screen.getByTestId("week-rest-block-input-0-2")).toHaveValue(60);
  });

  it("auto-scrolls tier-aware targets (Tier 2 circuit -> first exercise, Tier 1/3 -> active exercise) and yields on manual scroll", async () => {
    const { sessionSteps } = await import("@/lib/session-timer");
    const scrolledEls: HTMLElement[] = [];
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    Element.prototype.scrollIntoView = function () {
      scrolledEls.push(this as HTMLElement);
    };

    try {
      const workout: Scheduled = {
        id: "sched-tier-scroll",
        name: "Tier Scroll Session",
        category: "Strength",
        date: "2026-12-28",
        athleteId: sampleAthletes[0]!.id,
        completed: false,
        blocks: [
          {
            id: "blk-tier2-first",
            title: "CIRCUIT",
            blockType: "circuit",
            exercise: "Back Squat",
            percent: 75,
            effort: "RPE 8",
            roundInterval: 120,
            sets: [
              { reps: 5, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
            ],
            subExercises: [
              {
                id: "ex-tier2-second",
                kind: "exercise",
                exercise: "RDL",
                percent: null,
                effort: "RPE 7",
                sets: [
                  { reps: 8, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
                ],
              },
            ],
          },
          {
            id: "blk-tier1-first",
            title: "PREP",
            blockType: "list",
            exercise: "Cat-Cow",
            percent: null,
            effort: "MP",
            effortMode: "MP",
            roundInterval: null,
            sets: [
              { reps: 1, weight: null, weightSource: null, done: false, interval: 30, intervalSec: 30, workSeconds: 0 },
            ],
            subExercises: [
              {
                id: "ex-tier1-second",
                kind: "exercise",
                exercise: "Dead Bug",
                percent: null,
                effort: "MP",
                effortMode: "MP",
                sets: [
                  { reps: 1, weight: null, weightSource: null, done: false, interval: 30, intervalSec: 30, workSeconds: 0 },
                ],
              },
            ],
          },
        ],
      };

      const steps = sessionSteps(workout);
      const { container, rerender } = render(
        <SessionBlocks
          workout={workout}
          athlete={sampleAthletes[0]}
          exercises={sampleExercises}
          steps={steps}
          activeStepIndex={0}
          onChangeWorkout={() => undefined}
        />,
      );

      // Tier 2 circuit -> scrolls to first exercise in block
      expect(scrolledEls.at(-1)).toHaveAttribute("data-exercise-id", "blk-tier2-first");

      // Tier 1 list second exercise -> scrolls to active exercise card (ex-tier1-second)
      const tier1SecondIdx = steps.findIndex((s) => s.exerciseId === "ex-tier1-second");
      scrolledEls.length = 0;
      rerender(
        <SessionBlocks
          workout={workout}
          athlete={sampleAthletes[0]}
          exercises={sampleExercises}
          steps={steps}
          activeStepIndex={tier1SecondIdx}
          onChangeWorkout={() => undefined}
        />,
      );
      expect(scrolledEls.at(-1)).toHaveAttribute("data-exercise-id", "ex-tier1-second");

      // Manual scroll yields auto-scroll
      scrolledEls.length = 0;
      fireEvent.wheel(container.firstElementChild as Element);
      rerender(
        <SessionBlocks
          workout={workout}
          athlete={sampleAthletes[0]}
          exercises={sampleExercises}
          steps={steps}
          activeStepIndex={0}
          onChangeWorkout={() => undefined}
        />,
      );
      expect(scrolledEls).toHaveLength(0);
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });
});


