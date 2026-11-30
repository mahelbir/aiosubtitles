import {describe, expect, it} from 'vitest';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {alignSubtitleSync} from '../../src/lib/subtitle-sync/subtitle-sync-worker.js';

const REFERENCE_CUES = Array.from({length: 60}, (_, cueIndex) => ({
  startMs: 5000 + cueIndex * 4000,
  endMs: 7000 + cueIndex * 4000 + (cueIndex % 3) * 300,
  text: `Satır numarası ${cueIndex + 1}`,
}));

describe('alignSubtitleSync', () => {
  it('syncs a cleanly shifted copy through the own-split engine under the shipped thresholds', async () => {
    const syncResult = await alignSubtitleSync({
      candidateCues: REFERENCE_CUES.map(cue => ({
        ...cue,
        startMs: cue.startMs + 1500,
        endMs: cue.endMs + 1500,
      })),
      referenceCues: REFERENCE_CUES,
      hasReferenceText: true,
    });

    expect(syncResult).toEqual({
      isEngineFailed: false,
      timingMap: {
        kind: TimingMapKind.SHIFT,
        rate: 1,
        pieces: [{startMs: 0, shiftMs: -1500}],
      },
      isSynced: true,
      coverage: 1,
      residualP90Ms: 0,
    });
  });

  it('answers an engine failure instead of throwing for cues the engine cannot read', async () => {
    const syncResult = await alignSubtitleSync({
      candidateCues: [{startMs: 0, endMs: 1000, text: null}],
      referenceCues: REFERENCE_CUES,
      hasReferenceText: true,
    });

    expect(syncResult).toEqual({
      isEngineFailed: true,
      engineErrorName: 'TypeError',
    });
  });
});
