import {isEqual, maxBy, minBy} from 'es-toolkit';
import {countMatching} from '../metrics/metric-math.js';
import {pickPairThresholds} from './helper-references.js';
import {checkSyncJobFit} from './run-sync-job.js';
import {
  countVerdicts,
  isGoodSyncResult,
  isTierShipped,
} from './sync-decisions.js';
import {
  hasEveryJobFailed,
  summarizeEngineFailures,
} from './sync-run-failures.js';

export const summarizeHelperColumn = judgedJobs => ({
  ...countVerdicts(judgedJobs),
  addedCount: countMatching(judgedJobs, isGoodSyncResult),
});

const isColumnPassing = helperColumn =>
  helperColumn.syncedCount === 0 || isTierShipped(helperColumn);

export const decideHelperTierShip = ({tierJobsAll, tierJobsPassedAudit}) => {
  const allColumn = summarizeHelperColumn(tierJobsAll);
  const passedAuditColumn = summarizeHelperColumn(tierJobsPassedAudit);
  const hasJobs = tierJobsAll.length > 0;
  const isScored = hasJobs && !hasEveryJobFailed(tierJobsAll);
  return {
    isShipped:
      isScored &&
      isTierShipped(allColumn) &&
      isColumnPassing(passedAuditColumn),
    hasJobs,
    isScored,
    allColumn,
    passedAuditColumn,
    ...summarizeEngineFailures(tierJobsAll),
  };
};

export const formatHelperTierShips = tierDecision => {
  if (!tierDecision.hasJobs) {
    return 'no jobs';
  }
  if (!tierDecision.isScored) {
    return `not scored: ${tierDecision.firstEngineErrorMessage}`;
  }
  return tierDecision.isShipped ? 'yes' : 'no';
};

export const pickShippedCorroboratorMin = consensusTiers =>
  minBy(
    consensusTiers.filter(({decision}) => decision.isShipped),
    ({corroboratorMin}) => corroboratorMin,
  )?.corroboratorMin ?? null;

export const pickDownloadCap = capRuns => {
  const fullCapRun = maxBy(capRuns, ({helperFileCap}) => helperFileCap);
  return {
    downloadCap: minBy(
      capRuns.filter(({shipDecisions}) =>
        isEqual(shipDecisions, fullCapRun.shipDecisions),
      ),
      ({helperFileCap}) => helperFileCap,
    ).helperFileCap,
    fullCapRun,
  };
};

export const judgeHelperJobs = (syncJobs, crossLanguageThresholds) =>
  syncJobs.map(syncJob => {
    const syncFit = checkSyncJobFit({
      syncJob,
      thresholds: pickPairThresholds({
        reference: syncJob.reference,
        jobCandidate: syncJob.jobCandidate,
        crossLanguageThresholds,
      }),
    });
    return {
      ...syncJob,
      isSynced: syncFit?.isSynced ?? false,
      failedGates: syncFit?.failedGates ?? [],
    };
  });

export const listConsensusDomainVideos = ({
  videos,
  exactNameVideoCodes,
  isExactNameShipped,
}) =>
  isExactNameShipped
    ? videos.filter(video => !exactNameVideoCodes.has(video.videoCode))
    : videos;
