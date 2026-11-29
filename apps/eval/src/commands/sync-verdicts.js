import {SUBTITLE_SYNC_FIT_THRESHOLDS} from '@repo/subtitle-core/sync/check-sync-fit.js';
import {ExpectedClass} from '../constants/expected-class.js';
import {SyncReferenceMode} from '../constants/sync-reference-mode.js';
import {readReportPrivateValues} from '../corpus/private-values.js';
import {REPORTS_DIR, SYNC_METRICS_PATH} from '../eval-paths.js';
import {divideOrNull} from '../metrics/metric-math.js';
import {readRunFingerprint} from '../report/fingerprint.js';
import {
  formatScore,
  formatTableRow,
  formatTableRule,
} from '../report/format-cells.js';
import {writeReport} from '../report/write-report.js';
import {listJobCandidates, readSyncVideos} from '../sync/read-sync-videos.js';
import {judgeSyncJob, runSyncJob} from '../sync/run-sync-job.js';
import {
  countVerdicts,
  isGoodSyncResult,
  pickAcceptedThresholdSet,
  pickShippedTierThreeMin,
  readConfidentWrongShare,
  summarizeTier,
  SYNC_FIT_THRESHOLD_GRID,
  toSyncJobKey,
} from '../sync/sync-decisions.js';
import {loadSyncEngine} from '../sync/sync-engines.js';
import {
  pickFitsReference,
  pickTierThreeReference,
  pickTierTwoReference,
  TIER_THREE_FAMILY_SIZE_MINS,
  toTruthReference,
} from '../sync/sync-references.js';
import {
  buildCorpusLimits,
  buildGroupedJobTable,
  buildRunHeader,
  buildVideoTable,
  formatEngineFailures,
  formatTierShips,
} from '../sync/sync-report.js';
import {
  assertSyncRunScored,
  summarizeEngineFailures,
} from '../sync/sync-run-failures.js';

const REPORT_NAME_PREFIX = 'sync-verdicts';
const JOB_CLASSES = ExpectedClass.values;
const TIER_ONE_MODES = [SyncReferenceMode.TRUTH, SyncReferenceMode.FITS_TEXT];
const TIER_THREE_SIZE_FLOOR = Math.min(...TIER_THREE_FAMILY_SIZE_MINS);

const THRESHOLD_HEADER = [
  'Threshold set',
  'Accepted',
  'Changed fields',
  'Synced',
  'Synced share',
  'Confident-wrong',
  'Confident-wrong share',
];

const TIER_HEADER = [
  'Tier',
  'Jobs',
  'Synced',
  'Confident-wrong',
  'Confident-wrong share',
  'Added over tier 1',
  'Ships',
];

const runJobs = async ({engine, jobSpecs}) => {
  const syncJobs = [];
  for (const jobSpec of jobSpecs) {
    syncJobs.push(await runSyncJob({engine, ...jobSpec}));
  }
  return syncJobs;
};

const listTierOneSpecs = videos =>
  videos.flatMap(video =>
    listJobCandidates(video, JOB_CLASSES).flatMap(jobCandidate =>
      [toTruthReference(video), pickFitsReference(video, jobCandidate)]
        .filter(reference => reference !== null)
        .map(reference => ({video, jobCandidate, reference})),
    ),
  );

const listReferenceSpecs = (video, reference) =>
  reference === null
    ? []
    : listJobCandidates(video, JOB_CLASSES)
        .filter(
          jobCandidate =>
            jobCandidate.candidateId !== reference.referenceCandidateId,
        )
        .map(jobCandidate => ({video, jobCandidate, reference}));

const judgeJobs = (syncJobs, thresholds) =>
  syncJobs.map(syncJob => ({
    ...syncJob,
    isSynced: judgeSyncJob({syncJob, thresholds}),
  }));

const runTierJobs = async ({engine, videos, pickReference}) =>
  runJobs({
    engine,
    jobSpecs: videos.flatMap(video =>
      listReferenceSpecs(video, pickReference(video)),
    ),
  });

const buildThresholdTable = ({setResults, acceptedSet}) => [
  '## Fit thresholds (sync metrics §5)',
  '',
  formatTableRow(THRESHOLD_HEADER),
  formatTableRule(THRESHOLD_HEADER.length),
  ...setResults.map(setResult =>
    formatTableRow([
      setResult.setName,
      setResult === acceptedSet ? 'yes' : '',
      setResult.changedFieldCount,
      setResult.syncedCount,
      formatScore(divideOrNull(setResult.syncedCount, setResult.jobCount)),
      setResult.confidentWrongCount,
      formatScore(readConfidentWrongShare(setResult)),
    ]),
  ),
  '',
  `Accepted threshold set: ${acceptedSet?.setName ?? 'none, no set keeps confident-wrong at or below 2 %'}.`,
  '',
];

const formatTierThreeDecision = tierThreeResults => {
  const familySizeMin = pickShippedTierThreeMin(tierThreeResults);
  return familySizeMin === null
    ? 'Tier 3: does not ship.'
    : `Tier 3: ships at minimum ${familySizeMin}.`;
};

