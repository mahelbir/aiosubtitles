import {describe, expect, it} from 'vitest';
import {
  mergeSubtitleNoteFlags,
  readShownPlacementRank,
  readSubtitleNotePlacement,
} from '../../src/scoring/subtitle-note-placement.js';

const PLACEMENTS = {
  'hearing-impaired': 'first',
  forced: 'hide',
  'machine-translated': 'last',
};

describe('mergeSubtitleNoteFlags', () => {
  it('says yes when one member says yes, whatever the others say', () => {
    expect(
      mergeSubtitleNoteFlags([
        {isHearingImpaired: false},
        {isHearingImpaired: null},
        {isHearingImpaired: true},
      ]),
    ).toMatchObject({isHearingImpaired: true});
  });

  it('says no when one member says no and none says yes', () => {
    expect(
      mergeSubtitleNoteFlags([{isForced: null}, {isForced: false}]),
    ).toMatchObject({isForced: false});
  });

  it('stays unknown when no member says either', () => {
    expect(mergeSubtitleNoteFlags([{}, {isMachineTranslated: null}])).toEqual({
      isHearingImpaired: null,
      isForced: null,
      isMachineTranslated: null,
    });
  });
});

describe('readSubtitleNotePlacement', () => {
  it.each([
    ['no note', {}, 'normal'],
    ['an unknown note', {isForced: null}, 'normal'],
    ['a note placed first', {isHearingImpaired: true}, 'first'],
    ['a note placed last', {isMachineTranslated: true}, 'last'],
    ['a hidden note', {isForced: true}, 'hide'],
    [
      'notes placed first and last',
      {isHearingImpaired: true, isMachineTranslated: true},
      'last',
    ],
    [
      'notes placed first and hidden',
      {isHearingImpaired: true, isForced: true},
      'hide',
    ],
  ])('places a subtitle with %s', (_noteName, noteFlags, notePlacement) => {
    expect(
      readSubtitleNotePlacement({
        noteFlags,
        subtitleNotePlacements: PLACEMENTS,
      }),
    ).toBe(notePlacement);
  });
});

describe('readShownPlacementRank', () => {
  it('ranks first before normal before last', () => {
    expect(['last', 'first', 'normal'].map(readShownPlacementRank)).toEqual([
      2, 0, 1,
    ]);
  });
});
