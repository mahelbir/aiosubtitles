import {performance} from 'node:perf_hooks';
import {checkSyncFit} from '@repo/subtitle-core/sync/check-sync-fit.js';
import {
  applyTimingMap,
  IDENTITY_TIMING_MAP,
} from '@repo/subtitle-core/sync/timing-map.js';
import {SUBLOCK_SYNC_FIT_THRESHOLDS} from '../constants/sublock-sync-fit-thresholds.js';
import {scoreRetimedCues, summarizeLineErrors} from './score-retimed.js';

export const SYNC_JOB_TIMEOUT_MS = 60_000;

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

export const checkSyncJobFit = ({syncJob, thresholds}) =>
  syncJob.hasEngineFailed
    ? null
    : checkSyncFit({
        correctedCues: syncJob.retimedCues,
        referenceCues: syncJob.reference.referenceCues,
        hasReferenceText: syncJob.reference.hasReferenceText,
        thresholds,
      });

export const judgeSyncJob = ({syncJob, thresholds}) =>
  checkSyncJobFit({syncJob, thresholds})?.isSynced ?? false;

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
    isSynced: judgeSyncJob({syncJob, thresholds: SUBLOCK_SYNC_FIT_THRESHOLDS}),
  };
};

export const readOriginalWithin350Share = ({video, jobCandidate}) =>
  summarizeLineErrors(
    scoreRetimedCues({
      retimedCues: jobCandidate.cues,
      truthCues: video.truthCues,
    }).matches,
  ).within350Share;
