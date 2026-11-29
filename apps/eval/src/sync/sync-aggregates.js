import {median, quantile} from '@repo/subtitle-core/sync/cue-stats.js';
import {
  countMatching,
  divideOrNull,
  normalizeScore,
  summarizeDefinedMean,
} from '../metrics/metric-math.js';
import {readConfidentWrongShare} from './sync-decisions.js';
import {readFirstEngineError} from './run-sync-job.js';
import {P90_SHARE, summarizeLineErrors} from './score-retimed.js';

export const SYNC_RUN_METRIC_FIELDS = Object.freeze([
  'within350Share',
  'within150Share',
  'medianErrorMs',
  'p90ErrorMs',
  'over1sShare',
  'wrongRate',
  'confidentWrongCount',
  'confidentWrongShare',
  'syncedCount',
  'passedAuditWithin350Share',
  'degradedFitCount',
]);

const normalizeOrNull = metricValue =>
  metricValue === null ? null : normalizeScore(metricValue);

export const summarizeSyncJobs = syncJobs => {
  const counts = {
    jobCount: syncJobs.length,
    wrongCount: countMatching(syncJobs, syncJob => syncJob.isWrong),
    syncedCount: countMatching(syncJobs, syncJob => syncJob.isSynced),
    confidentWrongCount: countMatching(
      syncJobs,
      syncJob => syncJob.isSynced && syncJob.isWrong,
    ),
    engineFailureCount: countMatching(
      syncJobs,
      syncJob => syncJob.hasEngineFailed,
    ),
  };
  const lineErrors = summarizeLineErrors(
    syncJobs.flatMap(syncJob => syncJob.matches),
  );
  return {
    ...counts,
    matchedLineCount: lineErrors.matchedLineCount,
    within350Share: normalizeOrNull(lineErrors.within350Share),
    within150Share: normalizeOrNull(lineErrors.within150Share),
    medianErrorMs: normalizeOrNull(lineErrors.medianErrorMs),
    p90ErrorMs: normalizeOrNull(lineErrors.p90ErrorMs),
    over1sShare: normalizeOrNull(lineErrors.over1sShare),
    wrongRate: normalizeOrNull(
      divideOrNull(counts.wrongCount, counts.jobCount),
    ),
    confidentWrongShare: normalizeOrNull(readConfidentWrongShare(counts)),
    firstEngineErrorMessage: readFirstEngineError(syncJobs),
  };
};

const DEGRADED_FIT_DROP_MIN = 0.02;

const readRetimedWithin350Share = syncJob =>
  summarizeLineErrors(syncJob.matches).within350Share;

const hasDefinedFitShares = syncJob =>
  syncJob.originalWithin350Share !== null &&
  readRetimedWithin350Share(syncJob) !== null;

export const isDegradedFit = syncJob =>
  hasDefinedFitShares(syncJob) &&
  normalizeScore(
    syncJob.originalWithin350Share - readRetimedWithin350Share(syncJob),
  ) > DEGRADED_FIT_DROP_MIN;

export const summarizeDegradedFits = fitsJobs => {
  const definedFitsJobs = fitsJobs.filter(hasDefinedFitShares);
  return {
    fitsJobCount: definedFitsJobs.length,
    degradedFitCount: countMatching(definedFitsJobs, isDegradedFit),
  };
};

export const summarizeRuns = runSummaries => {
  const fieldMeans = Object.fromEntries(
    SYNC_RUN_METRIC_FIELDS.map(fieldName => [
      fieldName,
      normalizeOrNull(
        summarizeDefinedMean(
          runSummaries.map(runSummary => runSummary[fieldName]),
        ).value,
      ),
    ]),
  );
  const primaryValues = runSummaries
    .map(runSummary => runSummary.within350Share)
    .filter(primaryValue => primaryValue !== null);
  return {
    ...runSummaries[0],
    ...fieldMeans,
    runSpread:
      primaryValues.length === 0
        ? null
        : normalizeScore(
            Math.max(...primaryValues) - Math.min(...primaryValues),
          ),
  };
};

export const summarizeJobTimes = syncJobs => {
  const elapsedValues = syncJobs.map(syncJob => syncJob.elapsedMs);
  return {
    medianJobMs: normalizeOrNull(median(elapsedValues)),
    p90JobMs: normalizeOrNull(quantile(elapsedValues, P90_SHARE)),
  };
};
