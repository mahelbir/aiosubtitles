import {describe, expect, it} from 'vitest';
import {SubtitleSyncFitGate} from '../../src/constants/subtitle-core-enums.js';
import {
  SUBTITLE_SYNC_FIT_THRESHOLDS,
  checkSyncFit,
} from '../../src/sync/check-sync-fit.js';
import {cuesOf, delayed, dialogueTrackOf} from '../helpers/sync-cues.js';

const FIT_THRESHOLDS = {
  dialogueLength: {lineCount: 20, durationMs: 60_000},
  activityFinal: 0.78,
  peakMargin: 0.02,
  coverage: 0.88,
  meanGroupCost: 2.0,
  slices: {sliceCount: 6, coverage: 0.72, cost: 1.35, medianResidualMs: 750},
  residualP90Ms: 500,
};

const referenceCues = dialogueTrackOf({seed: 7, cueCount: 400});

const checkAgainstReference = correctedCues =>
  checkSyncFit({
    correctedCues,
    referenceCues,
    hasReferenceText: true,
    thresholds: FIT_THRESHOLDS,
  });

describe('SUBTITLE_SYNC_FIT_THRESHOLDS', () => {
  it('holds the strictest SubLock-derived set of the tied grid sets', () => {
    expect(SUBTITLE_SYNC_FIT_THRESHOLDS).toStrictEqual({
      dialogueLength: {lineCount: 20, durationMs: 60_000},
      activityFinal: 0.78,
      peakMargin: 0.02,
      coverage: 0.88,
      meanGroupCost: 2.0,
      slices: {
        sliceCount: 6,
        coverage: 0.72,
        cost: 1.35,
        medianResidualMs: 750,
      },
      residualP90Ms: 500,
    });
  });
});

describe('checkSyncFit', () => {
  it('passes a copy of the reference', () => {
    expect(checkAgainstReference(referenceCues)).toEqual({
      isSynced: true,
      coverage: 1,
      meanGroupCost: 0,
      residualP50Ms: 0,
      residualP90Ms: 0,
      failedGates: [],
    });
  });

  it('fails the same cues shifted by 3 s on the p90 residual', () => {
    const syncFit = checkAgainstReference(delayed(referenceCues, 3000));
    expect(syncFit.isSynced).toBe(false);
    expect(syncFit.failedGates).toContain(SubtitleSyncFitGate.RESIDUAL_P90);
  });

  it('fails an unrelated file on coverage', () => {
    const syncFit = checkAgainstReference(
      dialogueTrackOf({
        seed: 99,
        cueCount: 150,
        durationMs: [3000, 9000],
        gapMs: [4000, 12_000],
      }),
    );
    expect(syncFit.isSynced).toBe(false);
    expect(syncFit.failedGates).toContain(SubtitleSyncFitGate.COVERAGE);
  });

  it('fails a file that matches only its first half on slices', () => {
    const halfIndex = referenceCues.length / 2;
    const syncFit = checkAgainstReference([
      ...referenceCues.slice(0, halfIndex),
      ...delayed(referenceCues.slice(halfIndex), 1500),
    ]);
    expect(syncFit.isSynced).toBe(false);
    expect(syncFit.failedGates).toContain(SubtitleSyncFitGate.SLICES);
  });

  it('fails a periodic file whose second offset scores as well on peak margin', () => {
    const periodicCues = cuesOf(
      Array.from({length: 100}, (_, cueIndex) => [
        10_000 + cueIndex * 4000,
        11_500 + cueIndex * 4000,
      ]),
    );
    const syncFit = checkSyncFit({
      correctedCues: periodicCues,
      referenceCues: periodicCues,
      hasReferenceText: true,
      thresholds: FIT_THRESHOLDS,
    });
    expect(syncFit.isSynced).toBe(false);
    expect(syncFit.failedGates).toEqual([SubtitleSyncFitGate.PEAK_MARGIN]);
  });

  it('fails cues shifted by 700 ms on the final activity score', () => {
    const syncFit = checkAgainstReference(delayed(referenceCues, 700));
    expect(syncFit.failedGates).toContain(SubtitleSyncFitGate.ACTIVITY_FINAL);
  });

  it('fails fewer than 20 dialogue lines on dialogue length', () => {
    const shortCues = referenceCues.slice(0, 19);
    const syncFit = checkSyncFit({
      correctedCues: shortCues,
      referenceCues: shortCues,
      hasReferenceText: true,
      thresholds: FIT_THRESHOLDS,
    });
    expect(syncFit.isSynced).toBe(false);
    expect(syncFit.failedGates).toEqual([SubtitleSyncFitGate.DIALOGUE_LENGTH]);
  });

  it('keeps reference cues without text when the reference has none', () => {
    const syncFit = checkSyncFit({
      correctedCues: referenceCues,
      referenceCues: referenceCues.map(cue => ({...cue, text: ''})),
      hasReferenceText: false,
      thresholds: FIT_THRESHOLDS,
    });
    expect(syncFit.isSynced).toBe(true);
  });
});
