import {describe, expect, it} from 'vitest';
import {SUBTITLE_SYNC_FIT_THRESHOLDS} from '@repo/subtitle-core/sync/check-sync-fit.js';
import {
  decideHelperTierShip,
  formatHelperTierShips,
  judgeHelperJobs,
  listConsensusDomainVideos,
  pickDownloadCap,
  pickShippedCorroboratorMin,
} from '../../src/sync/helper-tier-decisions.js';
import {buildTruthPairs, toSpokenCues} from './helpers/sync-cues.js';

const toJudgedJob = ({
  isSynced = true,
  isWrong = false,
  hasEngineFailed = false,
}) => ({
  isSynced,
  isWrong,
  hasEngineFailed,
  engineErrorMessage: hasEngineFailed ? 'The engine timed out.' : null,
});

const repeatJob = (jobCount, jobFields) =>
  Array.from({length: jobCount}, () => toJudgedJob(jobFields));

const listJudgedJobs = ({
  goodCount,
  confidentWrongCount,
  unsyncedCount = 0,
}) => [
  ...repeatJob(goodCount, {}),
  ...repeatJob(confidentWrongCount, {isWrong: true}),
  ...repeatJob(unsyncedCount, {isSynced: false}),
];

describe('decideHelperTierShip', () => {
  it('ships at a confident-wrong share of 0.02 exactly and refuses 0.021', () => {
    const shippedDecision = decideHelperTierShip({
      tierJobsAll: listJudgedJobs({goodCount: 49, confidentWrongCount: 1}),
      tierJobsPassedAudit: [],
    });
    expect(shippedDecision.isShipped).toBe(true);
    expect(shippedDecision.allColumn).toEqual({
      jobCount: 50,
      syncedCount: 50,
      confidentWrongCount: 1,
      addedCount: 49,
    });
    expect(
      decideHelperTierShip({
        tierJobsAll: listJudgedJobs({goodCount: 979, confidentWrongCount: 21}),
        tierJobsPassedAudit: [],
      }).isShipped,
    ).toBe(false);
  });

  it('refuses a tier that adds no result', () => {
    const decision = decideHelperTierShip({
      tierJobsAll: listJudgedJobs({
        goodCount: 0,
        confidentWrongCount: 0,
        unsyncedCount: 3,
      }),
      tierJobsPassedAudit: [],
    });
    expect(decision.allColumn.addedCount).toBe(0);
    expect(decision.isShipped).toBe(false);
    expect(formatHelperTierShips(decision)).toBe('no');
  });

  it('ignores a passed-audit column without a synced verdict', () => {
    const decision = decideHelperTierShip({
      tierJobsAll: listJudgedJobs({goodCount: 2, confidentWrongCount: 0}),
      tierJobsPassedAudit: listJudgedJobs({
        goodCount: 0,
        confidentWrongCount: 0,
        unsyncedCount: 2,
      }),
    });
    expect(decision.passedAuditColumn.syncedCount).toBe(0);
    expect(decision.isShipped).toBe(true);
    expect(formatHelperTierShips(decision)).toBe('yes');
  });

  it('refuses a tier whose passed-audit column fails', () => {
    const passedAuditJobs = listJudgedJobs({
      goodCount: 1,
      confidentWrongCount: 1,
    });
    const decision = decideHelperTierShip({
      tierJobsAll: [
        ...listJudgedJobs({goodCount: 98, confidentWrongCount: 0}),
        ...passedAuditJobs,
      ],
      tierJobsPassedAudit: passedAuditJobs,
    });
    expect(decision.allColumn.confidentWrongCount).toBe(1);
    expect(decision.isShipped).toBe(false);
  });

  it('prints not scored when every job failed in the engine', () => {
    const decision = decideHelperTierShip({
      tierJobsAll: repeatJob(2, {isSynced: false, hasEngineFailed: true}),
      tierJobsPassedAudit: [],
    });
    expect(decision).toMatchObject({
      isShipped: false,
      isScored: false,
      engineFailureCount: 2,
      firstEngineErrorMessage: 'The engine timed out.',
    });
    expect(formatHelperTierShips(decision)).toBe(
      'not scored: The engine timed out.',
    );
  });

  it('prints no jobs for a tier without jobs and does not ship it', () => {
    const decision = decideHelperTierShip({
      tierJobsAll: [],
      tierJobsPassedAudit: [],
    });
    expect(decision).toMatchObject({isShipped: false, hasJobs: false});
    expect(formatHelperTierShips(decision)).toBe('no jobs');
  });
});

