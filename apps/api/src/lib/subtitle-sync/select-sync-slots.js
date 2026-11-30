import {take} from 'es-toolkit';
import {isInReferenceFamily} from './choose-sync-reference.js';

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
    row.urlCode !== reference.urlCode &&
    row.fileSubtitleId !== reference.subtitleId &&
    !isInReferenceFamily(row, reference) &&
    row.isMachineTranslated !== true
  );
}
