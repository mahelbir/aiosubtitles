import {describe, expect, it, vi} from 'vitest';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {alignCuesEngine} from '@repo/subtitle-core/sync/align-cues.js';
import {
  SubtitleSyncEngine,
  getSubtitleSyncEngine,
} from '../../../src/sync/engines/subtitle-sync-engines.js';
import {
  FAKE_ALASS_PATH,
  FAKE_LAPSE_PATH,
  cueTrackOf,
  useFakeSyncBinary,
} from '../helpers/fake-sync-binary.js';

const binaryPaths = {
  [SubtitleSyncEngine.ALASS]: FAKE_ALASS_PATH,
  [SubtitleSyncEngine.LAPSE]: FAKE_LAPSE_PATH,
};

const engineInput = {
  candidateCues: cueTrackOf(),
  referenceCues: cueTrackOf({firstStartMs: 3500}),
  hasReferenceText: true,
};

describe('getSubtitleSyncEngine', () => {
  const fakeBinary = useFakeSyncBinary();

  it('lists the three engines', () => {
    expect(SubtitleSyncEngine.values).toEqual(['own-split', 'alass', 'lapse']);
  });

  it('answers the own-split engine without a binary', () => {
    expect(getSubtitleSyncEngine({engine: SubtitleSyncEngine.OWN_SPLIT})).toBe(
      alignCuesEngine,
    );
  });

  it('runs the alass binary it is given', async () => {
    vi.stubEnv('SUBTITLE_SYNC_FIXTURE_BEHAVIOUR', 'shift');
    const runEngine = getSubtitleSyncEngine({
      engine: SubtitleSyncEngine.ALASS,
      binaryPaths,
    });
    expect((await runEngine(engineInput)).kind).toBe(TimingMapKind.SHIFT);
    expect(fakeBinary.readRuns()).toHaveLength(1);
  });

  it('runs the LAPSE binary it is given', async () => {
    vi.stubEnv(
      'SUBTITLE_SYNC_FIXTURE_REPORT',
      JSON.stringify({ratio: 1, splits: [], offsets: [300]}),
    );
    const runEngine = getSubtitleSyncEngine({
      engine: SubtitleSyncEngine.LAPSE,
      binaryPaths,
    });
    expect((await runEngine(engineInput)).pieces).toEqual([
      {startMs: 0, shiftMs: 300},
    ]);
  });

  it('refuses a binary engine without its binary path', () => {
    expect(() =>
      getSubtitleSyncEngine({
        engine: SubtitleSyncEngine.LAPSE,
        binaryPaths: {},
      }),
    ).toThrow();
  });

  it('refuses an unknown engine', () => {
    expect(() => getSubtitleSyncEngine({engine: 'ffsubsync'})).toThrow();
  });
});
