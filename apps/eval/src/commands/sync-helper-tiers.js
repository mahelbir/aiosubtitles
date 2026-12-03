import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {countBy, groupBy, isEqual, memoize, uniqBy} from 'es-toolkit';
import {sha256} from 'melperjs/node';
import {SubtitleSyncFitGate} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {DEFAULT_TIMING_SETTINGS} from '@repo/subtitle-core/timing/compare-cue-timings.js';
import {ExpectedClass} from '../constants/expected-class.js';
import {SyncReferenceMode} from '../constants/sync-reference-mode.js';
import {readReportPrivateValues} from '../corpus/private-values.js';
import {REPORTS_DIR, SYNC_METRICS_V2_PATH} from '../eval-paths.js';
import {readRunFingerprint} from '../report/fingerprint.js';
import {
  formatScore,
  formatTableRow,
  formatTableRule,
  MISSING_CELL,
} from '../report/format-cells.js';
import {writeReport} from '../report/write-report.js';
import {
  HELPER_MANIFEST_FILE_NAME,
  readHelperLanguageDataset,
} from '../sync/helper-language-dataset.js';
import {
  listHelperTierJobSpecs,
  pickConsensusReference,
  pickExactNameReference,
  pickPairThresholds,
} from '../sync/helper-references.js';
import {
  decideHelperTierShip,
  formatHelperTierShips,
  listConsensusDomainVideos,
  pickDownloadCap,
  pickShippedCorroboratorMin,
} from '../sync/helper-tier-decisions.js';
import {listJobCandidates, readSyncVideos} from '../sync/read-sync-videos.js';
import {
  checkSyncJobFit,
  judgeSyncJob,
  runSyncJob,
} from '../sync/run-sync-job.js';
import {
  countVerdicts,
  pickAcceptedThresholdSet,
  readConfidentWrongShare,
  SYNC_FIT_THRESHOLD_GRID,
} from '../sync/sync-decisions.js';
import {loadSyncEngine} from '../sync/sync-engines.js';
import {pickFitsReference} from '../sync/sync-references.js';
import {
  buildCorpusLimits,
  buildJobTable,
  buildRunHeader,
  buildThresholdTable,
  buildVideoTable,
  formatEngineFailures,
  listPassedAuditJobs,
} from '../sync/sync-report.js';
import {
  assertSyncRunScored,
  summarizeEngineFailures,
} from '../sync/sync-run-failures.js';

const REPORT_NAME_PREFIX = 'sync-helper-tiers';
const SYNC_METRICS_VERSION = 'v2';
const JOB_CLASSES = ExpectedClass.values;
const CONSENSUS_CORROBORATOR_MINS = Object.freeze([1, 2, 3]);
const POOL_CORROBORATOR_MIN = 1;
const HELPER_FILE_CAPS = Object.freeze([3, 5, 10]);
const SYNC_FIT_GATES = SubtitleSyncFitGate.values;

const SENSITIVITY_TIMING_SETTINGS = Object.freeze({
  ...DEFAULT_TIMING_SETTINGS,
  cueStartToleranceMs: 100,
  matchedCueShareMin: 0.8,
});

const HASHLESS_KEY_LINE =
  'The player-request dataset holds no stream with both a torrent title and a file name, so the hashless key check cannot run.';

const HELPER_CORPUS_LIMIT_LINES = [
  "- From the trial, not from a scored run: 12 cases; 8 have a fitting English file. V19's English files belong to another cut. V15's and V21's truths are suspect, and V15's is a PGS timeline. The one hash match sits on V25's twin.",
  '- The trial downloaded 118 English files; helper dataset v1 holds 117, because only the files the trial marked valid are kept.',
];

const COLUMN_HEADER = ['Jobs', 'Synced', 'Confident-wrong'];
const PASSED_AUDIT_COLUMN_HEADER = [
  'Passed-audit jobs',
  'Passed-audit synced',
  'Passed-audit confident-wrong',
];

