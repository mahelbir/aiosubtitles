import {minBy, orderBy} from 'es-toolkit';
import {SUBTITLE_SYNC_FIT_THRESHOLDS} from '@repo/subtitle-core/sync/check-sync-fit.js';
import {
  countMatching,
  divideOrNull,
  normalizeScore,
} from '../metrics/metric-math.js';
import {
  hasEveryJobFailed,
  summarizeEngineFailures,
} from './sync-run-failures.js';

export const CONFIDENT_WRONG_SHARE_MAX = 0.02;
export const ENGINE_TIE_GAP_MIN = 0.02;

const THRESHOLD_GRID_AXES = [
  {fieldName: 'coverage', fieldValues: [0.8, 0.84, 0.88]},
  {fieldName: 'meanGroupCost', fieldValues: [2.0, 2.35, 2.7]},
  {fieldName: 'residualP90Ms', fieldValues: [350, 500, 750]},
];

const toSetName = thresholds =>
  `coverage ${thresholds.coverage}, cost ${thresholds.meanGroupCost}, p90 ${thresholds.residualP90Ms} ms`;

const expandGrid = (axes, thresholds) => {
  if (axes.length === 0) {
    return [thresholds];
  }
  const [{fieldName, fieldValues}, ...otherAxes] = axes;
  return fieldValues.flatMap(fieldValue =>
    expandGrid(otherAxes, {...thresholds, [fieldName]: fieldValue}),
  );
};

export const SYNC_FIT_THRESHOLD_GRID = Object.freeze(
  expandGrid(THRESHOLD_GRID_AXES, SUBTITLE_SYNC_FIT_THRESHOLDS).map(
    (thresholds, gridIndex) => ({
      setName: toSetName(thresholds),
      gridIndex,
      changedFieldCount: THRESHOLD_GRID_AXES.filter(
        ({fieldName}) =>
          thresholds[fieldName] !== SUBTITLE_SYNC_FIT_THRESHOLDS[fieldName],
      ).length,
      thresholds,
    }),
  ),
);

export const readConfidentWrongShare = ({syncedCount, confidentWrongCount}) =>
  divideOrNull(confidentWrongCount, syncedCount);

const isConfidentWrongAccepted = setResult => {
  const confidentWrongShare = readConfidentWrongShare(setResult);
  return (
    confidentWrongShare !== null &&
    normalizeScore(confidentWrongShare) <= CONFIDENT_WRONG_SHARE_MAX
  );
};

export const pickAcceptedThresholdSet = setResults =>
  orderBy(
    setResults.filter(isConfidentWrongAccepted),
    [
      'syncedCount',
      'confidentWrongCount',
      ({thresholds}) => thresholds.coverage,
      ({thresholds}) => thresholds.meanGroupCost,
      ({thresholds}) => thresholds.residualP90Ms,
    ],
    ['desc', 'asc', 'desc', 'asc', 'asc'],
  )[0] ?? null;

export const isTierShipped = tierResult =>
  isConfidentWrongAccepted(tierResult) && tierResult.addedCount > 0;

export const toSyncJobKey = ({videoCode, candidateId}) =>
  `${videoCode}|${candidateId}`;

export const isGoodSyncResult = ({isSynced, isWrong}) => isSynced && !isWrong;

export const countVerdicts = judgedJobs => ({
  jobCount: judgedJobs.length,
  syncedCount: countMatching(judgedJobs, ({isSynced}) => isSynced),
  confidentWrongCount: countMatching(
    judgedJobs,
    ({isSynced, isWrong}) => isSynced && isWrong,
  ),
});

export const summarizeTier = ({tierName, judgedJobs, tierOneGoodKeys}) => {
  const tierResult = {
    tierName,
    ...countVerdicts(judgedJobs),
    addedCount: countMatching(
      judgedJobs,
      judgedJob =>
        isGoodSyncResult(judgedJob) &&
        !tierOneGoodKeys.has(toSyncJobKey(judgedJob)),
    ),
    ...summarizeEngineFailures(judgedJobs),
    isScored: !hasEveryJobFailed(judgedJobs),
  };
  return {
    ...tierResult,
    isShipped: tierResult.isScored && isTierShipped(tierResult),
  };
};

export const pickShippedTierThreeMin = tierThreeResults =>
  minBy(
    tierThreeResults.filter(({isShipped}) => isShipped),
    ({familySizeMin}) => familySizeMin,
  )?.familySizeMin ?? null;

const isEngineTied = (leader, challenger) =>
  normalizeScore(leader.primaryScore - challenger.primaryScore) <
  Math.max(ENGINE_TIE_GAP_MIN, leader.runSpread, challenger.runSpread);

export const pickSyncEngine = engineSummaries => {
  const rankedSummaries = orderBy(
    engineSummaries,
    ['primaryScore', 'engineName'],
    ['desc', 'asc'],
  );
  const [leader] = rankedSummaries;
  if (leader === undefined) {
    return {winnerEngineName: null, rankedSummaries};
  }
  const [winner] = orderBy(
    rankedSummaries.filter(
      engineSummary =>
        engineSummary === leader || isEngineTied(leader, engineSummary),
    ),
    ['over1sShare', 'confidentWrongCount', 'medianJobMs', 'primaryScore'],
    ['asc', 'asc', 'asc', 'desc'],
  );
  return {winnerEngineName: winner.engineName, rankedSummaries};
};
