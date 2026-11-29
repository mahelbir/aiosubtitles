import {describe, expect, it} from 'vitest';
import {alignCuesEngine} from '@repo/subtitle-core/sync/align-cues.js';
import {runSyncJob} from '../../src/sync/run-sync-job.js';
import {toTruthReference} from '../../src/sync/sync-references.js';
import {toTruthCues} from '../../src/sync/score-retimed.js';
import {buildTruthPairs, shiftCues, toSpokenCues} from './helpers/sync-cues.js';

const TRUTH_PAIRS = buildTruthPairs(80);

const video = {
  videoCode: 'V90',
  truthAuditStatus: 'passed',
  truthCues: toTruthCues(TRUTH_PAIRS),
};

const jobCandidate = {
  candidateId: 'V90/c3',
  expectedClass: 'constant',
  cues: shiftCues(toSpokenCues(TRUTH_PAIRS), 2000),
};

describe('runSyncJob', () => {
  it('re-times a shifted candidate against the truth timeline', async () => {
    const syncJob = await runSyncJob({
      engine: alignCuesEngine,
      video,
      jobCandidate,
      reference: toTruthReference(video),
    });
    expect(syncJob.hasEngineFailed).toBe(false);
    expect(syncJob.isWrong).toBe(false);
    expect(syncJob.retimedCues[0].startMs).toBe(TRUTH_PAIRS[0][0]);
  });

  it('keeps the cues and gives an unsynced verdict when the engine throws', async () => {
    const syncJob = await runSyncJob({
      engine: async () => {
        throw new Error('The engine failed.');
      },
      video,
      jobCandidate,
      reference: toTruthReference(video),
    });
    expect(syncJob).toMatchObject({
      hasEngineFailed: true,
      engineErrorMessage: 'The engine failed.',
      isSynced: false,
      isWrong: true,
    });
    expect(syncJob.retimedCues).toEqual(jobCandidate.cues);
  });
});