const buildTierTable = ({tierTwoResult, tierThreeResults}) => [
  '## Reference tiers (sync metrics §6)',
  '',
  formatTableRow(TIER_HEADER),
  formatTableRule(TIER_HEADER.length),
  ...[tierTwoResult, ...tierThreeResults].map(tierResult =>
    formatTableRow([
      tierResult.tierName,
      tierResult.jobCount,
      tierResult.syncedCount,
      tierResult.confidentWrongCount,
      formatScore(readConfidentWrongShare(tierResult)),
      tierResult.addedCount,
      formatTierShips(tierResult),
    ]),
  ),
  '',
  `Tier 2: ${tierTwoResult.isShipped ? 'ships' : 'does not ship'}.`,
  formatTierThreeDecision(tierThreeResults),
  '',
];

const buildEngineFailureLines = ({
  tierOneJobs,
  tierTwoResult,
  tierThreeResults,
}) => [
  '## Engine failures',
  '',
  formatEngineFailures({
    listName: 'threshold run',
    jobCount: tierOneJobs.length,
    ...summarizeEngineFailures(tierOneJobs),
  }),
  ...[tierTwoResult, ...tierThreeResults].map(tierResult =>
    formatEngineFailures({listName: tierResult.tierName, ...tierResult}),
  ),
  '',
];

const buildVerdictReport = ({
  reportDate,
  runFingerprint,
  engineName,
  videos,
  tierOneJobs,
  setResults,
  acceptedSet,
  tierTwoResult,
  tierThreeResults,
}) =>
  [
    ...buildRunHeader({
      title: `Sync verdicts: ${engineName}`,
      reportDate,
      runFingerprint,
      runLines: [`Engine: ${engineName}.`, 'Runs: 1.'],
    }),
    '## Tier 1 jobs (SubLock thresholds)',
    '',
    ...buildGroupedJobTable({
      firstColumnTitle: 'Mode',
      syncJobs: tierOneJobs,
      readKey: syncJob => syncJob.reference.referenceMode,
      keys: TIER_ONE_MODES,
    }),
    '',
    ...buildThresholdTable({setResults, acceptedSet}),
    ...buildTierTable({tierTwoResult, tierThreeResults}),
    ...buildEngineFailureLines({tierOneJobs, tierTwoResult, tierThreeResults}),
    ...buildVideoTable({videos, syncJobs: tierOneJobs}),
    ...buildCorpusLimits(),
  ].join('\n');

export const runSyncVerdictsCommand = async ({
  atlasRoot,
  codenames,
  commandOptions,
  writeLine,
  reportsDir = REPORTS_DIR,
}) => {
  const reportDate = commandOptions['report-date'];
  const engineName = commandOptions.engine;
  const engine = loadSyncEngine(commandOptions);
  const [videos, runFingerprint, privateValues] = await Promise.all([
    readSyncVideos({atlasRoot, codenames}),
    readRunFingerprint(atlasRoot, {metricsPath: SYNC_METRICS_PATH}),
    readReportPrivateValues({atlasRoot, codenames}),
  ]);
  const tierOneJobs = await runJobs({
    engine,
    jobSpecs: listTierOneSpecs(videos),
  });
  assertSyncRunScored(tierOneJobs);
  const setResults = SYNC_FIT_THRESHOLD_GRID.map(thresholdSet => ({
    ...thresholdSet,
    ...countVerdicts(judgeJobs(tierOneJobs, thresholdSet.thresholds)),
  }));
  const acceptedSet = pickAcceptedThresholdSet(setResults);
  const acceptedThresholds =
    acceptedSet?.thresholds ?? SUBTITLE_SYNC_FIT_THRESHOLDS;
  const tierOneGoodKeys = new Set(
    judgeJobs(
      tierOneJobs.filter(
        syncJob =>
          syncJob.reference.referenceMode === SyncReferenceMode.FITS_TEXT,
      ),
      acceptedThresholds,
    )
      .filter(isGoodSyncResult)
      .map(toSyncJobKey),
  );
  const [tierTwoJobs, tierThreeJobs] = await Promise.all([
    runTierJobs({engine, videos, pickReference: pickTierTwoReference}),
    runTierJobs({
      engine,
      videos,
      pickReference: video =>
        pickTierThreeReference(video, {familySizeMin: TIER_THREE_SIZE_FLOOR}),
    }),
  ]);
  const tierTwoResult = summarizeTier({
    tierName: SyncReferenceMode.TIER_2,
    judgedJobs: judgeJobs(tierTwoJobs, acceptedThresholds),
    tierOneGoodKeys,
  });
  const tierThreeResults = TIER_THREE_FAMILY_SIZE_MINS.map(familySizeMin => {
    const videoCodes = new Set(
      videos
        .filter(
          video => pickTierThreeReference(video, {familySizeMin}) !== null,
        )
        .map(video => video.videoCode),
    );
    return {
      familySizeMin,
      ...summarizeTier({
        tierName: `${SyncReferenceMode.TIER_3} (min ${familySizeMin})`,
        judgedJobs: judgeJobs(
          tierThreeJobs.filter(syncJob => videoCodes.has(syncJob.videoCode)),
          acceptedThresholds,
        ),
        tierOneGoodKeys,
      }),
    };
  });
  const reportPath = await writeReport({
    reportsDir,
    reportDate,
    reportName: `${REPORT_NAME_PREFIX}-${engineName}`,
    markdown: buildVerdictReport({
      reportDate,
      runFingerprint,
      engineName,
      videos,
      tierOneJobs,
      setResults,
      acceptedSet,
      tierTwoResult,
      tierThreeResults,
    }),
    privateValues,
  });
  writeLine(`report: ${reportPath}`);
  return reportPath;
};
