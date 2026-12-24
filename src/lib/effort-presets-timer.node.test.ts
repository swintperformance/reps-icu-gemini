import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { STOCK_EXERCISES } from './exercise-library';
import { estimateBlockSeconds, sessionSteps } from './session-timer';
import { calculateWorkload } from './strength-workload-adapter';
import {
  createSavedBlockTemplate,
  instantiateSavedBlock,
  updateBlockItemSet,
  type Athlete,
  type Block,
  type Workout,
} from './training';
import {
  EFFORT_PRESET_OPTIONS,
  applyEffortPresetToBlockItem,
  inferEffortPresetFromItem,
  resolveActiveExerciseAttributes,
  toggleExerciseAttributeInBlock,
} from './workoutBuilderParser';

const athlete: Athlete = {
  id: 'ath-1',
  name: 'Alex',
  initials: 'AL',
  sport: 'Strength',
  dob: '1998-01-01',
  bodyweight: 185,
  unit: 'lb',
  roundingIncrement: 5,
  program: 'Strength',
  maxes: { 'Back Squat': 315 },
  color: 'mint',
};

function makeSampleBlock(partial: Partial<Block> = {}): Block {
  return {
    id: 'blk-preset',
    title: 'TIER 1 STRENGTH BLOCK',
    exercise: 'Back Squat',
    percent: 75,
    effort: 'RE',
    effortMode: 'RE',
    eTier: 1.4,
    mTier: 1.35,
    isUnilateral: false,
    roundInterval: 240,
    sets: [
      { reps: 8, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 75 },
      { reps: 8, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 75 },
      { reps: 8, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0, percent: 75 },
    ],
    ...partial,
  };
}

