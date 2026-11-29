import {describe, expect, it} from 'vitest';
import {
  assertSyncRunScored,
  hasEveryJobFailed,
  readFirstEngineError,
  summarizeEngineFailures,
  SyncRunError,
} from '../../src/sync/sync-run-failures.js';

const toSyncJob = engineErrorMessage => ({
  hasEngineFailed: engineErrorMessage !== null,
  engineErrorMessage,
});

describe('assertSyncRunScored', () => {
  it('passes a run in which one job ran', () => {
    expect(() =>
      assertSyncRunScored([toSyncJob('The engine failed.'), toSyncJob(null)]),
    ).not.toThrow();
  });

  it('refuses a run in which every job failed, with the first message', () => {
    expect(() =>
      assertSyncRunScored([
        toSyncJob('spawn /no/such/alass ENOENT'),
        toSyncJob('second'),
      ]),
    ).toThrow(
      new SyncRunError(
        'Every sync job failed, so nothing is scored (first failure: spawn /no/such/alass ENOENT).',
      ),
    );
  });
});

describe('readFirstEngineError', () => {
  it('keeps the first failure message of a run', () => {
    expect(
      readFirstEngineError([
        {hasEngineFailed: false, engineErrorMessage: null},
        {hasEngineFailed: true, engineErrorMessage: 'first'},
        {hasEngineFailed: true, engineErrorMessage: 'second'},
      ]),
    ).toBe('first');
  });

  it('gives null for a run without failures', () => {
    expect(readFirstEngineError([])).toBeNull();
  });
});

describe('hasEveryJobFailed', () => {
  it('holds for a job list in which every job failed', () => {
    expect(hasEveryJobFailed([toSyncJob('timeout')])).toBe(true);
  });

  it('fails for an empty list or one with a scored job', () => {
    expect(hasEveryJobFailed([])).toBe(false);
    expect(hasEveryJobFailed([toSyncJob('timeout'), toSyncJob(null)])).toBe(
      false,
    );
  });
});

describe('summarizeEngineFailures', () => {
  it('counts the failures and hides absolute paths in the first message', () => {
    expect(
      summarizeEngineFailures([
        toSyncJob(null),
        toSyncJob('spawn /Users/someone/bin/alass ENOENT'),
        toSyncJob('second'),
      ]),
    ).toEqual({
      engineFailureCount: 2,
      firstEngineErrorMessage: 'spawn <path> ENOENT',
    });
  });

  it.each(['and/or', '24000/1001', 'bin/alass', 'http://h/x'])(
    'leaves the non-absolute path text %s unchanged',
    message => {
      expect(
        summarizeEngineFailures([toSyncJob(`failed at ${message} here`)])
          .firstEngineErrorMessage,
      ).toBe(`failed at ${message} here`);
    },
  );

  it.each([
    ['/opt/alass', 'spawn <path> ENOENT'],
    ["'/tmp/sync-x/out.srt'", "spawn '<path>' ENOENT"],
  ])('masks the absolute path %s', (absolutePath, maskedMessage) => {
    expect(
      summarizeEngineFailures([toSyncJob(`spawn ${absolutePath} ENOENT`)])
        .firstEngineErrorMessage,
    ).toBe(maskedMessage);
  });

  it('gives no message without a failure', () => {
    expect(summarizeEngineFailures([toSyncJob(null)])).toEqual({
      engineFailureCount: 0,
      firstEngineErrorMessage: null,
    });
  });
});
