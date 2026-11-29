import {Enum} from 'enum-plus';

export const SubtitleNote = Enum({
  HEARING_IMPAIRED: {
    value: 'hearing-impaired',
    label: 'Hearing impaired (HI)',
    rowLabel: 'HI',
    noteFlagName: 'isHearingImpaired',
  },
  FORCED: {
    value: 'forced',
    label: 'Forced (foreign parts only)',
    rowLabel: 'Forced',
    noteFlagName: 'isForced',
  },
  MACHINE_TRANSLATED: {
    value: 'machine-translated',
    label: 'Machine translated (MT)',
    rowLabel: 'MT',
    noteFlagName: 'isMachineTranslated',
  },
});

export const SubtitleNotePlacement = Enum({
  FIRST: {value: 'first', label: 'Show first'},
  NORMAL: {value: 'normal', label: 'Rank normally'},
  LAST: {value: 'last', label: 'Show last'},
  HIDE: {value: 'hide', label: 'Hide'},
});

export const SUBTITLE_NOTE_PLACEMENT_DEFAULT = SubtitleNotePlacement.LAST;
