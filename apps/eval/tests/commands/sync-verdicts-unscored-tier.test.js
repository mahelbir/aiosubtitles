import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {alignCuesEngine} from '@repo/subtitle-core/sync/align-cues.js';
import {runSyncVerdictsCommand} from '../../src/commands/sync-verdicts.js';
import {
  copySyncAtlasFixture,
  SYNC_FIXTURE_SHIFT_MS,
} from '../support/sync-atlas-fixture.js';
import {buildTruthPairs} from '../sync/helpers/sync-cues.js';

const TIER_TWO_REFERENCE_START_MS =
  buildTruthPairs(1)[0][0] + SYNC_FIXTURE_SHIFT_MS;
const TIER_FAILURE_MESSAGE = 'The alass sync engine timed out.';

vi.mock(
  '@repo/tooling/subtitle-sync/subtitle-sync-engines.js',
  async importOriginal => ({
    ...(await importOriginal()),
    getSubtitleSyncEngine: () => async engineInput => {
      if (
        engineInput.hasReferenceText &&
        engineInput.referenceCues[0].startMs === TIER_TWO_REFERENCE_START_MS
      ) {
        throw new Error(TIER_FAILURE_MESSAGE);
      }
      return alignCuesEngine(engineInput);
    },
  }),
);

let atlasRoot;
let workRoot;

beforeEach(async () => {
  [atlasRoot, workRoot] = await Promise.all([
    copySyncAtlasFixture(),
    mkdtemp(join(tmpdir(), 'sync-verdicts-unscored-')),
  ]);
});

afterEach(async () => {
  await Promise.all([
    rm(atlasRoot, {recursive: true, force: true}),
    rm(workRoot, {recursive: true, force: true}),
  ]);
});

describe('runSyncVerdictsCommand with a failing tier', () => {
  it('writes the report and marks the tier whose every job failed as not scored', async () => {
    const reportPath = await runSyncVerdictsCommand({
      atlasRoot,
      commandOptions: {engine: 'own-split', 'report-date': '2026-11-30'},
      writeLine: () => {},
      reportsDir: join(workRoot, 'reports'),
    });
    const reportText = await readFile(reportPath, 'utf8');
    expect(reportText).toMatch(
      new RegExp(
        `^\\| tier-2 \\| 1 \\|.*\\| not scored: ${TIER_FAILURE_MESSAGE} \\|$`,
        'm',
      ),
    );
    expect(reportText).toContain(
      '- Engine failures, threshold run: 0 of 4 jobs.',
    );
    expect(reportText).toContain(
      `- Engine failures, tier-2: 1 of 1 jobs; first: ${TIER_FAILURE_MESSAGE}.`,
    );
    expect(reportText).toMatch(/^Tier 2: does not ship\.$/m);
  });
});
