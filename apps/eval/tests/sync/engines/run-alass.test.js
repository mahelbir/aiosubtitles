import {dirname} from 'node:path';
import {describe, expect, it, vi} from 'vitest';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {timingMapSchema} from '@repo/shared/schemas/timing-map.js';
import {IDENTITY_TIMING_MAP} from '@repo/subtitle-core/sync/timing-map.js';
import {createAlassEngine} from '../../../src/sync/engines/run-alass.js';
import {
  FAKE_ALASS_PATH,
  cueTrackOf,
  useFakeSyncBinary,
} from '../helpers/fake-sync-binary.js';

const candidateCues = cueTrackOf();
const referenceCues = cueTrackOf({firstStartMs: 3500});

const runAlass = (behaviour, engineInput = {}) => {
  vi.stubEnv('SUBTITLE_SYNC_FIXTURE_BEHAVIOUR', behaviour);
  return createAlassEngine({binaryPath: FAKE_ALASS_PATH})({
    candidateCues,
    referenceCues,
    hasReferenceText: true,
    ...engineInput,
  });
};

describe('createAlassEngine', () => {
  const fakeBinary = useFakeSyncBinary();

  it('reads a whole-file move as a shift', async () => {
    const timingMap = await runAlass('shift');
    expect(timingMap).toEqual({
      kind: TimingMapKind.SHIFT,
      rate: 1,
      pieces: [{startMs: 0, shiftMs: 1500}],
    });
    expect(fakeBinary.haveTemporaryFilesGone()).toBe(true);
  });

  it('cuts pieces where the shift jumps', async () => {
    const timingMap = await runAlass('pieces');
    expect(timingMap).toEqual({
      kind: TimingMapKind.PIECES,
      rate: 1,
      pieces: [
        {startMs: 0, shiftMs: 1000},
        {startMs: 32_000, shiftMs: 3000},
      ],
    });
    expect(timingMapSchema.safeParse(timingMap).error).toBe(undefined);
  });

  it('fits the frame rate that explains a stretched copy', async () => {
    const timingMap = await runAlass('ratio');
    expect(timingMap).toEqual({
      kind: TimingMapKind.RATIO,
      rate: 25 / 24,
      pieces: [{startMs: 0, shiftMs: 200}],
    });
  });

  it('passes the reference, the candidate, the output and the split penalty', async () => {
    vi.stubEnv('SUBTITLE_SYNC_FIXTURE_BEHAVIOUR', 'shift');
    await createAlassEngine({binaryPath: FAKE_ALASS_PATH, splitPenalty: 12})({
      candidateCues,
      referenceCues,
      hasReferenceText: true,
    });
    const [runArguments] = fakeBinary.readRuns();
    const filePaths = runArguments.slice(0, 3);
    expect(runArguments).toEqual([
      expect.any(String),
      expect.any(String),
      expect.any(String),
      '--split-penalty',
      '12',
    ]);
    expect(new Set(filePaths).size).toBe(3);
    expect(new Set(filePaths.map(filePath => dirname(filePath))).size).toBe(1);
  });

  it('uses a split penalty of 7 by default', async () => {
    await runAlass('shift');
    expect(fakeBinary.readRuns()[0].slice(3)).toEqual(['--split-penalty', '7']);
  });

  it('rejects a failed run and removes its files', async () => {
    await expect(runAlass('fail')).rejects.toMatchObject({code: 1});
    expect(fakeBinary.readRuns()).toHaveLength(1);
    expect(fakeBinary.haveTemporaryFilesGone()).toBe(true);
  });

  it('rejects an output that holds none of its input cues', async () => {
    await expect(runAlass('unlabelled')).rejects.toThrow(
      'alass wrote no cue of its input.',
    );
    expect(fakeBinary.haveTemporaryFilesGone()).toBe(true);
  });

  it('rejects when the signal times out and removes its files', async () => {
    vi.stubEnv('SUBTITLE_SYNC_FIXTURE_SLEEP', 'true');
    await expect(
      runAlass('shift', {signal: AbortSignal.timeout(500)}),
    ).rejects.toMatchObject({name: 'AbortError'});
    expect(fakeBinary.readRuns()).toHaveLength(1);
    expect(fakeBinary.haveTemporaryFilesGone()).toBe(true);
  });

  it('answers identity without running when a side has no cue', async () => {
    const timingMap = await runAlass('shift', {referenceCues: []});
    expect(timingMap).toEqual(IDENTITY_TIMING_MAP);
    expect(fakeBinary.readRuns()).toEqual([]);
  });
});
