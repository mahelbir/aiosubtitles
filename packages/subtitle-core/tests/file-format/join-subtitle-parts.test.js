import {describe, expect, it} from 'vitest';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {
  SUBTITLE_PART_GAP_MS,
  joinSubtitleParts,
} from '../../src/file-format/join-subtitle-parts.js';
import {alignCues} from '../../src/sync/align-cues.js';
import {applyTimingMap} from '../../src/sync/timing-map.js';
import {cueOf, delayed, dialogueTrackOf} from '../helpers/sync-cues.js';

const FIRST_PART_TAIL_MS = 3000;
const JOIN_ERROR_MAX_MS = 100;
const SMALL_JOIN_JUMP_MS = 270;

const firstPartCues = dialogueTrackOf({seed: 23, cueCount: 700});
const secondPartCues = dialogueTrackOf({
  seed: 29,
  cueCount: 700,
  firstStartMs: 4000,
});
const secondPartStartMs = firstPartCues.at(-1).endMs + FIRST_PART_TAIL_MS;
const referenceCues = [
  ...firstPartCues,
  ...delayed(secondPartCues, secondPartStartMs),
];

const measureLargestErrorMs = (candidateCues, timingMap, truthCues) =>
  Math.max(
    ...applyTimingMap(candidateCues, timingMap).map((cue, cueIndex) =>
      Math.abs(cue.startMs - truthCues[cueIndex].startMs),
    ),
  );

describe('joinSubtitleParts', () => {
  it('starts the second part one second after the last cue of the first ends', () => {
    const joinedCues = joinSubtitleParts([
      [cueOf(1000, 2000), cueOf(5000, 8000), cueOf(6000, 7000)],
      [cueOf(400, 1400), cueOf(3000, 4500)],
    ]);

    expect(joinedCues.map(({startMs, endMs}) => [startMs, endMs])).toEqual([
      [1000, 2000],
      [5000, 8000],
      [6000, 7000],
      [8000 + SUBTITLE_PART_GAP_MS, 9000 + SUBTITLE_PART_GAP_MS],
      [10600 + SUBTITLE_PART_GAP_MS, 12100 + SUBTITLE_PART_GAP_MS],
    ]);
  });

  it('keeps the text of every cue', () => {
    const joinedCues = joinSubtitleParts([
      [cueOf(0, 1000, {text: 'First part'})],
      [cueOf(0, 1000, {text: 'Second part'})],
    ]);

    expect(joinedCues.map(({text}) => text)).toEqual([
      'First part',
      'Second part',
    ]);
  });

  it('re-joins a two-part split within 100 ms once the engine maps it against the reference', () => {
    const candidateCues = joinSubtitleParts([firstPartCues, secondPartCues]);

    const {timingMap} = alignCues({
      candidateCues,
      referenceCues,
      hasReferenceText: true,
    });

    expect(timingMap.kind).toBe(TimingMapKind.PIECES);
    expect(
      measureLargestErrorMs(candidateCues, timingMap, referenceCues),
    ).toBeLessThanOrEqual(JOIN_ERROR_MAX_MS);
  });

  it('leaves a join jump under one second no worse than the jump itself', () => {
    const closeSecondPartStartMs =
      firstPartCues.at(-1).endMs +
      SUBTITLE_PART_GAP_MS +
      SMALL_JOIN_JUMP_MS -
      secondPartCues[0].startMs;
    const closeReferenceCues = [
      ...firstPartCues,
      ...delayed(secondPartCues, closeSecondPartStartMs),
    ];
    const candidateCues = joinSubtitleParts([firstPartCues, secondPartCues]);

    const {timingMap} = alignCues({
      candidateCues,
      referenceCues: closeReferenceCues,
      hasReferenceText: true,
    });

    expect(
      measureLargestErrorMs(candidateCues, timingMap, closeReferenceCues),
    ).toBeLessThanOrEqual(SMALL_JOIN_JUMP_MS);
  });
});