describe('Effort presets & dynamic exercise attributes', () => {
  it('exposes the 6 exact Effort Level preset options', () => {
    assert.deepEqual(
      EFFORT_PRESET_OPTIONS.map(o => o.label),
      [
        'Max Effort',
        'Dynamic Effort - Heavy',
        'Dynamic Effort - Light',
        'Dynamic Effort - Plyometric',
        'Repetition Effort',
        'Movement Prep (MP)',
      ],
    );
  });

  it('applies each effort preset default attributes and strips load inputs on Movement', () => {
    const start = makeSampleBlock();

    const maxEffort = applyEffortPresetToBlockItem(start, 0, 'max_effort', STOCK_EXERCISES);
    assert.equal(inferEffortPresetFromItem(maxEffort), 'max_effort');
    assert.deepEqual(resolveActiveExerciseAttributes(maxEffort), ['percent', 'reps']);
    assert.equal(maxEffort.effortMode, 'ME');
    assert.equal(maxEffort.sets[0]?.percent, 75);

    const deHeavy = applyEffortPresetToBlockItem(start, 0, 'de_heavy', STOCK_EXERCISES);
    assert.equal(inferEffortPresetFromItem(deHeavy), 'de_heavy');
    assert.deepEqual(resolveActiveExerciseAttributes(deHeavy), ['percent', 'reps', 'interval']);
    assert.equal(deHeavy.deSubType, 'DE_loaded');
    assert.equal(deHeavy.sets[0]?.interval, 60);

    const backFromDeHeavyToMe = applyEffortPresetToBlockItem(deHeavy, 0, 'max_effort', STOCK_EXERCISES);
    assert.deepEqual(resolveActiveExerciseAttributes(backFromDeHeavyToMe), ['percent', 'reps']);
    assert.equal(backFromDeHeavyToMe.sets[0]?.interval, 0);

    const deLight = applyEffortPresetToBlockItem(start, 0, 'de_light', STOCK_EXERCISES);
    assert.equal(inferEffortPresetFromItem(deLight), 'de_light');
    assert.deepEqual(resolveActiveExerciseAttributes(deLight), ['weight', 'reps', 'interval']);
    assert.equal(deLight.deSubType, 'DE_ballistic');
    assert.equal(deLight.percent, null);
    assert.equal(deLight.sets[0]?.percent, undefined);

    const dePlyo = applyEffortPresetToBlockItem(start, 0, 'de_plyo', STOCK_EXERCISES);
    assert.equal(inferEffortPresetFromItem(dePlyo), 'de_plyo');
    assert.deepEqual(resolveActiveExerciseAttributes(dePlyo), ['reps', 'interval']);
    assert.equal(dePlyo.deSubType, 'DE_plyo');
    assert.equal(dePlyo.sets[0]?.weight, null);

    const repEffort = applyEffortPresetToBlockItem(start, 0, 'repetition_effort', STOCK_EXERCISES);
    assert.equal(inferEffortPresetFromItem(repEffort), 'repetition_effort');
    assert.deepEqual(resolveActiveExerciseAttributes(repEffort), ['weight', 'reps', 'interval']);
    assert.equal(repEffort.effortMode, 'RE');

    // Movement Prep (MP) strips %1RM and 1RM-derived weights, defaults to interval-only mode,
    // and produces 0 mechanical stress when unloaded with 0 unknown load warnings
    const movement = applyEffortPresetToBlockItem(start, 0, 'movement', STOCK_EXERCISES);
    assert.equal(inferEffortPresetFromItem(movement), 'movement');
    assert.equal(movement.effortMode, 'MP');
    assert.deepEqual(resolveActiveExerciseAttributes(movement), ['interval']);
    assert.equal(movement.percent, null);
    assert.equal(movement.sets[0]?.percent, undefined);
    assert.equal(movement.sets[0]?.weight, null);
    assert.equal(movement.sets[0]?.workSeconds, 0);
    assert.ok((movement.sets[0]?.intervalSec ?? 0) > 0);
    assert.equal(movement.eTier, 0);

    const movementLoad = calculateWorkload(
      { id: 'w-m', name: 'M', category: 'Strength', blocks: [movement] },
      athlete,
      'planned',
      STOCK_EXERCISES,
    );
    assert.equal(movementLoad.S_mech, 0);
    assert.equal(movementLoad.S_neuro, 0);
    assert.equal(movementLoad.unknownLoads, 0);

    // Switching back from Movement to Max Effort restores strength tiers cleanly
    const backToMe = applyEffortPresetToBlockItem(movement, 0, 'max_effort', STOCK_EXERCISES);
    assert.equal(backToMe.eTier, 1.4);
    const meLoad = calculateWorkload(
      { id: 'w-me', name: 'ME', category: 'Strength', blocks: [backToMe] },
      athlete,
      'planned',
      STOCK_EXERCISES,
    );
    assert.ok(meLoad.S_mech > 0);
  });

  it('toggles individual attributes via +Attr and updates workload calculations cleanly', () => {
    const start = applyEffortPresetToBlockItem(makeSampleBlock(), 0, 'max_effort', STOCK_EXERCISES);
    const withRir = toggleExerciseAttributeInBlock(start, 0, 'rir', true);
    assert.deepEqual(resolveActiveExerciseAttributes(withRir), ['percent', 'reps', 'rir']);

    const harderRir = updateBlockItemSet(withRir, 0, 0, { rir: 0 });
    const easierRir = updateBlockItemSet(withRir, 0, 0, { rir: 4 });
    const loadHarder = calculateWorkload(
      { id: 'w-hard', name: 'H', category: 'Strength', blocks: [harderRir] },
      athlete,
      'planned',
      STOCK_EXERCISES,
    );
    const loadEasier = calculateWorkload(
      { id: 'w-easy', name: 'E', category: 'Strength', blocks: [easierRir] },
      athlete,
      'planned',
      STOCK_EXERCISES,
    );
    assert.ok(loadHarder.S_mech > loadEasier.S_mech || loadHarder.S_neuro > loadEasier.S_neuro);

    const removedRir = toggleExerciseAttributeInBlock(withRir, 0, 'rir', false);
    assert.deepEqual(resolveActiveExerciseAttributes(removedRir), ['percent', 'reps']);
  });
});

