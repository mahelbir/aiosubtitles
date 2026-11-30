import {groupBy, orderBy, take, uniq} from 'es-toolkit';
import {SubtitleNotePlacement} from '@repo/shared/constants/subtitle-note.js';
import {readSubtitleNotePlacements} from '@repo/shared/lib/subtitle-note-placement.js';
import {
  readShownPlacementRank,
  readSubtitleNotePlacement,
} from '@repo/subtitle-core/scoring/subtitle-note-placement.js';
import {hasSiteParts} from '../subtitle-store/site-parts.js';
import {selectSyncSlots} from '../subtitle-sync/select-sync-slots.js';

const ROW_CRITERIA = [
  ({rowPlacement}) => readShownPlacementRank(rowPlacement),
  ({row}) => row.totalScore,
  ({row}) => row.siteDownloadCount ?? 0,
  ({row}) => row.urlCode,
];
const ROW_ORDERS = ['asc', 'desc', 'desc', 'asc'];

export const orderSubtitleRows = ({
  rankedRows,
  languageCodes,
  subtitleLanguageLimit,
  subtitleNotePlacements,
  syncReference = null,
  subtitleSyncLanguageLimit = 0,
  canDownloadInBackground,
}) => {
  const notePlacements = readSubtitleNotePlacements(subtitleNotePlacements);
  const placedRows = rankedRows
    .map(row => ({
      row,
      rowPlacement: readSubtitleNotePlacement({
        noteFlags: row,
        subtitleNotePlacements: notePlacements,
      }),
    }))
    .filter(({rowPlacement}) => rowPlacement !== SubtitleNotePlacement.HIDE);
  const rowsByLanguage = groupBy(placedRows, ({row}) => row.languageCode);
  return uniq(languageCodes)
    .filter(languageCode => Object.hasOwn(rowsByLanguage, languageCode))
    .flatMap(languageCode => {
      const languageRows = orderBy(
        rowsByLanguage[languageCode],
        ROW_CRITERIA,
        ROW_ORDERS,
      ).map(({row}) => row);
      const slotRows = selectSyncSlots({
        rows: languageRows,
        reference: syncReference,
        subtitleSyncLanguageLimit,
        subtitleLanguageLimit,
        canDownloadInBackground,
      });
      return [
        ...slotRows.map(row => ({...row, isSyncSlot: true})),
        ...take(
          languageRows.filter(row => !hasSiteParts(row)),
          subtitleLanguageLimit - slotRows.length,
        ),
      ];
    });
};
