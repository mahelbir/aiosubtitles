import {
  SubtitleNote,
  SubtitleNotePlacement,
} from '@repo/shared/constants/subtitle-note.js';

const NOTE_PLACEMENT_PRECEDENCE = [
  SubtitleNotePlacement.HIDE,
  SubtitleNotePlacement.LAST,
  SubtitleNotePlacement.FIRST,
];

const SHOWN_PLACEMENT_ORDER = [
  SubtitleNotePlacement.FIRST,
  SubtitleNotePlacement.NORMAL,
  SubtitleNotePlacement.LAST,
];

const subtitleNoteList = SubtitleNote.toList({
  extra: note => ({noteFlagName: note.raw.noteFlagName}),
});

const mergeNoteFlag = noteFlags => {
  if (noteFlags.includes(true)) {
    return true;
  }
  return noteFlags.includes(false) ? false : null;
};

export const mergeSubtitleNoteFlags = members =>
  Object.fromEntries(
    subtitleNoteList.map(({noteFlagName}) => [
      noteFlagName,
      mergeNoteFlag(members.map(member => member[noteFlagName] ?? null)),
    ]),
  );

export const readSubtitleNotePlacement = ({
  noteFlags,
  subtitleNotePlacements,
}) => {
  const notePlacements = subtitleNoteList
    .filter(({noteFlagName}) => noteFlags[noteFlagName])
    .map(({value}) => subtitleNotePlacements[value]);
  return (
    NOTE_PLACEMENT_PRECEDENCE.find(notePlacement =>
      notePlacements.includes(notePlacement),
    ) ?? SubtitleNotePlacement.NORMAL
  );
};

export const readShownPlacementRank = notePlacement =>
  SHOWN_PLACEMENT_ORDER.indexOf(notePlacement);
