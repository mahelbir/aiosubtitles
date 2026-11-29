import {describe, expect, it} from 'vitest';
import {
  SUBTITLE_NOTE_PLACEMENT_DEFAULT,
  SubtitleNote,
  SubtitleNotePlacement,
} from '../src/constants/subtitle-note.js';
import {readSubtitleNotePlacements} from '../src/lib/subtitle-note-placement.js';

describe('SubtitleNote', () => {
  it('lists HI, Forced and MT with their row labels and row flags', () => {
    expect(
      SubtitleNote.toList({
        extra: ({raw}) => ({
          rowLabel: raw.rowLabel,
          noteFlagName: raw.noteFlagName,
        }),
      }).map(({value, rowLabel, noteFlagName}) => [
        value,
        rowLabel,
        noteFlagName,
      ]),
    ).toEqual([
      ['hearing-impaired', 'HI', 'isHearingImpaired'],
      ['forced', 'Forced', 'isForced'],
      ['machine-translated', 'MT', 'isMachineTranslated'],
    ]);
  });

  it('names each note on the configure page with its row label', () => {
    expect(SubtitleNote.labels).toEqual([
      'Hearing impaired (HI)',
      'Forced (foreign parts only)',
      'Machine translated (MT)',
    ]);
  });
});

describe('SubtitleNotePlacement', () => {
  it('offers the placements from first to hidden', () => {
    expect(
      SubtitleNotePlacement.toList().map(({value, label}) => [value, label]),
    ).toEqual([
      ['first', 'Show first'],
      ['normal', 'Rank normally'],
      ['last', 'Show last'],
      ['hide', 'Hide'],
    ]);
  });

  it('shows a noted subtitle last by default', () => {
    expect(SUBTITLE_NOTE_PLACEMENT_DEFAULT).toBe(SubtitleNotePlacement.LAST);
  });
});

describe('readSubtitleNotePlacements', () => {
  it('gives every note its default when nothing is stored', () => {
    expect(readSubtitleNotePlacements()).toEqual({
      'hearing-impaired': 'last',
      forced: 'last',
      'machine-translated': 'last',
    });
  });

  it('keeps a stored placement and fills a missing note', () => {
    expect(
      readSubtitleNotePlacements({forced: 'hide', 'hearing-impaired': 'first'}),
    ).toEqual({
      'hearing-impaired': 'first',
      forced: 'hide',
      'machine-translated': 'last',
    });
  });

  it('gives the default in place of a placement it does not offer', () => {
    expect(
      readSubtitleNotePlacements({'machine-translated': 'HIDE'}),
    ).toMatchObject({'machine-translated': 'last'});
  });

  it('leaves out a note it does not offer', () => {
    expect(
      Object.keys(readSubtitleNotePlacements({'auto-generated': 'hide'})),
    ).toEqual(['hearing-impaired', 'forced', 'machine-translated']);
  });
});
