import {describe, expect, it, vi} from 'vitest';
import {
  SUBTITLE_SYNC_BINARY_TIMEOUT_MS,
  runSyncBinary,
} from '../../../src/sync/engines/run-sync-binary.js';
import {
  FAKE_LAPSE_PATH,
  useFakeSyncBinary,
} from '../helpers/fake-sync-binary.js';

describe('runSyncBinary', () => {
  const fakeBinary = useFakeSyncBinary();

  it('caps a run at one minute', () => {
    expect(SUBTITLE_SYNC_BINARY_TIMEOUT_MS).toBe(60_000);
  });

  it('kills a binary that outlives its ceiling without a caller signal', async () => {
    vi.stubEnv('SUBTITLE_SYNC_FIXTURE_SLEEP', 'true');
    await expect(
      runSyncBinary({
        binaryPath: FAKE_LAPSE_PATH,
        binaryArguments: ['reference.srt', 'candidate.srt'],
        timeoutMs: 300,
      }),
    ).rejects.toMatchObject({
      name: 'AbortError',
      cause: {name: 'TimeoutError'},
    });
    expect(fakeBinary.readRuns()).toHaveLength(1);
  });

  it('still stops at the caller signal before the ceiling', async () => {
    vi.stubEnv('SUBTITLE_SYNC_FIXTURE_SLEEP', 'true');
    const abortController = new AbortController();
    const binaryRun = runSyncBinary({
      binaryPath: FAKE_LAPSE_PATH,
      binaryArguments: ['reference.srt', 'candidate.srt'],
      signal: abortController.signal,
    });
    setTimeout(() => abortController.abort(new Error('Stopped.')), 300);
    await expect(binaryRun).rejects.toMatchObject({
      name: 'AbortError',
      cause: {message: 'Stopped.'},
    });
  });
});
