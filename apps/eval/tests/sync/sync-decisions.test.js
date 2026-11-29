import {describe, expect, it} from 'vitest';
import {SUBTITLE_SYNC_FIT_THRESHOLDS} from '@repo/subtitle-core/sync/check-sync-fit.js';
import {
  isTierShipped,
  pickAcceptedThresholdSet,
  pickSyncEngine,
  SYNC_FIT_THRESHOLD_GRID,
} from '../../src/sync/sync-decisions.js';

const toEngineSummary = (engineName, fields) => ({
  engineName,
  primaryScore: 0.8,
  runSpread: 0,
  over1sShare: 0.1,
  confidentWrongCount: 0,
  medianJobMs: 100,
  ...fields,
});

describe('pickSyncEngine', () => {
  it('picks the highest primary score when the gap is 2 points or more', () => {
    expect(
      pickSyncEngine([
        toEngineSummary('own-split', {primaryScore: 0.8}),
        toEngineSummary('alass', {primaryScore: 0.82, over1sShare: 0.5}),
      ]).winnerEngineName,
    ).toBe('alass');
  });

  it('breaks a gap below 2 points by the lower over-1 s share', () => {
    expect(
      pickSyncEngine([
        toEngineSummary('own-split', {primaryScore: 0.8, over1sShare: 0.05}),
        toEngineSummary('alass', {primaryScore: 0.819, over1sShare: 0.06}),
      ]).winnerEngineName,
    ).toBe('own-split');
  });

  it('widens the tie band to the larger run spread', () => {
    expect(
      pickSyncEngine([
        toEngineSummary('own-split', {primaryScore: 0.8, over1sShare: 0.05}),
        toEngineSummary('lapse', {
          primaryScore: 0.84,
          runSpread: 0.05,
          over1sShare: 0.06,
        }),
      ]).winnerEngineName,
    ).toBe('own-split');
  });

  it('breaks a tie on over-1 s by confident-wrong, then by speed', () => {
    expect(
      pickSyncEngine([
        toEngineSummary('own-split', {confidentWrongCount: 2}),
        toEngineSummary('alass', {confidentWrongCount: 1, medianJobMs: 900}),
        toEngineSummary('lapse', {confidentWrongCount: 1, medianJobMs: 300}),
      ]).winnerEngineName,
    ).toBe('lapse');
  });

  it('names no winner for no summary', () => {
    expect(pickSyncEngine([]).winnerEngineName).toBeNull();
  });
});

describe('SYNC_FIT_THRESHOLD_GRID', () => {
  it('holds 27 sets around SubLock set, SubLock set among them', () => {
    expect(SYNC_FIT_THRESHOLD_GRID).toHaveLength(27);
    const sublockSets = SYNC_FIT_THRESHOLD_GRID.filter(
      ({changedFieldCount}) => changedFieldCount === 0,
    );
    expect(sublockSets).toHaveLength(1);
    expect(sublockSets[0].thresholds).toEqual(SUBTITLE_SYNC_FIT_THRESHOLDS);
  });

  it('changes only coverage, mean group cost and residual p90', () => {
    for (const {thresholds} of SYNC_FIT_THRESHOLD_GRID) {
      expect({
        ...thresholds,
        coverage: 0,
        meanGroupCost: 0,
        residualP90Ms: 0,
      }).toEqual({
        ...SUBTITLE_SYNC_FIT_THRESHOLDS,
        coverage: 0,
        meanGroupCost: 0,
        residualP90Ms: 0,
      });
    }
    expect(
      new Set(
        SYNC_FIT_THRESHOLD_GRID.map(({thresholds}) => thresholds.coverage),
      ),
    ).toEqual(new Set([0.8, 0.84, 0.88]));
  });
});

describe('pickAcceptedThresholdSet', () => {
  const toSetResult = (setName, fields) => ({
    setName,
    changedFieldCount: 1,
    jobCount: 100,
    syncedCount: 50,
    confidentWrongCount: 0,
    ...fields,
  });

  it('accepts the set with the most synced results under 2 % confident-wrong', () => {
    expect(
      pickAcceptedThresholdSet([
        toSetResult('a', {syncedCount: 60, confidentWrongCount: 2}),
        toSetResult('b', {syncedCount: 50, confidentWrongCount: 1}),
        toSetResult('c', {syncedCount: 40, confidentWrongCount: 0}),
      ])?.setName,
    ).toBe('b');
  });

  it('breaks equal synced counts by confident-wrong, then by fewer changed fields', () => {
    expect(
      pickAcceptedThresholdSet([
        toSetResult('a', {confidentWrongCount: 1}),
        toSetResult('b', {changedFieldCount: 2}),
        toSetResult('c', {changedFieldCount: 0}),
      ])?.setName,
    ).toBe('c');
  });

  it('accepts no set without a synced verdict', () => {
    expect(
      pickAcceptedThresholdSet([toSetResult('a', {syncedCount: 0})]),
    ).toBeNull();
  });
});

describe('isTierShipped', () => {
  it('ships a tier at 2 % confident-wrong that adds a result', () => {
    expect(
      isTierShipped({syncedCount: 50, confidentWrongCount: 1, addedCount: 1}),
    ).toBe(true);
  });

  it('keeps a tier that adds nothing over tier 1', () => {
    expect(
      isTierShipped({syncedCount: 50, confidentWrongCount: 0, addedCount: 0}),
    ).toBe(false);
  });

  it('keeps a tier over 2 % confident-wrong', () => {
    expect(
      isTierShipped({syncedCount: 40, confidentWrongCount: 1, addedCount: 5}),
    ).toBe(false);
  });
});
