import {mkdtemp, readFile, rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {EvalUsageError, parseEvalArgs} from '../../src/cli-args.js';
import {runSyncHelperTiersCommand} from '../../src/commands/sync-helper-tiers.js';
import {FIXTURE_PRIVATE_VALUES} from '../support/atlas-fixture.js';
import {
  HELPER_FIXTURE_FILE_IDS as HELPER_FILE_IDS,
  HELPER_FIXTURE_RELEASE_NAME as HELPER_RELEASE_NAME,
  readReportSection,
  writeHelperDataset,
} from '../support/helper-dataset-fixture.js';
import {
  copySyncAtlasFixture,
  SYNC_FIXTURE_PRIVATE_FRAGMENTS,
} from '../support/sync-atlas-fixture.js';

const REPORT_DATE = '2026-12-03';

let atlasRoot;
let workRoot;
let reportPath;
let reportText;

beforeAll(async () => {
  [atlasRoot, workRoot] = await Promise.all([
    copySyncAtlasFixture(),
    mkdtemp(join(tmpdir(), 'sync-helper-tiers-')),
  ]);
  const helperDatasetRoot = join(workRoot, 'helper-language');
  await writeHelperDataset(helperDatasetRoot);
  reportPath = await runSyncHelperTiersCommand({
    atlasRoot,
    commandOptions: {
      engine: 'own-split',
      'report-date': REPORT_DATE,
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

describe('runSyncHelperTiersCommand', () => {
  it('writes the helper-tier report under the report date', () => {
    expect(reportPath).toBe(
      join(
        workRoot,
        'reports',
        `${REPORT_DATE}-sync-helper-tiers-own-split.md`,
      ),
    );
  });

  it('records the v2 metrics and the helper manifest digest in the header', () => {
    expect(reportText).toMatch(/^- Sync metrics: v2\. /m);
    expect(reportText).toMatch(
      /^- Helper dataset manifest SHA-256: [0-9a-f]{64}$/m,
    );
  });

  it('prints the chain, threshold, cap and diagnostics sections', () => {
    for (const sectionTitle of [
      '## Helper tier chain (sync metrics v2 §6)',
      '## Each tier alone (sync metrics v2 §6.8)',
      '## Cross-language fit thresholds (sync metrics v2 §5)',
      '## Download cap (sync metrics v2 §7)',
      '## Time-family sensitivity (sync metrics v2 §8)',
      '## Failed gates (sync metrics v2 §8)',
      '## Engine failures',
      '## Videos',
      '## Corpus limits',
    ]) {
      expect(reportText).toContain(sectionTitle);
    }
  });

  it('ships exact name and leaves consensus without jobs on its chain domain', () => {
    expect(reportText).toMatch(/^\| exact-name \| 1 \| 1 \| 0 \|.*\| yes \|$/m);
    for (const corroboratorMin of [1, 2, 3]) {
      expect(reportText).toMatch(
        new RegExp(
          `^\\| consensus \\(m ${corroboratorMin}\\) \\| 0 \\|.*\\| no jobs \\|$`,
          'm',
        ),
      );
    }
    expect(reportText).toMatch(/^Exact release name: ships\.$/m);
    expect(reportText).toMatch(/^Strict consensus: does not ship\.$/m);
  });

  it('scores consensus alone on every video where it picks a reference, with no ship cell', () => {
    const aloneSection = readReportSection(
      reportText,
      'Each tier alone (sync metrics v2 §6.8)',
    );
    expect(aloneSection).not.toContain('Ships');
    expect(aloneSection).toMatch(
      /^\| consensus \(m 1\) \| 1 \| 1 \| 0 \| 0\.000 \| 1 \| 1 \| 1 \| 0 \| 0\.000 \| 1 \|$/m,
    );
  });

  it('scores the sensitivity run on the empty consensus chain domain', () => {
    const sensitivitySection = readReportSection(
      reportText,
      'Time-family sensitivity (sync metrics v2 §8)',
    );
    for (const corroboratorMin of [1, 2, 3]) {
      expect(sensitivitySection).toContain(
        `| consensus (m ${corroboratorMin}) | 0 | 0 | 0 | 0 | 0 | 0 | 0 | 0 |`,
      );
    }
  });

  it('picks the smallest cap whose decisions match ten files', () => {
    expect(reportText).toMatch(/^\| 3 \| yes \| — \| yes \|$/m);
    expect(reportText).toContain('Download cap: 3 helper files.');
  });

  it('pools the cross-language pair once in the threshold run', () => {
    expect(reportText).toContain(
      '- Engine failures, threshold run: 0 of 1 jobs.',
    );
    expect(reportText).toMatch(/^Accepted cross-language set: .+\.$/m);
  });

  it('prints the hashless key line', () => {
    expect(reportText).toContain(
      'The player-request dataset holds no stream with both a torrent title and a file name, so the hashless key check cannot run.',
    );
  });

  it('holds no release name, file name, hash, candidate id or helper id', () => {
    for (const privateValue of [
      ...FIXTURE_PRIVATE_VALUES,
      ...SYNC_FIXTURE_PRIVATE_FRAGMENTS,
      ...HELPER_FILE_IDS,
      HELPER_RELEASE_NAME,
      'V90/h',
    ]) {
      expect(reportText).not.toContain(privateValue);
    }
  });
});

describe('runSyncHelperTiersCommand without a cross-language pair', () => {
  it('prints no jobs for the threshold run and keeps the shipped set', async () => {
    const committedReportPath = await runSyncHelperTiersCommand({
      atlasRoot,
      commandOptions: {
        engine: 'own-split',
        'report-date': REPORT_DATE,
        'helper-dataset': join(
          import.meta.dirname,
          '..',
          'fixtures',
          'helper-language-mini',
        ),
      },
      writeLine: () => {},
      reportsDir: join(workRoot, 'committed-fixture-reports'),
    });
    const committedReportText = await readFile(committedReportPath, 'utf8');
    expect(committedReportText).toContain('Threshold run: no jobs.');
    expect(committedReportText).toContain(
      'Accepted cross-language set: none, the shipped set applies.',
    );
    for (const helperFileId of HELPER_FILE_IDS) {
      expect(committedReportText).not.toContain(helperFileId);
    }
  });
});

describe('parseEvalArgs for sync-helper-tiers', () => {
  const baseArgs = [
    'sync-helper-tiers',
    '--atlas',
    '/data/atlas',
    '--engine',
    'own-split',
    '--report-date',
    REPORT_DATE,
  ];

  it('refuses a missing helper dataset', () => {
    expect(() => parseEvalArgs(baseArgs)).toThrow(EvalUsageError);
    expect(() => parseEvalArgs(baseArgs)).toThrow(
      '--helper-dataset is required.',
    );
  });

  it('refuses a relative helper dataset and reads an absolute one', () => {
    expect(() =>
      parseEvalArgs([...baseArgs, '--helper-dataset', 'rel/path']),
    ).toThrow('--helper-dataset must be an absolute path.');
    expect(
      parseEvalArgs([...baseArgs, '--helper-dataset', '/data/helper'])
        .commandOptions['helper-dataset'],
    ).toBe('/data/helper');
  });
});
