import {createHash} from 'node:crypto';
import {mkdtemp, readdir, readFile, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, beforeEach, describe, expect, it} from 'vitest';
import {EvalUsageError, parseEvalArgs} from '../../src/cli-args.js';
import {runEvalCli} from '../../src/cli.js';
import {runSyncBakeoffCommand} from '../../src/commands/sync-bakeoff.js';
import {METRICS_LOCK_PAIRS} from '../../src/eval-paths.js';
import {MetricsLockError} from '../../src/metrics-lock.js';
import {SyncRunError} from '../../src/sync/sync-run-failures.js';
import {FIXTURE_PRIVATE_VALUES} from '../support/atlas-fixture.js';
import {
  copySyncAtlasFixture,
  SYNC_FIXTURE_PRIVATE_FRAGMENTS,
} from '../support/sync-atlas-fixture.js';

const REPORT_DATE = '2026-11-29';
const REPORT_FILE_NAME = `${REPORT_DATE}-sync-bakeoff-own-split.md`;
const PRIMARY_PATTERN = /^Primary score[^:]*: (\d\.\d{3})/m;

let atlasRoot;
let workRoot;

beforeEach(async () => {
  [atlasRoot, workRoot] = await Promise.all([
    copySyncAtlasFixture(),
    mkdtemp(join(tmpdir(), 'sync-bakeoff-')),
  ]);
});

afterEach(async () => {
  await Promise.all([
    rm(atlasRoot, {recursive: true, force: true}),
    rm(workRoot, {recursive: true, force: true}),
  ]);
});

const runBakeoff = async () => {
  const writtenLines = [];
  const reportPath = await runSyncBakeoffCommand({
    atlasRoot,
    commandOptions: {engine: 'own-split', 'report-date': REPORT_DATE},
    writeLine: line => writtenLines.push(line),
    reportsDir: join(workRoot, 'reports'),
    outDir: join(workRoot, 'out'),
  });
  return {
    reportPath,
    writtenLines,
    reportText: await readFile(reportPath, 'utf8'),
  };
};

describe('runSyncBakeoffCommand', () => {
  it('writes the engine report under the report date', async () => {
    const {reportPath, writtenLines} = await runBakeoff();
    expect(reportPath).toBe(join(workRoot, 'reports', REPORT_FILE_NAME));
    expect(writtenLines).toEqual([`report: ${reportPath}`]);
  });

  it('scores the re-timed constant shift as in sync', async () => {
    const {reportText} = await runBakeoff();
    const [, primaryScore] = PRIMARY_PATTERN.exec(reportText);
    expect(Number(primaryScore)).toBeGreaterThanOrEqual(0.95);
  });

  it('reports both reference modes, the classes and the corpus limits', async () => {
    const {reportText} = await runBakeoff();
    expect(reportText).toMatch(/^\| truth \|/m);
    expect(reportText).toMatch(/^\| fits-text \|/m);
    expect(reportText).toMatch(/^\| constant \|/m);
    expect(reportText).toContain('Runs: 3.');
    expect(reportText).toContain('two candidates and on synthetic tests');
    expect(reportText).toMatch(/^\| V90 \| passed \|/m);
  });

  it('names the winner among the engines run on the same date', async () => {
    const {reportText} = await runBakeoff();
    expect(reportText).toContain('Winner: own-split.');
    expect(await readdir(join(workRoot, 'out'))).toEqual([
      `${REPORT_DATE}-sync-bakeoff-own-split.json`,
    ]);
  });

  it('reports the degraded fits over the fits jobs', async () => {
    const {reportText} = await runBakeoff();
    expect(reportText).toContain('- Degraded fits: 0 of 1 fits jobs.');
  });

  it('compares only the summaries of the same corpus and code', async () => {
    await runBakeoff();
    const summaryPath = join(
      workRoot,
      'out',
      `${REPORT_DATE}-sync-bakeoff-own-split.json`,
    );
    const ownSummary = JSON.parse(await readFile(summaryPath, 'utf8'));
    await Promise.all([
      writeFile(
        join(workRoot, 'out', `${REPORT_DATE}-sync-bakeoff-lapse.json`),
        JSON.stringify({...ownSummary, engineName: 'lapse', primaryScore: 0.1}),
      ),
      writeFile(
        join(workRoot, 'out', `${REPORT_DATE}-sync-bakeoff-alass.json`),
        JSON.stringify({
          ...ownSummary,
          engineName: 'alass',
          primaryScore: 1,
          codeFingerprint: {
            ...ownSummary.codeFingerprint,
            evalSourceTree: 'f'.repeat(40),
          },
        }),
      ),
    ]);
    const {reportText} = await runBakeoff();
    expect(reportText).toMatch(/^\| lapse \| 0\.100 \|/m);
    expect(reportText).not.toMatch(/^\| alass \|/m);
    expect(reportText).toContain(
      'Skipped summaries (another corpus or code): alass.',
    );
    expect(reportText).toContain('Winner: own-split.');
  });

  it('refuses to report a run in which every engine call failed', async () => {
    const run = runSyncBakeoffCommand({
      atlasRoot,
      commandOptions: {
        engine: 'alass',
        'alass-binary': join(workRoot, 'no-such-alass'),
        'report-date': REPORT_DATE,
      },
      writeLine: () => {},
      reportsDir: join(workRoot, 'reports'),
      outDir: join(workRoot, 'out'),
    });
    await expect(run).rejects.toBeInstanceOf(SyncRunError);
    await expect(run).rejects.toThrow(/^Every sync job failed/);
    await expect(readdir(join(workRoot, 'reports'))).rejects.toThrow();
  });

  it('holds no release name, file name, hash, candidate id or url', async () => {
    const {reportText} = await runBakeoff();
    for (const privateValue of [
      ...FIXTURE_PRIVATE_VALUES,
      ...SYNC_FIXTURE_PRIVATE_FRAGMENTS,
    ]) {
      expect(reportText).not.toContain(privateValue);
    }
  });
});

