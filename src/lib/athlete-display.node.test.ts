import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  STOCK_EXERCISES,
  resolveAthleteDisplayColumns,
  type BlockItem,
  type Exercise,
} from "./training";

const weightedExercise: Exercise = {
  ...STOCK_EXERCISES[0]!,
  id: "ex-weighted",
  name: "Hip Hinge Drill",
  category: "Strength",
  requiresWeight: true,
  defaultLoadType: "1rm",
  loadBasis: "1rm",
  isUnilateral: false,
};

function makeItem(overrides: Partial<BlockItem>): BlockItem {
  return {
    id: "item-1",
    isPrimary: true,
    subIndex: null,
    exercise: "Hip Hinge Drill",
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
    ...overrides,
  };
}

describe("resolveAthleteDisplayColumns attribute parity", () => {
  it("renders Interval without Weight when explicit attributes are ['interval'], even if catalog requiresWeight is true", () => {
    const result = resolveAthleteDisplayColumns(
      makeItem({ attributes: ["interval"] }),
      weightedExercise,
      null,
    );
    assert.deepEqual(result, {
      inputMode: "interval",
      showWeightColumn: false,
      primaryLabel: "Interval",
      primaryUnit: "s",
    });
  });

  it("renders Time without Weight when explicit attributes are ['time']", () => {
    const result = resolveAthleteDisplayColumns(
      makeItem({
        attributes: ["time"],
        sets: [
          { reps: 1, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 30 },
        ],
      }),
      weightedExercise,
      null,
    );
    assert.deepEqual(result, {
      inputMode: "time",
      showWeightColumn: false,
      primaryLabel: "Time",
      primaryUnit: "s",
    });
  });

  it("renders Weight/Reps when explicit attributes include weight or percent", () => {
    const result = resolveAthleteDisplayColumns(
      makeItem({ attributes: ["percent", "reps"], percent: 75 }),
      weightedExercise,
      null,
    );
    assert.deepEqual(result, {
      inputMode: "weight-reps",
      showWeightColumn: true,
      primaryLabel: "Reps",
      primaryUnit: "",
    });
  });

  it("maps coach override / bank default ['interval'] to Interval without Weight", () => {
    const result = resolveAthleteDisplayColumns(makeItem({}), weightedExercise, ["interval"]);
    assert.deepEqual(result, {
      inputMode: "interval",
      showWeightColumn: false,
      primaryLabel: "Interval",
      primaryUnit: "s",
    });
  });

  it("falls back to Interval when MP exercise has interval > 0 and workSeconds === 0 with no explicit attributes or weight", () => {
    const result = resolveAthleteDisplayColumns(
      makeItem({ exercise: "World's Greatest Stretch" }),
      null,
      null,
    );
    assert.deepEqual(result, {
      inputMode: "interval",
      showWeightColumn: false,
      primaryLabel: "Interval",
      primaryUnit: "s",
    });
  });
});
