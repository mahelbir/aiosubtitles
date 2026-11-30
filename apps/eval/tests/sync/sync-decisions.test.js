import {describe, expect, it} from 'vitest';
import {SUBTITLE_SYNC_FIT_THRESHOLDS} from '@repo/subtitle-core/sync/check-sync-fit.js';
import {SUBLOCK_SYNC_FIT_THRESHOLDS} from '../../src/constants/sublock-sync-fit-thresholds.js';
import {
  isTierShipped,
  pickAcceptedThresholdSet,
  pickShippedTierThreeMin,
  pickSyncEngine,
  summarizeTier,
  SYNC_FIT_THRESHOLD_GRID,
  toSyncJobKey,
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

describe('SUBLOCK_SYNC_FIT_THRESHOLDS', () => {
  it('holds the SubLock threshold set', () => {
    expect(SUBLOCK_SYNC_FIT_THRESHOLDS).toStrictEqual({
      dialogueLength: {lineCount: 20, durationMs: 60_000},
      activityFinal: 0.78,
      peakMargin: 0.02,
      coverage: 0.84,
      meanGroupCost: 2.35,
      slices: {
        sliceCount: 6,
        coverage: 0.72,
        cost: 1.35,
        medianResidualMs: 750,
      },
      residualP90Ms: 500,
    });
  });

  it('shares no nested object with the shipped set', () => {
    expect(SUBLOCK_SYNC_FIT_THRESHOLDS.slices).not.toBe(
      SUBTITLE_SYNC_FIT_THRESHOLDS.slices,
    );
    expect(SUBLOCK_SYNC_FIT_THRESHOLDS.dialogueLength).not.toBe(
      SUBTITLE_SYNC_FIT_THRESHOLDS.dialogueLength,
    );
  });
});

describe('SYNC_FIT_THRESHOLD_GRID', () => {
  it('holds 27 sets around SubLock set, SubLock set among them', () => {
    expect(SYNC_FIT_THRESHOLD_GRID).toHaveLength(27);
    const sublockSets = SYNC_FIT_THRESHOLD_GRID.filter(
      ({changedFieldCount}) => changedFieldCount === 0,
    );
    expect(sublockSets).toHaveLength(1);
    expect(sublockSets[0].thresholds).toEqual(SUBLOCK_SYNC_FIT_THRESHOLDS);
  });

  it('changes only coverage, mean group cost and residual p90', () => {
    for (const {thresholds} of SYNC_FIT_THRESHOLD_GRID) {
      expect({
        ...thresholds,
        coverage: 0,
        meanGroupCost: 0,
        residualP90Ms: 0,
      }).toEqual({
        ...SUBLOCK_SYNC_FIT_THRESHOLDS,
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
  const toSetResult = (setName, fields, thresholdFields = {}) => ({
    setName,
    changedFieldCount: 1,
    jobCount: 100,
    syncedCount: 50,
    confidentWrongCount: 0,
    thresholds: {...SUBLOCK_SYNC_FIT_THRESHOLDS, ...thresholdFields},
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

  it('breaks equal synced counts by the lower confident-wrong count', () => {
    expect(
      pickAcceptedThresholdSet([
        toSetResult('a', {confidentWrongCount: 1}, {coverage: 0.88}),
        toSetResult('b', {}, {coverage: 0.8}),
      ])?.setName,
    ).toBe('b');
  });

  it('breaks a remaining tie by the higher coverage', () => {
    expect(
      pickAcceptedThresholdSet([
        toSetResult('a', {changedFieldCount: 0}, {coverage: 0.84}),
        toSetResult('b', {}, {coverage: 0.88, meanGroupCost: 2.7}),
      ])?.setName,
    ).toBe('b');
  });

  it('breaks equal coverage by the lower mean group cost, then the lower residual p90', () => {
    expect(
      pickAcceptedThresholdSet([
        toSetResult('a', {}, {meanGroupCost: 2.35, residualP90Ms: 350}),
        toSetResult('b', {}, {meanGroupCost: 2.0, residualP90Ms: 750}),
        toSetResult('c', {}, {meanGroupCost: 2.0, residualP90Ms: 500}),
      ])?.setName,
    ).toBe('c');
  });

  it('accepts no set without a synced verdict', () => {
    expect(
      pickAcceptedThresholdSet([toSetResult('a', {syncedCount: 0})]),
    ).toBeNull();
  });
});

describe('summarizeTier', () => {
  const toJudgedJob = (candidateId, fields) => ({
    videoCode: 'V90',
    candidateId,
    isSynced: true,
    isWrong: false,
    ...fields,
  });

  it('counts a good tier result that tier 1 did not give as added', () => {
    expect(
      summarizeTier({
        tierName: 'tier-2',
        judgedJobs: [
          toJudgedJob('V90/c1'),
          toJudgedJob('V90/c2'),
          toJudgedJob('V90/c3', {isWrong: true}),
          toJudgedJob('V90/c4', {isSynced: false}),
        ],
        tierOneGoodKeys: new Set([toSyncJobKey(toJudgedJob('V90/c1'))]),
      }),
    ).toEqual({
      tierName: 'tier-2',
      jobCount: 4,
      syncedCount: 3,
      confidentWrongCount: 1,
      addedCount: 1,
      engineFailureCount: 0,
      firstEngineErrorMessage: null,
      isScored: true,
      isShipped: false,
    });
  });

  it('marks a tier whose every job failed as not scored and never ships it', () => {
    expect(
      summarizeTier({
        tierName: 'tier-3 (min 4)',
        judgedJobs: [
          toJudgedJob('V90/c2', {
            isSynced: false,
            hasEngineFailed: true,
            engineErrorMessage: 'The alass sync engine timed out.',
          }),
        ],
        tierOneGoodKeys: new Set(),
      }),
    ).toMatchObject({
      isScored: false,
      isShipped: false,
      engineFailureCount: 1,
      firstEngineErrorMessage: 'The alass sync engine timed out.',
    });
  });

  it('ships a tier that adds results within 2 % confident-wrong', () => {
    expect(
      summarizeTier({
        tierName: 'tier-2',
        judgedJobs: [toJudgedJob('V90/c2')],
        tierOneGoodKeys: new Set(),
      }),
    ).toMatchObject({addedCount: 1, isShipped: true});
  });
});

describe('pickShippedTierThreeMin', () => {
  it('ships tier 3 at the smallest measured minimum that passes', () => {
    expect(
      pickShippedTierThreeMin([
        {familySizeMin: 2, isShipped: false},
        {familySizeMin: 3, isShipped: true},
        {familySizeMin: 4, isShipped: true},
      ]),
    ).toBe(3);
  });

  it('gives null when no minimum passes', () => {
    expect(
      pickShippedTierThreeMin([{familySizeMin: 2, isShipped: false}]),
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
