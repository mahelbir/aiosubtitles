import {describe, expect, it} from 'vitest';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {alignCues} from '@repo/subtitle-core/sync/align-cues.js';
import {alignSubtitleSync} from '../../src/lib/subtitle-sync/subtitle-sync-worker.js';

const REFERENCE_CUES = Array.from({length: 60}, (_, cueIndex) => ({
  startMs: 5000 + cueIndex * 4000,
  endMs: 7000 + cueIndex * 4000 + (cueIndex % 3) * 300,
  text: `Satır numarası ${cueIndex + 1}`,
}));

describe('alignSubtitleSync', () => {
  it('answers a timing map and the fit facts for a shifted copy', async () => {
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
      timingMap: expect.objectContaining({kind: TimingMapKind.SHIFT}),
      isSynced: expect.any(Boolean),
      coverage: expect.any(Number),
      residualP90Ms: expect.anything(),
    });
  });

  it('aligns through the own-split engine of the subtitle core', async () => {
    const candidateCues = REFERENCE_CUES.map(cue => ({
      ...cue,
      startMs: cue.startMs + 1500,
      endMs: cue.endMs + 1500,
    }));

    const syncResult = await alignSubtitleSync({
      candidateCues,
      referenceCues: REFERENCE_CUES,
      hasReferenceText: true,
    });

    expect(syncResult.timingMap).toEqual(
      alignCues({
        candidateCues,
        referenceCues: REFERENCE_CUES,
        hasReferenceText: true,
      }).timingMap,
    );
    expect(syncResult.timingMap.pieces).toEqual([
      expect.objectContaining({shiftMs: -1500}),
    ]);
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
