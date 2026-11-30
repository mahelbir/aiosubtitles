import {take} from 'es-toolkit';
import {ConfidenceWord} from '@repo/subtitle-core/constants/subtitle-core-enums.js';

export function selectSyncSlots({
  rows,
  reference,
  subtitleSyncLanguageLimit,
  subtitleLanguageLimit,
}) {
  if (reference === null) {
    return [];
  }
  return take(
    rows.filter(row => isSyncEligible(row, reference)),
    Math.min(subtitleSyncLanguageLimit, subtitleLanguageLimit),
  );
}

function isSyncEligible(row, reference) {
  return (
    row.confidenceWord !== ConfidenceWord.EXACT &&
    row.urlCode !== reference.urlCode &&
    row.fileSubtitleId !== reference.subtitleId &&
    row.isMachineTranslated !== true &&
    row.isAccountHidden !== true
  );
}
