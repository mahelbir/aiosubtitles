import {describe, expect, it} from 'vitest';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {timingMapSchema} from '@repo/shared/schemas/timing-map.js';
import {
  alignCues as alignCuesUnchecked,
  alignCuesEngine,
} from '../../src/sync/align-cues.js';
import {
  IDENTITY_TIMING_MAP,
  applyTimingMap,
} from '../../src/sync/timing-map.js';
import {cueOf, delayed, dialogueTrackOf} from '../helpers/sync-cues.js';

const MINUTE_MS = 60_000;
const JUMP_AT_MS = 30 * MINUTE_MS;

const referenceCues = dialogueTrackOf({seed: 11, cueCount: 900});

const alignCues = alignInput => {
  const cueAlignment = alignCuesUnchecked(alignInput);
  expect(timingMapSchema.safeParse(cueAlignment.timingMap).error).toBe(
    undefined,
  );
  return cueAlignment;
};

const alignToReference = candidateCues =>
  alignCues({candidateCues, referenceCues, hasReferenceText: true});

const largestErrorMs = (candidateCues, timingMap) =>
  Math.max(
    ...applyTimingMap(candidateCues, timingMap).map((cue, cueIndex) =>
      Math.abs(cue.startMs - referenceCues[cueIndex].startMs),
    ),
  );

const rescaled = (cues, rate) =>
  cues.map(cue => ({
    ...cue,
    startMs: Math.round(cue.startMs * rate),
    endMs: Math.round(cue.endMs * rate),
  }));

describe('alignCues', () => {
  it('maps a copy of the reference to the identity map', () => {
    const {timingMap, fitScore} = alignToReference(referenceCues);
    expect(timingMap).toEqual(IDENTITY_TIMING_MAP);
    expect(fitScore).toBeCloseTo(1, 6);
  });

  it('finds a 2.4 s delay as one shift', () => {
    const candidateCues = delayed(referenceCues, 2400);
    const {timingMap} = alignToReference(candidateCues);
    expect(timingMap.kind).toBe(TimingMapKind.SHIFT);
    expect(timingMap.rate).toBe(1);
    expect(timingMap.pieces).toHaveLength(1);
    expect(Math.abs(timingMap.pieces[0].shiftMs + 2400)).toBeLessThanOrEqual(
      20,
    );
  });

  it('finds a 25/23.976 rescale as a ratio', () => {
    const candidateCues = rescaled(referenceCues, 23.976 / 25);
    const {timingMap} = alignToReference(candidateCues);
    expect(timingMap.kind).toBe(TimingMapKind.RATIO);
    expect(timingMap.rate).toBe(25 / 23.976);
    expect(largestErrorMs(candidateCues, timingMap)).toBeLessThanOrEqual(50);
  });

  it('finds a 4 s jump at minute 30 as two pieces', () => {
    const candidateCues = referenceCues.map(cue =>
      cue.startMs >= JUMP_AT_MS ? delayed([cue], 4000)[0] : cue,
    );
    const {timingMap} = alignToReference(candidateCues);
    expect(timingMap.kind).toBe(TimingMapKind.PIECES);
    expect(timingMap.pieces).toHaveLength(2);
    expect(Math.abs(timingMap.pieces[0].shiftMs)).toBeLessThanOrEqual(50);
    expect(Math.abs(timingMap.pieces[1].shiftMs + 4000)).toBeLessThanOrEqual(
      50,
    );
    expect(largestErrorMs(candidateCues, timingMap)).toBeLessThanOrEqual(50);
  });

  it('gives the same map for the same input', () => {
    const candidateCues = delayed(referenceCues, -1730);
    expect(alignToReference(candidateCues)).toEqual(
      alignToReference(candidateCues),
    );
  });

  it('finds the delay of a sparse file from its global peaks', () => {
    const sparseReferenceCues = dialogueTrackOf({
      seed: 5,
      cueCount: 40,
      gapMs: [61_000, 75_000],
    });
    const {timingMap} = alignCues({
      candidateCues: delayed(sparseReferenceCues, 1200),
      referenceCues: sparseReferenceCues,
      hasReferenceText: true,
    });
    expect(timingMap.kind).toBe(TimingMapKind.SHIFT);
    expect(Math.abs(timingMap.pieces[0].shiftMs + 1200)).toBeLessThanOrEqual(
      20,
    );
  });

  it('finds the delay of a single cue from its one shift hypothesis', () => {
    const {timingMap} = alignCues({
      candidateCues: [cueOf(5700, 6700)],
      referenceCues: [cueOf(5000, 6000)],
      hasReferenceText: true,
    });
    expect(timingMap).toEqual({
      kind: TimingMapKind.SHIFT,
      rate: 1,
      pieces: [{startMs: 0, shiftMs: -700}],
    });
  });

  it('maps a file delayed 4 hours, beyond the shift search, to the identity map', () => {
    expect(
      alignToReference(delayed(referenceCues, 4 * 60 * MINUTE_MS)),
    ).toEqual({timingMap: IDENTITY_TIMING_MAP, fitScore: 0});
  });

  it('maps an empty side to the identity map', () => {
    expect(
      alignCues({
        candidateCues: [],
        referenceCues,
        hasReferenceText: true,
      }),
    ).toEqual({timingMap: IDENTITY_TIMING_MAP, fitScore: 0});
  });
});

describe('alignCuesEngine', () => {
  it('resolves to the timing map of alignCues', async () => {
    const candidateCues = delayed(referenceCues, 2400);
    await expect(
      alignCuesEngine({
        candidateCues,
        referenceCues,
        hasReferenceText: true,
        signal: new AbortController().signal,
      }),
    ).resolves.toEqual(alignToReference(candidateCues).timingMap);
  });

  it('rejects once its signal is aborted', async () => {
    await expect(
      alignCuesEngine({
        candidateCues: referenceCues,
        referenceCues,
        hasReferenceText: true,
        signal: AbortSignal.abort(),
      }),
    ).rejects.toThrow();
  });
});