const CHAIN_HEADER = [
  'Tier',
  ...COLUMN_HEADER,
  'Confident-wrong share',
  'Added',
  ...PASSED_AUDIT_COLUMN_HEADER,
  'Passed-audit confident-wrong share',
  'Passed-audit added',
  'Ships',
];

const SENSITIVITY_HEADER = [
  'Tier',
  ...COLUMN_HEADER,
  'Added',
  ...PASSED_AUDIT_COLUMN_HEADER,
  'Passed-audit added',
];

const CAP_HEADER = [
  'Helper files',
  'Exact name ships',
  'Consensus ships at',
  'Matches 10 files',
];

const GATE_HEADER = ['Video', 'Tier', 'Unsynced', ...SYNC_FIT_GATES];

const toHelperPairKey = ({jobCandidate, reference}) =>
  `${jobCandidate.candidateId}|${reference.referenceCandidateId}`;

const toTimingSettingsKey = timingSettings => JSON.stringify(timingSettings);

const isCrossLanguagePair = ({jobCandidate, reference}) =>
  reference.referenceLanguageCode !== jobCandidate.languageCode;

const toConsensusTierName = corroboratorMin =>
  `${SyncReferenceMode.CONSENSUS} (m ${corroboratorMin})`;

const createHelperJobRunner = engine => {
  const syncJobByPair = new Map();
  return async jobSpecs => {
    const syncJobs = [];
    for (const jobSpec of jobSpecs) {
      const pairKey = toHelperPairKey(jobSpec);
      if (!syncJobByPair.has(pairKey)) {
        syncJobByPair.set(pairKey, runSyncJob({engine, ...jobSpec}));
      }
      syncJobs.push({
        ...(await syncJobByPair.get(pairKey)),
        jobCandidate: jobSpec.jobCandidate,
        reference: jobSpec.reference,
      });
    }
    return syncJobs;
  };
};

const createHelperTierContext = ({videos, helperFilesByCase, engine}) => ({
  videos,
  helperFilesByCase,
  runHelperJobs: createHelperJobRunner(engine),
  pickConsensus: memoize(
    ({video, helperFiles, corroboratorMin, timingSettings}) =>
      pickConsensusReference(video, {
        helperFiles,
        corroboratorMin,
        timingSettings,
      }),
    {
      getCacheKey: ({video, helperFiles, corroboratorMin, timingSettings}) =>
        [
          video.videoCode,
          corroboratorMin,
          toTimingSettingsKey(timingSettings),
          ...helperFiles.map(({candidateId}) => candidateId),
        ].join('|'),
    },
  ),
  listTierJobSpecs: memoize(
    ({video, reference, timingSettings}) =>
      listHelperTierJobSpecs(video, reference, {
        jobClasses: JOB_CLASSES,
        timingSettings,
      }),
    {
      getCacheKey: ({video, reference, timingSettings}) =>
        [
          video.videoCode,
          reference.referenceMode,
          reference.referenceCandidateId,
          toTimingSettingsKey(timingSettings),
        ].join('|'),
    },
  ),
});

const listCaseHelperFiles = (tierContext, video, helperFileCap) =>
  (tierContext.helperFilesByCase.get(video.videoCode) ?? []).slice(
    0,
    helperFileCap,
  );

const runTierJobs = ({tierContext, videos, pickReference, timingSettings}) =>
  tierContext.runHelperJobs(
    videos.flatMap(video => {
      const reference = pickReference(video);
      return reference === null
        ? []
        : tierContext.listTierJobSpecs({video, reference, timingSettings});
    }),
  );

const judgeHelperJobs = (syncJobs, crossLanguageThresholds) =>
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

const scoreHelperTier = judgedJobs => ({
  judgedJobs,
  decision: decideHelperTierShip({
    tierJobsAll: judgedJobs,
    tierJobsPassedAudit: listPassedAuditJobs(judgedJobs),
  }),
});

const pickExactName = (tierContext, video, helperFileCap) =>
  pickExactNameReference(video, {
    helperFiles: listCaseHelperFiles(tierContext, video, helperFileCap),
  });

