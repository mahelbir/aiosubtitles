import {readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {isEqual} from 'es-toolkit';
import {ExpectedClass} from '../constants/expected-class.js';
import {SyncReferenceMode} from '../constants/sync-reference-mode.js';
import {readReportPrivateValues} from '../corpus/private-values.js';
import {REPORTS_DIR, SYNC_METRICS_PATH, SYNC_OUT_DIR} from '../eval-paths.js';
import {readJsonFile, writeJsonFile} from '../json-file.js';
import {countMatching} from '../metrics/metric-math.js';
import {readRunFingerprint} from '../report/fingerprint.js';
import {
  formatScore,
  formatTableRow,
  formatTableRule,
} from '../report/format-cells.js';
import {writeReport} from '../report/write-report.js';
import {listJobCandidates, readSyncVideos} from '../sync/read-sync-videos.js';
import {readOriginalWithin350Share, runSyncJob} from '../sync/run-sync-job.js';
import {
  summarizeDegradedFits,
  summarizeJobTimes,
  summarizeRuns,
  summarizeSyncJobs,
} from '../sync/sync-aggregates.js';
import {pickSyncEngine} from '../sync/sync-decisions.js';
import {loadSyncEngine} from '../sync/sync-engines.js';
import {pickFitsReference, toTruthReference} from '../sync/sync-references.js';
import {
  buildCorpusLimits,
  buildGroupedJobTable,
  buildRunHeader,
  buildVideoTable,
  formatMs,
  listPassedAuditJobs,
} from '../sync/sync-report.js';
import {
  assertSyncRunScored,
  summarizeEngineFailures,
} from '../sync/sync-run-failures.js';

export const SYNC_RUN_COUNT = 3;
const REPORT_NAME_PREFIX = 'sync-bakeoff';

const RETIMED_CLASSES = [
  ExpectedClass.CONSTANT,
  ExpectedClass.DRIFT,
  ExpectedClass.STEPS,
];
const BAKEOFF_CLASSES = [...RETIMED_CLASSES, ExpectedClass.FITS];
const REFERENCE_MODES = [SyncReferenceMode.TRUTH, SyncReferenceMode.FITS_TEXT];

const COMPARISON_HEADER = [
  'Engine',
  'Primary (mean of runs)',
  'Run spread',
  'Over 1 s',
  'Confident-wrong',
  'Median job ms',
];

const listJobSpecs = videos =>
  videos.flatMap(video =>
    listJobCandidates(video, BAKEOFF_CLASSES).flatMap(jobCandidate =>
      [toTruthReference(video), pickFitsReference(video, jobCandidate)]
        .filter(reference => reference !== null)
        .map(reference => ({
          video,
          jobCandidate,
          reference,
          originalWithin350Share:
            jobCandidate.expectedClass === ExpectedClass.FITS
              ? readOriginalWithin350Share({video, jobCandidate})
              : null,
        })),
    ),
  );

const runBakeoffRound = async ({engine, jobSpecs}) => {
  const syncJobs = [];
  for (const jobSpec of jobSpecs) {
    syncJobs.push({
      ...(await runSyncJob({engine, ...jobSpec})),
      originalWithin350Share: jobSpec.originalWithin350Share,
    });
  }
  return syncJobs;
};

const isRetimedJob = syncJob => RETIMED_CLASSES.includes(syncJob.expectedClass);
const isFitsJob = syncJob => syncJob.expectedClass === ExpectedClass.FITS;

const summarizeRound = syncJobs => ({
  ...summarizeSyncJobs(syncJobs.filter(isRetimedJob)),
  passedAuditWithin350Share: summarizeSyncJobs(
    listPassedAuditJobs(syncJobs.filter(isRetimedJob)),
  ).within350Share,
  ...summarizeDegradedFits(syncJobs.filter(isFitsJob)),
  roundEngineFailureCount: countMatching(
    syncJobs,
    syncJob => syncJob.hasEngineFailed,
  ),
});

const summarizeBakeoff = ({engineName, reportDate, runFingerprint, rounds}) => {
  const roundSummaries = rounds.map(summarizeRound);
  const runSummary = summarizeRuns(roundSummaries);
  const allJobs = rounds.flat();
  return {
    engineName,
    reportDate,
    corpusFingerprint: runFingerprint.corpusFingerprint,
    codeFingerprint: runFingerprint.codeFingerprint,
    runCount: rounds.length,
    runEngineFailureCounts: roundSummaries.map(
      ({roundEngineFailureCount}) => roundEngineFailureCount,
    ),
    firstEngineErrorMessage:
      summarizeEngineFailures(allJobs).firstEngineErrorMessage,
    runPrimaryScores: roundSummaries.map(({within350Share}) => within350Share),
    ...runSummary,
    primaryScore: runSummary.within350Share,
    ...summarizeJobTimes(allJobs),
  };
};

const isSameRun = (engineSummary, runFingerprint) =>
  isEqual(engineSummary.corpusFingerprint, runFingerprint.corpusFingerprint) &&
  isEqual(engineSummary.codeFingerprint, runFingerprint.codeFingerprint);

const readSameDateSummaries = async ({outDir, reportDate, runFingerprint}) => {
  const fileNames = (await readdir(outDir)).filter(
    fileName =>
      fileName.startsWith(`${reportDate}-${REPORT_NAME_PREFIX}-`) &&
      fileName.endsWith('.json'),
  );
  const engineSummaries = await Promise.all(
    fileNames.map(fileName => readJsonFile(join(outDir, fileName))),
  );
  return {
    comparedSummaries: engineSummaries.filter(engineSummary =>
      isSameRun(engineSummary, runFingerprint),
    ),
    skippedEngineNames: engineSummaries
      .filter(engineSummary => !isSameRun(engineSummary, runFingerprint))
      .map(({engineName}) => engineName)
      .toSorted(),
  };
};

const buildComparison = ({comparedSummaries, skippedEngineNames}) => {
  const {winnerEngineName, rankedSummaries} = pickSyncEngine(comparedSummaries);
  return [
    '## Engine comparison (sync metrics §4.1)',
    '',
    formatTableRow(COMPARISON_HEADER),
    formatTableRule(COMPARISON_HEADER.length),
    ...rankedSummaries.map(engineSummary =>
      formatTableRow([
        engineSummary.engineName,
        formatScore(engineSummary.primaryScore),
        formatScore(engineSummary.runSpread),
        formatScore(engineSummary.over1sShare),
        engineSummary.confidentWrongCount,
        formatMs(engineSummary.medianJobMs),
      ]),
    ),
    '',
    ...(skippedEngineNames.length === 0
      ? []
      : [
          `Skipped summaries (another corpus or code): ${skippedEngineNames.join(', ')}.`,
          '',
        ]),
    `Winner: ${winnerEngineName ?? 'none'}.`,
    '',
  ];
};

const buildBakeoffReport = ({
  reportDate,
  runFingerprint,
  engineSummary,
  sameDateSummaries,
  videos,
  firstRound,
}) =>
  [
    ...buildRunHeader({
      title: `Sync bake-off: ${engineSummary.engineName}`,
      reportDate,
      runFingerprint,
      runLines: [
        `Engine: ${engineSummary.engineName}.`,
        `Runs: ${engineSummary.runCount}.`,
      ],
    }),
    '## Primary',
    '',
    `Primary score (pooled ±350 ms, constant + drift + steps, both modes, mean of runs): ${formatScore(engineSummary.primaryScore)}`,
    `Run values: ${engineSummary.runPrimaryScores.map(formatScore).join(', ')}; run spread ${formatScore(engineSummary.runSpread)}.`,
    `Passed-audit sensitivity (no decision): ${formatScore(engineSummary.passedAuditWithin350Share)}.`,
    '',
    '## Secondary (mean of runs)',
    '',
    `- ±150 ms: ${formatScore(engineSummary.within150Share)}; median ${formatMs(engineSummary.medianErrorMs)} ms; p90 ${formatMs(engineSummary.p90ErrorMs)} ms; over 1 s ${formatScore(engineSummary.over1sShare)}.`,
    `- Wrong rate: ${formatScore(engineSummary.wrongRate)}; confident-wrong ${engineSummary.confidentWrongCount} of ${engineSummary.syncedCount} synced (${formatScore(engineSummary.confidentWrongShare)}).`,
    `- Degraded fits: ${engineSummary.degradedFitCount} of ${engineSummary.fitsJobCount} fits jobs.`,
    `- Time per job: median ${formatMs(engineSummary.medianJobMs)} ms, p90 ${formatMs(engineSummary.p90JobMs)} ms (wall clock, all runs).`,
    `- Engine failures per run: ${engineSummary.runEngineFailureCounts.join(', ')}${engineSummary.firstEngineErrorMessage === null ? '' : `; first: ${engineSummary.firstEngineErrorMessage}`}.`,
    '',
    '## Breakdown by reference mode (run 1)',
    '',
    ...buildGroupedJobTable({
      firstColumnTitle: 'Mode',
      syncJobs: firstRound.filter(isRetimedJob),
      readKey: syncJob => syncJob.reference.referenceMode,
      keys: REFERENCE_MODES,
    }),
    '',
    '## Breakdown by class (run 1)',
    '',
    ...buildGroupedJobTable({
      firstColumnTitle: 'Class',
      syncJobs: firstRound,
      readKey: syncJob => syncJob.expectedClass,
      keys: BAKEOFF_CLASSES,
    }),
    '',
    ...buildVideoTable({videos, syncJobs: firstRound}),
    ...buildComparison(sameDateSummaries),
    ...buildCorpusLimits(),
  ].join('\n');

export const runSyncBakeoffCommand = async ({
  atlasRoot,
  codenames,
  commandOptions,
  writeLine,
  reportsDir = REPORTS_DIR,
  outDir = SYNC_OUT_DIR,
}) => {
  const reportDate = commandOptions['report-date'];
  const engineName = commandOptions.engine;
  const engine = loadSyncEngine(commandOptions);
  const [videos, runFingerprint, privateValues] = await Promise.all([
    readSyncVideos({atlasRoot, codenames}),
    readRunFingerprint(atlasRoot, {metricsPath: SYNC_METRICS_PATH}),
    readReportPrivateValues({atlasRoot, codenames}),
  ]);
  const jobSpecs = listJobSpecs(videos);
  const rounds = [];
  for (let runIndex = 0; runIndex < SYNC_RUN_COUNT; runIndex += 1) {
    const round = await runBakeoffRound({engine, jobSpecs});
    assertSyncRunScored(round);
    rounds.push(round);
  }
  const engineSummary = summarizeBakeoff({
    engineName,
    reportDate,
    runFingerprint,
    rounds,
  });
  await writeJsonFile(
    join(outDir, `${reportDate}-${REPORT_NAME_PREFIX}-${engineName}.json`),
    engineSummary,
  );
  const reportPath = await writeReport({
    reportsDir,
    reportDate,
    reportName: `${REPORT_NAME_PREFIX}-${engineName}`,
    markdown: buildBakeoffReport({
      reportDate,
      runFingerprint,
      engineSummary,
      sameDateSummaries: await readSameDateSummaries({
        outDir,
        reportDate,
        runFingerprint,
      }),
      videos,
      firstRound: rounds[0],
    }),
    privateValues,
  });
  writeLine(`report: ${reportPath}`);
  return reportPath;
};
