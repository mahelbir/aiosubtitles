import {describe, expect, it, vi} from 'vitest';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {timingMapSchema} from '@repo/shared/schemas/timing-map.js';
import {
  LapseMode,
  createLapseEngine,
} from '../../../src/sync/engines/run-lapse.js';
import {
  FAKE_LAPSE_PATH,
  cueTrackOf,
  useFakeSyncBinary,
} from '../helpers/fake-sync-binary.js';

const candidateCues = cueTrackOf();
const referenceCues = cueTrackOf({firstStartMs: 3500});

const lapseReportOf = fields => ({
  mode: 'auto/shifted',
  reference: 'subtitle',
  offset_ms: 0,
  ratio: 1,
  verdict: 'solid',
  parts: 1,
  written: true,
  splits: [],
  offsets: [0],
  ...fields,
});

const runLapse = ({
  report,
  exitCode = 0,
  mode,
  signal,
  cues = candidateCues,
}) => {
  vi.stubEnv('SUBTITLE_SYNC_FIXTURE_REPORT', JSON.stringify(report));
  vi.stubEnv('SUBTITLE_SYNC_FIXTURE_EXIT_CODE', String(exitCode));
  return createLapseEngine({binaryPath: FAKE_LAPSE_PATH, mode})({
    candidateCues: cues,
    referenceCues,
    hasReferenceText: true,
    signal,
  });
};

describe('createLapseEngine', () => {
  const fakeBinary = useFakeSyncBinary();

  it('maps the splits and offsets of the report onto candidate time', async () => {
    const timingMap = await runLapse({
      report: lapseReportOf({
        mode: 'auto/recut',
        offset_ms: 500,
        parts: 2,
        splits: [10],
        offsets: [500, 2000],
      }),
    });
    expect(timingMap).toEqual({
      kind: TimingMapKind.PIECES,
      rate: 1,
      pieces: [
        {startMs: 0, shiftMs: 500},
        {startMs: candidateCues[10].startMs, shiftMs: 2000},
      ],
    });
    expect(timingMapSchema.safeParse(timingMap).error).toBe(undefined);
    expect(fakeBinary.haveTemporaryFilesGone()).toBe(true);
  });

  it('reads a printed ratio as the frame rate it rounds', async () => {
    const timingMap = await runLapse({
      report: lapseReportOf({
        mode: 'auto/drifting',
        ratio: 1.04271,
        offset_ms: 120,
        offsets: [120],
      }),
    });
    expect(timingMap).toEqual({
      kind: TimingMapKind.RATIO,
      rate: 25 / 23.976,
      pieces: [{startMs: 0, shiftMs: 120}],
    });
  });

  it('keeps a ratio no frame rate explains', async () => {
    const timingMap = await runLapse({
      report: lapseReportOf({ratio: 1.0003, offsets: [40]}),
    });
    expect(timingMap).toEqual({
      kind: TimingMapKind.RATIO,
      rate: 1.0003,
      pieces: [{startMs: 0, shiftMs: 40}],
    });
  });

  it('still reads the report of an unsure run', async () => {
    const timingMap = await runLapse({
      report: lapseReportOf({verdict: 'unsure', offsets: [800]}),
      exitCode: 3,
    });
    expect(timingMap).toEqual({
      kind: TimingMapKind.SHIFT,
      rate: 1,
      pieces: [{startMs: 0, shiftMs: 800}],
    });
    expect(fakeBinary.haveTemporaryFilesGone()).toBe(true);
  });

  it('rejects a subtitle with too few lines and removes its files', async () => {
    await expect(
      runLapse({report: lapseReportOf({reference: 'none'}), exitCode: 2}),
    ).rejects.toMatchObject({code: 2});
    expect(fakeBinary.readRuns()).toHaveLength(1);
    expect(fakeBinary.haveTemporaryFilesGone()).toBe(true);
  });

  it('rejects a report whose offsets do not match its splits', async () => {
    await expect(
      runLapse({report: lapseReportOf({splits: [4], offsets: [100]})}),
    ).rejects.toMatchObject({name: 'ZodError'});
  });

  it('rejects a split past the last cue', async () => {
    await expect(
      runLapse({
        report: lapseReportOf({
          splits: [candidateCues.length],
          offsets: [100, 200],
        }),
      }),
    ).rejects.toMatchObject({name: 'ZodError'});
  });

  it('rejects a report that counts other cues than were written', async () => {
    await expect(
      runLapse({report: lapseReportOf({cues: candidateCues.length + 1})}),
    ).rejects.toMatchObject({name: 'ZodError'});
  });

  it('keeps split indexes on their cues when a cue holds a blank line', async () => {
    const cues = candidateCues.map((cue, cueIndex) =>
      cueIndex === 3 ? {...cue, text: 'First line\n\nSecond line'} : cue,
    );
    const timingMap = await runLapse({
      cues,
      report: lapseReportOf({splits: [10], offsets: [500, 2000]}),
    });
    expect(timingMap.pieces).toEqual([
      {startMs: 0, shiftMs: 500},
      {startMs: candidateCues[10].startMs, shiftMs: 2000},
    ]);
  });

  it('counts split indexes past a blank cue it does not write', async () => {
    const cues = candidateCues.map((cue, cueIndex) =>
      cueIndex === 2 ? {...cue, text: ' \n '} : cue,
    );
    const timingMap = await runLapse({
      cues,
      report: lapseReportOf({splits: [10], offsets: [500, 2000]}),
    });
    expect(timingMap.pieces).toEqual([
      {startMs: 0, shiftMs: 500},
      {startMs: candidateCues[11].startMs, shiftMs: 2000},
    ]);
  });

  it('rejects when the signal times out and removes its files', async () => {
    vi.stubEnv('SUBTITLE_SYNC_FIXTURE_SLEEP', 'true');
    await expect(
      runLapse({report: lapseReportOf(), signal: AbortSignal.timeout(500)}),
    ).rejects.toMatchObject({name: 'AbortError'});
    expect(fakeBinary.readRuns()).toHaveLength(1);
    expect(fakeBinary.haveTemporaryFilesGone()).toBe(true);
  });

  it('runs the auto mode on the reference and the candidate by default', async () => {
    await runLapse({report: lapseReportOf()});
    const [[referencePath, candidatePath, ...options]] = fakeBinary.readRuns();
    expect(referencePath).not.toBe(candidatePath);
    expect(options).toEqual([
      LapseMode.AUTO,
      '--output',
      expect.any(String),
      '--no-backup',
      '--no-sidecar',
      '--no-cache',
      '--quiet',
      '--json',
    ]);
  });

  it('runs the mode it is given', async () => {
    await runLapse({report: lapseReportOf(), mode: LapseMode.SPLIT});
    expect(fakeBinary.readRuns()[0][2]).toBe('split');
  });
});