describe('sync command lock', () => {
  it('refuses to run while sync-metrics.md has no matching lock', async () => {
    const syncMetricsPath = join(workRoot, 'sync-metrics.md');
    await writeFile(syncMetricsPath, '# Sync metrics\n', 'utf8');
    const [rankingPair] = METRICS_LOCK_PAIRS;
    const run = runEvalCli({
      argv: [
        'sync-bakeoff',
        '--atlas',
        atlasRoot,
        '--engine',
        'own-split',
        '--report-date',
        REPORT_DATE,
      ],
      writeLine: () => {},
      metricsLockPairs: [
        rankingPair,
        {
          metricsPath: syncMetricsPath,
          lockPath: join(workRoot, 'sync-metrics.lock'),
        },
      ],
    });
    await expect(run).rejects.toBeInstanceOf(MetricsLockError);
    await expect(run).rejects.toThrow(
      'sync-metrics.md does not match sync-metrics.lock.',
    );
  });

  it('runs once the sync metrics file matches its lock', async () => {
    const syncMetricsText = '# Sync metrics\n';
    const syncMetricsPath = join(workRoot, 'sync-metrics.md');
    const syncLockPath = join(workRoot, 'sync-metrics.lock');
    await Promise.all([
      writeFile(syncMetricsPath, syncMetricsText, 'utf8'),
      writeFile(
        syncLockPath,
        `${createHash('sha256').update(syncMetricsText).digest('hex')}  sync-metrics.md\n`,
        'utf8',
      ),
    ]);
    await expect(
      runEvalCli({
        argv: ['inspect', '--atlas', atlasRoot],
        writeLine: () => {},
        metricsLockPairs: [
          METRICS_LOCK_PAIRS[0],
          {metricsPath: syncMetricsPath, lockPath: syncLockPath},
        ],
      }),
    ).resolves.toBeUndefined();
  });
});

describe('sync command arguments', () => {
  const baseArgs = ['--atlas', '/data/atlas', '--report-date', REPORT_DATE];

  it('reads the engine and the report date', () => {
    expect(
      parseEvalArgs(['sync-bakeoff', ...baseArgs, '--engine', 'own-split']),
    ).toEqual({
      command: 'sync-bakeoff',
      atlasRoot: '/data/atlas',
      commandOptions: {engine: 'own-split', 'report-date': REPORT_DATE},
    });
  });

  it('reads an engine binary path', () => {
    expect(
      parseEvalArgs([
        'sync-verdicts',
        ...baseArgs,
        '--engine',
        'alass',
        '--alass-binary',
        '/opt/alass',
      ]).commandOptions,
    ).toEqual({
      engine: 'alass',
      'alass-binary': '/opt/alass',
      'report-date': REPORT_DATE,
    });
  });

  it('rejects an unknown engine', () => {
    expect(() =>
      parseEvalArgs(['sync-bakeoff', ...baseArgs, '--engine', 'subsync']),
    ).toThrow(
      new EvalUsageError('--engine must be one of own-split, alass, lapse.'),
    );
  });

  it('rejects a binary engine without its binary path', () => {
    expect(() =>
      parseEvalArgs(['sync-bakeoff', ...baseArgs, '--engine', 'lapse']),
    ).toThrow(new EvalUsageError('--lapse-binary is required.'));
  });

  it('rejects a relative binary path', () => {
    expect(() =>
      parseEvalArgs([
        'sync-bakeoff',
        ...baseArgs,
        '--engine',
        'alass',
        '--alass-binary',
        'alass',
      ]),
    ).toThrow(new EvalUsageError('--alass-binary must be an absolute path.'));
  });
});