describe('pickShippedCorroboratorMin', () => {
  it('picks the smallest passing minimum', () => {
    expect(
      pickShippedCorroboratorMin([
        {corroboratorMin: 1, decision: {isShipped: false}},
        {corroboratorMin: 2, decision: {isShipped: true}},
        {corroboratorMin: 3, decision: {isShipped: true}},
      ]),
    ).toBe(2);
    expect(
      pickShippedCorroboratorMin([
        {corroboratorMin: 1, decision: {isShipped: false}},
      ]),
    ).toBeNull();
  });
});

describe('pickDownloadCap', () => {
  it('picks the smallest cap whose decisions equal those at 10 files', () => {
    const fullDecisions = {
      isExactNameShipped: true,
      consensusCorroboratorMin: 2,
    };
    const fullCapRun = {helperFileCap: 10, shipDecisions: fullDecisions};
    expect(
      pickDownloadCap([
        {
          helperFileCap: 3,
          shipDecisions: {...fullDecisions, consensusCorroboratorMin: null},
        },
        {helperFileCap: 5, shipDecisions: {...fullDecisions}},
        fullCapRun,
      ]),
    ).toEqual({downloadCap: 5, fullCapRun});
    expect(
      pickDownloadCap([
        {
          helperFileCap: 3,
          shipDecisions: {...fullDecisions, isExactNameShipped: false},
        },
        fullCapRun,
      ]).downloadCap,
    ).toBe(10);
  });
});

describe('judgeHelperJobs', () => {
  const spokenCues = toSpokenCues(buildTruthPairs(80));
  const toSyncJob = (referenceLanguageCode, candidateLanguageCode) => ({
    hasEngineFailed: false,
    retimedCues: spokenCues,
    reference: {
      referenceCues: spokenCues,
      hasReferenceText: true,
      referenceLanguageCode,
    },
    jobCandidate: {languageCode: candidateLanguageCode},
  });
  const unreachableThresholds = {
    ...SUBTITLE_SYNC_FIT_THRESHOLDS,
    coverage: 1.01,
  };

  it('judges a cross-language pair with the accepted set and a same-language pair with the shipped set', () => {
    const [crossLanguageJob, sameLanguageJob] = judgeHelperJobs(
      [toSyncJob('eng', 'tur'), toSyncJob('tur', 'tur')],
      unreachableThresholds,
    );
    expect(crossLanguageJob).toMatchObject({
      isSynced: false,
      failedGates: ['coverage'],
    });
    expect(sameLanguageJob).toMatchObject({isSynced: true, failedGates: []});
    expect(judgeHelperJobs([toSyncJob('eng', 'tur')], null)[0].isSynced).toBe(
      true,
    );
  });

  it('leaves an engine failure unsynced with no failed gate', () => {
    expect(
      judgeHelperJobs(
        [{...toSyncJob('tur', 'tur'), hasEngineFailed: true}],
        null,
      ),
    ).toMatchObject([{isSynced: false, failedGates: []}]);
  });
});

describe('listConsensusDomainVideos', () => {
  const videos = [{videoCode: 'V01'}, {videoCode: 'V02'}];

  it('leaves out exact-name videos only when exact name ships', () => {
    const exactNameVideoCodes = new Set(['V01']);
    expect(
      listConsensusDomainVideos({
        videos,
        exactNameVideoCodes,
        isExactNameShipped: true,
      }),
    ).toEqual([{videoCode: 'V02'}]);
    expect(
      listConsensusDomainVideos({
        videos,
        exactNameVideoCodes,
        isExactNameShipped: false,
      }),
    ).toEqual(videos);
  });
});
