import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterAll, beforeAll, describe, expect, it, vi} from 'vitest';
import {SubtitleSyncFitGate} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {
  checkSyncFit,
  SUBTITLE_SYNC_FIT_THRESHOLDS,
} from '@repo/subtitle-core/sync/check-sync-fit.js';
import {IDENTITY_TIMING_MAP} from '@repo/subtitle-core/sync/timing-map.js';
import {runSyncHelperTiersCommand} from '../../src/commands/sync-helper-tiers.js';
import {
  readReportSection,
  toEnglishCues,
  writeHelperDataset,
} from '../support/helper-dataset-fixture.js';
import {
  copySyncAtlasFixture,
  SYNC_FIXTURE_SHIFT_MS,
} from '../support/sync-atlas-fixture.js';
import {
  buildTruthPairs,
  shiftCues,
  toSpokenCues,
} from '../sync/helpers/sync-cues.js';

vi.mock(
  '../../src/sync/engines/subtitle-sync-engines.js',
  async importOriginal => ({
    ...(await importOriginal()),
    getSubtitleSyncEngine: () => async () => IDENTITY_TIMING_MAP,
  }),
);

const EXPECTED_FAILED_GATES = checkSyncFit({
  correctedCues: shiftCues(
    toSpokenCues(buildTruthPairs(80)),
    SYNC_FIXTURE_SHIFT_MS,
  ),
  referenceCues: toEnglishCues(buildTruthPairs(81), 0),
  hasReferenceText: true,
  thresholds: SUBTITLE_SYNC_FIT_THRESHOLDS,
}).failedGates;

const toGateRow = tierName =>
  `| V90 | ${tierName} | 1 | ${SubtitleSyncFitGate.values
    .map(syncFitGate => (EXPECTED_FAILED_GATES.includes(syncFitGate) ? 1 : 0))
    .join(' | ')} |`;

let atlasRoot;
let workRoot;
let reportText;

beforeAll(async () => {
  [atlasRoot, workRoot] = await Promise.all([
    copySyncAtlasFixture(),
    mkdtemp(join(tmpdir(), 'sync-helper-tiers-unsynced-')),
  ]);
  const helperDatasetRoot = join(workRoot, 'helper-language');
  await writeHelperDataset(helperDatasetRoot);
  const reportPath = await runSyncHelperTiersCommand({
    atlasRoot,
    commandOptions: {
      engine: 'own-split',
      'report-date': '2026-12-03',
      'helper-dataset': helperDatasetRoot,
    },
    writeLine: () => {},
    reportsDir: join(workRoot, 'reports'),
  });
  reportText = await readFile(reportPath, 'utf8');
});

afterAll(async () => {
  await Promise.all([
    rm(atlasRoot, {recursive: true, force: true}),
    rm(workRoot, {recursive: true, force: true}),
  ]);
});

describe('runSyncHelperTiersCommand with an engine that leaves the cues unchanged', () => {
  it('does not ship exact name and scores consensus on every video', () => {
    const chainSection = readReportSection(
      reportText,
      'Helper tier chain (sync metrics v2 §6)',
    );
    expect(chainSection).toMatch(
      /^\| exact-name \| 1 \| 0 \| 0 \|.*\| no \|$/m,
    );
    expect(chainSection).toMatch(
      /^\| consensus \(m 1\) \| 1 \| 0 \| 0 \|.*\| no \|$/m,
    );
    expect(chainSection).toContain('Exact release name: does not ship.');
    expect(chainSection).toContain('Strict consensus: does not ship.');
  });

  it('counts the unsynced job under each gate it failed', () => {
    expect(EXPECTED_FAILED_GATES.length).toBeGreaterThan(0);
    const gateSection = readReportSection(
      reportText,
      'Failed gates (sync metrics v2 §8)',
    );
    expect(gateSection).toContain(toGateRow('exact-name'));
    expect(gateSection).toContain(toGateRow('consensus (m 1)'));
  });

  it('scores the sensitivity run on every video', () => {
    const sensitivitySection = readReportSection(
      reportText,
      'Time-family sensitivity (sync metrics v2 §8)',
    );
    expect(sensitivitySection).toContain(
      '| consensus (m 1) | 1 | 0 | 0 | 0 | 1 | 0 | 0 | 0 |',
    );
  });
});
