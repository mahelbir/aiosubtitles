import {
  SUBTITLE_NOTE_PLACEMENT_DEFAULT,
  SubtitleNote,
  SubtitleNotePlacement,
} from '../constants/subtitle-note.js';

export function readSubtitleNotePlacements(subtitleNotePlacements = {}) {
  return Object.fromEntries(
    SubtitleNote.values.map(subtitleNote => [
      subtitleNote,
      SubtitleNotePlacement.values.includes(
        subtitleNotePlacements[subtitleNote],
      )
        ? subtitleNotePlacements[subtitleNote]
        : SUBTITLE_NOTE_PLACEMENT_DEFAULT,
    ]),
  );
}