const pickConsensusAt = ({
  tierContext,
  video,
  helperFileCap,
  corroboratorMin,
  timingSettings,
}) =>
  tierContext.pickConsensus({
    video,
    helperFiles: listCaseHelperFiles(tierContext, video, helperFileCap),
    corroboratorMin,
    timingSettings,
  });

const scoreHelperChain = async ({
  tierContext,
  crossLanguageThresholds,
  helperFileCap = Infinity,
  consensusTimingSettings = DEFAULT_TIMING_SETTINGS,
}) => {
  const {videos} = tierContext;
  const exactNameVideoCodes = new Set(
    videos
      .filter(video => pickExactName(tierContext, video, helperFileCap))
      .map(video => video.videoCode),
  );
  const exactNameTier = scoreHelperTier(
    judgeHelperJobs(
      await runTierJobs({
        tierContext,
        videos,
        pickReference: video =>
          pickExactName(tierContext, video, helperFileCap),
        timingSettings: DEFAULT_TIMING_SETTINGS,
      }),
      crossLanguageThresholds,
    ),
  );
  const consensusVideos = listConsensusDomainVideos({
    videos,
    exactNameVideoCodes,
    isExactNameShipped: exactNameTier.decision.isShipped,
  });
  const consensusTiers = await Promise.all(
    CONSENSUS_CORROBORATOR_MINS.map(async corroboratorMin => ({
      corroboratorMin,
      ...scoreHelperTier(
        judgeHelperJobs(
          await runTierJobs({
            tierContext,
            videos: consensusVideos,
            pickReference: video =>
              pickConsensusAt({
                tierContext,
                video,
                helperFileCap,
                corroboratorMin,
                timingSettings: consensusTimingSettings,
              }),
            timingSettings: consensusTimingSettings,
          }),
          crossLanguageThresholds,
        ),
      ),
    })),
  );
  return {
    helperFileCap,
    exactNameTier,
    consensusTiers,
    shipDecisions: {
      isExactNameShipped: exactNameTier.decision.isShipped,
      consensusCorroboratorMin: pickShippedCorroboratorMin(consensusTiers),
    },
  };
};

const listChainJobs = helperChain =>
  uniqBy(
    [
      ...helperChain.exactNameTier.judgedJobs,
      ...helperChain.consensusTiers.flatMap(({judgedJobs}) => judgedJobs),
    ],
    toHelperPairKey,
  );

const runAloneTiers = async tierContext => {
  const {videos} = tierContext;
  const [exactNameJobs, consensusJobs] = await Promise.all([
    runTierJobs({
      tierContext,
      videos,
      pickReference: video => pickExactName(tierContext, video, Infinity),
      timingSettings: DEFAULT_TIMING_SETTINGS,
    }),
    runTierJobs({
      tierContext,
      videos,
      pickReference: video =>
        pickConsensusAt({
          tierContext,
          video,
          helperFileCap: Infinity,
          corroboratorMin: POOL_CORROBORATOR_MIN,
          timingSettings: DEFAULT_TIMING_SETTINGS,
        }),
      timingSettings: DEFAULT_TIMING_SETTINGS,
    }),
  ]);
  return {exactNameJobs, consensusJobs};
};

const runFitsTextJobs = tierContext =>
  tierContext.runHelperJobs(
    tierContext.videos.flatMap(video =>
      listJobCandidates(video, JOB_CLASSES).flatMap(jobCandidate => {
        const reference = pickFitsReference(video, jobCandidate);
        return reference === null ? [] : [{video, jobCandidate, reference}];
      }),
    ),
  );

const scoreThresholdRun = thresholdJobs => {
  if (thresholdJobs.length === 0) {
    return {setResults: [], acceptedSet: null};
  }
  assertSyncRunScored(thresholdJobs);
  const setResults = SYNC_FIT_THRESHOLD_GRID.map(thresholdSet => ({
    ...thresholdSet,
    ...countVerdicts(
      thresholdJobs.map(syncJob => ({
        ...syncJob,
        isSynced: judgeSyncJob({syncJob, thresholds: thresholdSet.thresholds}),
      })),
    ),
  }));
  return {setResults, acceptedSet: pickAcceptedThresholdSet(setResults)};
};

