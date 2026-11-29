import {countMatching} from '../metrics/metric-math.js';

const ABSOLUTE_PATH_PATTERN = /(?<![\w.:/])(?:\/[^\s/:'"]+)+/g;
const PATH_PLACEHOLDER = '<path>';

export class SyncRunError extends Error {
  constructor(message, options) {
    super(message, options);
    this.name = 'SyncRunError';
  }
}

export const readFirstEngineError = syncJobs =>
  syncJobs.find(syncJob => syncJob.hasEngineFailed)?.engineErrorMessage ?? null;

export const hasEveryJobFailed = syncJobs =>
  syncJobs.length > 0 && syncJobs.every(syncJob => syncJob.hasEngineFailed);

export const assertSyncRunScored = syncJobs => {
  if (hasEveryJobFailed(syncJobs)) {
    throw new SyncRunError(
      `Every sync job failed, so nothing is scored (first failure: ${readFirstEngineError(syncJobs)}).`,
    );
  }
};

export const summarizeEngineFailures = syncJobs => ({
  engineFailureCount: countMatching(
    syncJobs,
    syncJob => syncJob.hasEngineFailed,
  ),
  firstEngineErrorMessage:
    readFirstEngineError(syncJobs)?.replace(
      ABSOLUTE_PATH_PATTERN,
      PATH_PLACEHOLDER,
    ) ?? null,
});