describe('Timer precedence: 3-tier (exercise-level > block-level > count-up)', () => {
  it('uses exercise interval when every exercise defines it (without double counting), and falls back to block roundInterval otherwise', () => {
    const blockWithBoth = makeSampleBlock({
      roundInterval: 240,
      sets: [
        { reps: 5, weight: null, weightSource: null, done: false, interval: 90, workSeconds: 0, percent: 75 },
        { reps: 5, weight: null, weightSource: null, done: false, interval: 90, workSeconds: 0, percent: 75 },
        { reps: 5, weight: null, weightSource: null, done: false, interval: 90, workSeconds: 0, percent: 75 },
      ],
    });
    const workout: Workout = { id: 'w-prec', name: 'Day 1', category: 'Strength', blocks: [blockWithBoth] };
    const steps = sessionSteps(workout);
    assert.equal(steps.length, 3);
    assert.equal(steps[0]?.intervalKind, 'exercise');
    assert.equal(steps[0]?.baseSeconds, 90);
    // 3 * 90 = 270s (does NOT add 3 * 240)
    assert.equal(estimateBlockSeconds(blockWithBoth), 270);

    // Clearing exercise interval falls back to Priority 2 block roundInterval (240s)
    const blockExCleared: Block = {
      ...blockWithBoth,
      sets: blockWithBoth.sets.map((s) => ({ ...s, interval: 0 })),
    };
    const fallbackSteps = sessionSteps({ ...workout, blocks: [blockExCleared] });
    assert.equal(fallbackSteps[0]?.intervalKind, 'block');
    assert.equal(fallbackSteps[0]?.baseSeconds, 240);
    assert.equal(estimateBlockSeconds(blockExCleared), 720);
  });

  it('uses exercise interval in multi-exercise blocks when every exercise defines it, and falls back to block roundInterval when partial', () => {
    const circuitAllIntervals: Block = {
      id: 'blk-circ',
      title: 'CIRCUIT',
      exercise: 'Pull-Up',
      percent: null,
      effort: 'RE',
      roundInterval: 180,
      sets: [
        { reps: 8, weight: null, weightSource: null, done: false, interval: 75, workSeconds: 0 },
        { reps: 8, weight: null, weightSource: null, done: false, interval: 75, workSeconds: 0 },
      ],
      subExercises: [
        {
          id: 'sub-1',
          exercise: 'Pallof Press',
          percent: null,
          effort: 'RE',
          sets: [
            { reps: 10, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 0 },
            { reps: 10, weight: null, weightSource: null, done: false, interval: 45, workSeconds: 0 },
          ],
        },
      ],
    };
    // Priority 1 wins (sum (75s + 45s) per round * 2 rounds = 240s)
    assert.equal(estimateBlockSeconds(circuitAllIntervals), 240);

    // Removing interval from sub-exercise falls back to Priority 2 (block roundInterval: 180 * 2 = 360s)
    const circuitPartial: Block = {
      ...circuitAllIntervals,
      subExercises: [
        {
          ...circuitAllIntervals.subExercises![0]!,
          sets: [
            { reps: 10, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
            { reps: 10, weight: null, weightSource: null, done: false, interval: 0, workSeconds: 0 },
          ],
        },
      ],
    };
    assert.equal(estimateBlockSeconds(circuitPartial), 360);
  });

  it('preserves attributes and roundInterval across createSavedBlockTemplate and instantiateSavedBlock', () => {
    const customized = toggleExerciseAttributeInBlock(
      applyEffortPresetToBlockItem(makeSampleBlock(), 0, 'de_heavy', STOCK_EXERCISES),
      0,
      'rir',
      true,
    );
    const saved = createSavedBlockTemplate(customized, 'SPEED SQUAT BLOCK', 'Strength');
    assert.deepEqual(saved.block.attributes, ['percent', 'reps', 'interval', 'rir']);
    assert.equal(saved.block.roundInterval, 240);

    const instantiated = instantiateSavedBlock(saved);
    assert.notEqual(instantiated.id, saved.block.id);
    assert.equal(instantiated.title, 'SPEED SQUAT BLOCK');
    assert.equal(instantiated.roundInterval, 240);
    assert.deepEqual(instantiated.attributes, ['percent', 'reps', 'interval', 'rir']);
  });
});