const formatColumnCells = helperColumn => [
  helperColumn.jobCount,
  helperColumn.syncedCount,
  helperColumn.confidentWrongCount,
];

const formatChainRow = (tierName, {decision}) =>
  formatTableRow([
    tierName,
    ...formatColumnCells(decision.allColumn),
    formatScore(readConfidentWrongShare(decision.allColumn)),
    decision.allColumn.addedCount,
    ...formatColumnCells(decision.passedAuditColumn),
    formatScore(readConfidentWrongShare(decision.passedAuditColumn)),
    decision.passedAuditColumn.addedCount,
    formatHelperTierShips(decision),
  ]);

const listNamedTiers = helperChain => [
  {tierName: SyncReferenceMode.EXACT_NAME, ...helperChain.exactNameTier},
  ...helperChain.consensusTiers.map(consensusTier => ({
    tierName: toConsensusTierName(consensusTier.corroboratorMin),
    ...consensusTier,
  })),
];

const formatConsensusDecision = corroboratorMin =>
  corroboratorMin === null ? 'does not ship' : `ships at m ${corroboratorMin}`;

const buildChainSection = helperChain => [
  '## Helper tier chain (sync metrics v2 §6)',
  '',
  formatTableRow(CHAIN_HEADER),
  formatTableRule(CHAIN_HEADER.length),
  ...listNamedTiers(helperChain).map(namedTier =>
    formatChainRow(namedTier.tierName, namedTier),
  ),
  '',
  `Exact release name: ${helperChain.shipDecisions.isExactNameShipped ? 'ships' : 'does not ship'}.`,
  `Strict consensus: ${formatConsensusDecision(helperChain.shipDecisions.consensusCorroboratorMin)}.`,
  '',
];

const buildAloneSection = ({aloneTiers, fitsTextJobs}) => [
  '## Each tier alone (sync metrics v2 §6.8)',
  '',
  'These rows decide nothing.',
  '',
  formatTableRow(CHAIN_HEADER),
  formatTableRule(CHAIN_HEADER.length),
  formatChainRow(SyncReferenceMode.EXACT_NAME, aloneTiers.exactNameTier),
  formatChainRow(
    toConsensusTierName(POOL_CORROBORATOR_MIN),
    aloneTiers.consensusTier,
  ),
  '',
  ...buildJobTable({
    firstColumnTitle: 'Mode',
    tableRows: [{rowName: SyncReferenceMode.FITS_TEXT, syncJobs: fitsTextJobs}],
  }),
  '',
];

const buildThresholdSection = ({thresholdJobs, setResults, acceptedSet}) => {
  const sectionTitle = 'Cross-language fit thresholds (sync metrics v2 §5)';
  if (thresholdJobs.length === 0) {
    return [
      `## ${sectionTitle}`,
      '',
      'Threshold run: no jobs.',
      '',
      'Accepted cross-language set: none, the shipped set applies.',
      '',
    ];
  }
  return buildThresholdTable({
    sectionTitle,
    setResults,
    acceptedSet,
    acceptedLine: `Accepted cross-language set: ${acceptedSet?.setName ?? 'none, no set keeps confident-wrong at or below 2 %; the shipped set applies'}.`,
  });
};

const buildCapSection = capChains => {
  const downloadCap = pickDownloadCap(capChains);
  const fullDecisions = capChains.find(
    ({helperFileCap}) => helperFileCap === Math.max(...HELPER_FILE_CAPS),
  ).shipDecisions;
  return [
    '## Download cap (sync metrics v2 §7)',
    '',
    formatTableRow(CAP_HEADER),
    formatTableRule(CAP_HEADER.length),
    ...capChains.map(({helperFileCap, shipDecisions}) =>
      formatTableRow([
        helperFileCap,
        shipDecisions.isExactNameShipped ? 'yes' : 'no',
        shipDecisions.consensusCorroboratorMin === null
          ? MISSING_CELL
          : `m ${shipDecisions.consensusCorroboratorMin}`,
        isEqual(shipDecisions, fullDecisions) ? 'yes' : 'no',
      ]),
    ),
    '',
    `Download cap: ${downloadCap} helper files.`,
    '',
  ];
};

