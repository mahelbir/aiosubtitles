import {performance} from 'node:perf_hooks';
import {
  checkSyncFit,
  SUBTITLE_SYNC_FIT_THRESHOLDS,
} from '@repo/subtitle-core/sync/check-sync-fit.js';
import {
  applyTimingMap,
  IDENTITY_TIMING_MAP,
} from '@repo/subtitle-core/sync/timing-map.js';
import {scoreRetimedCues, summarizeLineErrors} from './score-retimed.js';

export const SYNC_JOB_TIMEOUT_MS = 60_000;

export class SyncRunError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'SyncRunError';
  }
}

const runEngine = async ({engine, jobCandidate, reference}) => {
  const startedAt = performance.now();
  try {
    const timingMap = await engine({
      candidateCues: jobCandidate.cues,
      referenceCues: reference.referenceCues,
      hasReferenceText: reference.hasReferenceText,
      signal: AbortSignal.timeout(SYNC_JOB_TIMEOUT_MS),
    });
    return {
      timingMap,
      hasEngineFailed: false,
      engineErrorMessage: null,
      elapsedMs: performance.now() - startedAt,
    };
  } catch (error) {
    return {
      timingMap: IDENTITY_TIMING_MAP,
      hasEngineFailed: true,
      engineErrorMessage:
        error instanceof Error ? error.message : String(error),
      elapsedMs: performance.now() - startedAt,
    };
  }
};

export const readFirstEngineError = syncJobs =>
  syncJobs.find(syncJob => syncJob.hasEngineFailed)?.engineErrorMessage ?? null;

export const assertSyncRunScored = syncJobs => {
  if (
    syncJobs.length > 0 &&
    syncJobs.every(syncJob => syncJob.hasEngineFailed)
  ) {
    throw new SyncRunError(
      `Every sync job failed, so nothing is scored (first failure: ${readFirstEngineError(syncJobs)}).`,
    );
  }
};

export const judgeSyncJob = ({syncJob, thresholds}) =>
  !syncJob.hasEngineFailed &&
  checkSyncFit({
    correctedCues: syncJob.retimedCues,
    referenceCues: syncJob.reference.referenceCues,
    hasReferenceText: syncJob.reference.hasReferenceText,
    thresholds,
  }).isSynced;

export const runSyncJob = async ({engine, video, jobCandidate, reference}) => {
  const {timingMap, hasEngineFailed, engineErrorMessage, elapsedMs} =
    await runEngine({
      engine,
      jobCandidate,
      reference,
    });
  const retimedCues = applyTimingMap(jobCandidate.cues, timingMap);
  const {matches, isWrong} = scoreRetimedCues({
    retimedCues,
    truthCues: video.truthCues,
  });
  const syncJob = {
    videoCode: video.videoCode,
    truthAuditStatus: video.truthAuditStatus,
    candidateId: jobCandidate.candidateId,
    expectedClass: jobCandidate.expectedClass,
    reference,
    retimedCues,
    hasEngineFailed,
    engineErrorMessage,
    elapsedMs,
    matches,
    isWrong,
  };
  return {
    ...syncJob,
    isSynced: judgeSyncJob({syncJob, thresholds: SUBTITLE_SYNC_FIT_THRESHOLDS}),
  };
};

export const readOriginalWithin350Share = ({video, jobCandidate}) =>
  summarizeLineErrors(
    scoreRetimedCues({
      retimedCues: jobCandidate.cues,
      truthCues: video.truthCues,
    }).matches,
  ).within350Share;
