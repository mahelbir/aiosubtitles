import {SubtitleNote} from '@repo/shared/constants/subtitle-note.js';
import {ConfidenceWord} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {SubtitleSyncState} from '../subtitle-sync/subtitle-sync-enums.js';

export const LABEL_SEPARATOR = ' · ';

const QUOTA_COSTLY_MARK = '$';

const subtitleNoteList = SubtitleNote.toList({
  extra: note => ({
    rowLabel: note.raw.rowLabel,
    noteFlagName: note.raw.noteFlagName,
  }),
});

export const getPresentReleaseName = releaseName =>
  releaseName?.trim() ? releaseName : null;

export const readSyncStateWord = syncState =>
  syncState === null ? null : SubtitleSyncState.label(syncState);

export const buildSubtitleLabel = ({
  syncState = null,
  confidenceWord,
  subtitleSourceName,
  noteFlags,
  releaseName,
}) =>
  [
    readSyncStateWord(syncState),
    noteFlags.isQuotaCostly ? QUOTA_COSTLY_MARK : null,
    confidenceWord === null ? null : ConfidenceWord.label(confidenceWord),
    subtitleSourceName,
    ...subtitleNoteList
      .filter(({noteFlagName}) => noteFlags[noteFlagName])
      .map(({rowLabel}) => rowLabel),
    getPresentReleaseName(releaseName),
  ]
    .filter(labelPart => labelPart !== null)
    .join(LABEL_SEPARATOR);