const buildSensitivitySection = sensitivityChain => [
  '## Time-family sensitivity (sync metrics v2 §8)',
  '',
  `Strict consensus with a start tolerance of ${SENSITIVITY_TIMING_SETTINGS.cueStartToleranceMs} ms and a matched cue share of ${SENSITIVITY_TIMING_SETTINGS.matchedCueShareMin}; it decides nothing.`,
  '',
  formatTableRow(SENSITIVITY_HEADER),
  formatTableRule(SENSITIVITY_HEADER.length),
  ...sensitivityChain.consensusTiers.map(({corroboratorMin, decision}) =>
    formatTableRow([
      toConsensusTierName(corroboratorMin),
      ...formatColumnCells(decision.allColumn),
      decision.allColumn.addedCount,
      ...formatColumnCells(decision.passedAuditColumn),
      decision.passedAuditColumn.addedCount,
    ]),
  ),
  '',
];

const buildGateRows = (tierName, judgedJobs) =>
  Object.entries(groupBy(judgedJobs, ({videoCode}) => videoCode)).map(
    ([videoCode, videoJobs]) => {
      const unsyncedJobs = videoJobs.filter(({isSynced}) => !isSynced);
      const gateCounts = countBy(
        unsyncedJobs.flatMap(({failedGates}) => failedGates),
        syncFitGate => syncFitGate,
      );
      return formatTableRow([
        videoCode,
        tierName,
        unsyncedJobs.length,
        ...SYNC_FIT_GATES.map(syncFitGate => gateCounts[syncFitGate] ?? 0),
      ]);
    },
  );

const buildDiagnosticsSection = helperChain => {
  const [poolConsensusTier] = helperChain.consensusTiers;
  return [
    '## Failed gates (sync metrics v2 §8)',
    '',
    'Unsynced jobs per video and per failed gate, on each tier’s chain domain; they decide nothing.',
    '',
    formatTableRow(GATE_HEADER),
    formatTableRule(GATE_HEADER.length),
    ...buildGateRows(
      SyncReferenceMode.EXACT_NAME,
      helperChain.exactNameTier.judgedJobs,
    ),
    ...buildGateRows(
      toConsensusTierName(poolConsensusTier.corroboratorMin),
      poolConsensusTier.judgedJobs,
    ),
    '',
    '## Hashless key check (sync metrics v2 §8)',
    '',
    HASHLESS_KEY_LINE,
    '',
  ];
};

const formatJobListFailures = (listName, syncJobs) =>
  formatEngineFailures({
    listName,
    jobCount: syncJobs.length,
    ...summarizeEngineFailures(syncJobs),
  });

const buildEngineFailureSection = ({
  thresholdJobs,
  helperChain,
  capChains,
  sensitivityChain,
  fitsTextJobs,
}) => [
  '## Engine failures',
  '',
  formatJobListFailures('threshold run', thresholdJobs),
  ...listNamedTiers(helperChain).map(({tierName, judgedJobs}) =>
    formatJobListFailures(tierName, judgedJobs),
  ),
  ...capChains.map(capChain =>
    formatJobListFailures(
      `download cap ${capChain.helperFileCap}`,
      listChainJobs(capChain),
    ),
  ),
  formatJobListFailures(
    'sensitivity run',
    uniqBy(
      sensitivityChain.consensusTiers.flatMap(({judgedJobs}) => judgedJobs),
      toHelperPairKey,
    ),
  ),
  formatJobListFailures(SyncReferenceMode.FITS_TEXT, fitsTextJobs),
  '',
];

const listHelperPrivateValues = ({videos, helperFilesByCase}) => [
  ...videos.flatMap(video => [
    video.videoFilename,
    ...video.candidates.flatMap(candidate => [
      candidate.candidateId,
      ...candidate.releaseNames,
    ]),
  ]),
  ...[...helperFilesByCase.values()]
    .flat()
    .flatMap(helperFile => [
      helperFile.candidateId,
      ...helperFile.releaseNames,
    ]),
];

