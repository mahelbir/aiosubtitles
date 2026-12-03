import {groupBy} from 'es-toolkit';
import {divideOrNull} from '../metrics/metric-math.js';
import {
  formatScore,
  formatTableRow,
  formatTableRule,
  MISSING_CELL,
} from '../report/format-cells.js';
import {summarizeSyncJobs} from './sync-aggregates.js';
import {readConfidentWrongShare} from './sync-decisions.js';

const PASSED_AUDIT_STATUS = 'passed';

const THRESHOLD_HEADER = [
  'Threshold set',
  'Accepted',
  'Changed fields',
  'Synced',
  'Synced share',
  'Confident-wrong',
  'Confident-wrong share',
];

export const SYNC_JOB_TABLE_HEADER = Object.freeze([
  'Jobs',
  'Lines',
  '±350 ms',
  '±150 ms',
  'Median ms',
  'p90 ms',
  'Over 1 s',
  'Wrong rate',
  'Synced',
  'Confident-wrong',
  'Engine failures',
]);

const CORPUS_LIMIT_LINES = [
  '- Piecewise (`steps`) results rest on two candidates and on synthetic tests.',
  '- Videos whose truth audit is `suspect`, or whose truth is a PGS timeline, are named with their status in the video table.',
];

export const formatMs = msValue =>
  msValue === null ? MISSING_CELL : String(Math.round(msValue));

const formatCountShare = (count, share) => `${count} (${formatScore(share)})`;

export const formatJobCells = jobSummary => [
  jobSummary.jobCount,
  jobSummary.matchedLineCount,
  formatScore(jobSummary.within350Share),
  formatScore(jobSummary.within150Share),
  formatMs(jobSummary.medianErrorMs),
  formatMs(jobSummary.p90ErrorMs),
  formatScore(jobSummary.over1sShare),
  formatScore(jobSummary.wrongRate),
  jobSummary.syncedCount,
  formatCountShare(
    jobSummary.confidentWrongCount,
    jobSummary.confidentWrongShare,
  ),
  jobSummary.engineFailureCount,
];

export const buildJobTable = ({firstColumnTitle, tableRows}) => [
  formatTableRow([firstColumnTitle, ...SYNC_JOB_TABLE_HEADER]),
  formatTableRule(SYNC_JOB_TABLE_HEADER.length + 1),
  ...tableRows.map(({rowName, syncJobs}) =>
    formatTableRow([rowName, ...formatJobCells(summarizeSyncJobs(syncJobs))]),
  ),
];

export const buildGroupedJobTable = ({
  firstColumnTitle,
  syncJobs,
  readKey,
  keys,
}) => {
  const jobsByKey = groupBy(syncJobs, readKey);
  return buildJobTable({
    firstColumnTitle,
    tableRows: keys
      .filter(key => Object.hasOwn(jobsByKey, key))
      .map(key => ({rowName: key, syncJobs: jobsByKey[key]})),
  });
};

export const buildRunHeader = ({
  title,
  reportDate,
  runFingerprint,
  runLines,
  syncMetricsVersion = 'v1',
}) => {
  const {corpusFingerprint, codeFingerprint} = runFingerprint;
  return [
    `# ${title} (${reportDate})`,
    '',
    '## Run',
    '',
    `- Sync metrics: ${syncMetricsVersion}. Sync metrics SHA-256: ${corpusFingerprint.metricsSha256}`,
    `- Corpus index SHA-256: ${corpusFingerprint.indexSha256}`,
    `- Case SHA-256: ${Object.entries(corpusFingerprint.caseSha256ByCode)
      .map(([caseCode, caseSha256]) => `${caseCode} ${caseSha256}`)
      .join(', ')}`,
    `- Code: eval source tree ${codeFingerprint.evalSourceTree}, subtitle-core source tree ${codeFingerprint.subtitleCoreSourceTree}, sync engine source tree ${codeFingerprint.syncEngineSourceTree}`,
    `- Uncommitted source changes: ${codeFingerprint.hasUncommittedChanges ? 'yes' : 'no'}`,
    ...runLines.map(runLine => `- ${runLine}`),
    '',
  ];
};

export const buildVideoTable = ({videos, syncJobs}) => {
  const jobsByVideo = groupBy(syncJobs, syncJob => syncJob.videoCode);
  const header = ['Video', 'Audit', 'Truth', ...SYNC_JOB_TABLE_HEADER];
  return [
    '## Videos',
    '',
    formatTableRow(header),
    formatTableRule(header.length),
    ...videos.map(video =>
      formatTableRow([
        video.videoCode,
        video.truthAuditStatus,
        video.truthKind,
        ...formatJobCells(
          summarizeSyncJobs(jobsByVideo[video.videoCode] ?? []),
        ),
      ]),
    ),
    '',
  ];
};

export const formatTierShips = tierResult => {
  if (!tierResult.isScored) {
    return `not scored: ${tierResult.firstEngineErrorMessage}`;
  }
  return tierResult.isShipped ? 'yes' : 'no';
};

export const formatEngineFailures = ({
  listName,
  jobCount,
  engineFailureCount,
  firstEngineErrorMessage,
}) =>
  firstEngineErrorMessage === null
    ? `- Engine failures, ${listName}: ${engineFailureCount} of ${jobCount} jobs.`
    : `- Engine failures, ${listName}: ${engineFailureCount} of ${jobCount} jobs; first: ${firstEngineErrorMessage}.`;

export const listPassedAuditJobs = syncJobs =>
  syncJobs.filter(syncJob => syncJob.truthAuditStatus === PASSED_AUDIT_STATUS);

export const buildThresholdTable = ({
  sectionTitle,
  setResults,
  acceptedSet,
  acceptedLine,
}) => [
  `## ${sectionTitle}`,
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
  acceptedLine,
  '',
];

export const buildCorpusLimits = (extraLimitLines = []) => [
  '## Corpus limits',
  '',
  ...CORPUS_LIMIT_LINES,
  ...extraLimitLines,
  '',
];
