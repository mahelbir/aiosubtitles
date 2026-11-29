import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {runSyncVerdictsCommand} from '../../src/commands/sync-verdicts.js';
import {SYNC_FIT_THRESHOLD_GRID} from '../../src/sync/sync-decisions.js';
import {FIXTURE_PRIVATE_VALUES} from '../support/atlas-fixture.js';
import {
  copySyncAtlasFixture,
  SYNC_FIXTURE_PRIVATE_FRAGMENTS,
} from '../support/sync-atlas-fixture.js';

const REPORT_DATE = '2026-11-29';

let atlasRoot;
let workRoot;
let reportPath;
let reportText;

beforeAll(async () => {
  [atlasRoot, workRoot] = await Promise.all([
    copySyncAtlasFixture(),
    mkdtemp(join(tmpdir(), 'sync-verdicts-')),
  ]);
  reportPath = await runSyncVerdictsCommand({
    atlasRoot,
    commandOptions: {engine: 'own-split', 'report-date': REPORT_DATE},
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

describe('runSyncVerdictsCommand', () => {
  it('writes the verdict report under the report date', () => {
    expect(reportPath).toBe(
      join(workRoot, 'reports', `${REPORT_DATE}-sync-verdicts-own-split.md`),
    );
  });

  it('reports every threshold set of the grid', () => {
    for (const {setName} of SYNC_FIT_THRESHOLD_GRID) {
      expect(reportText).toContain(`| ${setName} |`);
    }
  });

  it('names the accepted threshold set or says none passed', () => {
    expect(reportText).toMatch(/^Accepted threshold set: .+\.$/m);
  });

  it('reports tier 2 and tier 3 at every measured minimum', () => {
    expect(reportText).toMatch(/^\| tier-2 \|/m);
    for (const familySizeMin of [2, 3, 4]) {
      expect(reportText).toMatch(
        new RegExp(`^\\| tier-3 \\(min ${familySizeMin}\\) \\|`, 'm'),
      );
    }
  });

  it('runs tier jobs against a same-family release and the largest time family', () => {
    expect(reportText).toMatch(/^\| tier-2 \| 1 \|/m);
    expect(reportText).toMatch(/^\| tier-3 \(min 2\) \| 1 \| 1 \| 0 \|/m);
    expect(reportText).toMatch(/^\| tier-3 \(min 3\) \| 0 \|/m);
  });

  it('prints the engine failures of every job list', () => {
    expect(reportText).toContain(
      '- Engine failures, threshold run: 0 of 4 jobs.',
    );
    expect(reportText).toContain('- Engine failures, tier-2: 0 of 1 jobs.');
    for (const familySizeMin of [2, 3, 4]) {
      expect(reportText).toMatch(
        new RegExp(
          `^- Engine failures, tier-3 \\(min ${familySizeMin}\\): 0 of [01] jobs\\.$`,
          'm',
        ),
      );
    }
  });

  it('says which tier-3 minimum ships, or that tier 3 does not ship', () => {
    expect(reportText).toMatch(/^Tier 3: does not ship\.$/m);
    expect(reportText).toMatch(/^Tier 2: does not ship\.$/m);
  });

  it('holds no release name, file name, hash, candidate id or url', () => {
    for (const privateValue of [
      ...FIXTURE_PRIVATE_VALUES,
      ...SYNC_FIXTURE_PRIVATE_FRAGMENTS,
    ]) {
      expect(reportText).not.toContain(privateValue);
    }
  });
});