const readManifestSha256 = async helperDatasetRoot =>
  sha256(await readFile(join(helperDatasetRoot, HELPER_MANIFEST_FILE_NAME)));

export const runSyncHelperTiersCommand = async ({
  atlasRoot,
  codenames,
  commandOptions,
  writeLine,
  reportsDir = REPORTS_DIR,
}) => {
  const reportDate = commandOptions['report-date'];
  const engineName = commandOptions.engine;
  const helperDatasetRoot = commandOptions['helper-dataset'];
  const engine = loadSyncEngine(commandOptions);
  const [
    videos,
    helperFilesByCase,
    manifestSha256,
    runFingerprint,
    reportPrivateValues,
  ] = await Promise.all([
    readSyncVideos({atlasRoot, codenames}),
    readHelperLanguageDataset({helperDatasetRoot}),
    readManifestSha256(helperDatasetRoot),
    readRunFingerprint(atlasRoot, {metricsPath: SYNC_METRICS_V2_PATH}),
    readReportPrivateValues({atlasRoot, codenames}),
  ]);
  const tierContext = createHelperTierContext({
    videos,
    helperFilesByCase,
    engine,
  });
  const aloneJobs = await runAloneTiers(tierContext);
  const thresholdJobs = uniqBy(
    [...aloneJobs.exactNameJobs, ...aloneJobs.consensusJobs].filter(
      isCrossLanguagePair,
    ),
    toHelperPairKey,
  );
  const {setResults, acceptedSet} = scoreThresholdRun(thresholdJobs);
  const crossLanguageThresholds = acceptedSet?.thresholds ?? null;
  const [helperChain, capChains, sensitivityChain, fitsTextJobs] =
    await Promise.all([
      scoreHelperChain({tierContext, crossLanguageThresholds}),
      Promise.all(
        HELPER_FILE_CAPS.map(helperFileCap =>
          scoreHelperChain({
            tierContext,
            crossLanguageThresholds,
            helperFileCap,
          }),
        ),
      ),
      scoreHelperChain({
        tierContext,
        crossLanguageThresholds,
        consensusTimingSettings: SENSITIVITY_TIMING_SETTINGS,
      }),
      runFitsTextJobs(tierContext),
    ]);
  const aloneTiers = {
    exactNameTier: scoreHelperTier(
      judgeHelperJobs(aloneJobs.exactNameJobs, crossLanguageThresholds),
    ),
    consensusTier: scoreHelperTier(
      judgeHelperJobs(aloneJobs.consensusJobs, crossLanguageThresholds),
    ),
  };
  const markdown = [
    ...buildRunHeader({
      title: `Sync helper tiers: ${engineName}`,
      reportDate,
      runFingerprint,
      syncMetricsVersion: SYNC_METRICS_VERSION,
      runLines: [
        `Helper dataset manifest SHA-256: ${manifestSha256}`,
        `Engine: ${engineName}.`,
        'Runs: 1.',
      ],
    }),
    ...buildChainSection(helperChain),
    ...buildAloneSection({aloneTiers, fitsTextJobs}),
    ...buildThresholdSection({thresholdJobs, setResults, acceptedSet}),
    ...buildCapSection(capChains),
    ...buildSensitivitySection(sensitivityChain),
    ...buildDiagnosticsSection(helperChain),
    ...buildEngineFailureSection({
      thresholdJobs,
      helperChain,
      capChains,
      sensitivityChain,
      fitsTextJobs,
    }),
    ...buildVideoTable({videos, syncJobs: listChainJobs(helperChain)}),
    ...buildCorpusLimits(HELPER_CORPUS_LIMIT_LINES),
  ].join('\n');
  const reportPath = await writeReport({
    reportsDir,
    reportDate,
    reportName: `${REPORT_NAME_PREFIX}-${engineName}`,
    markdown,
    privateValues: [
      ...new Set([
        ...reportPrivateValues,
        ...listHelperPrivateValues({videos, helperFilesByCase}),
      ]),
    ].filter(Boolean),
  });
  writeLine(`report: ${reportPath}`);
  return reportPath;
};
