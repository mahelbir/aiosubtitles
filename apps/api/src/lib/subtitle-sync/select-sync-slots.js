import {take} from 'es-toolkit';
import {hasSiteParts} from '../subtitle-store/site-parts.js';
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

export function isSyncOnly(row) {
  return hasSiteParts(row);
}

function isSyncEligible(row, reference) {
  return (
    row.urlCode !== reference.urlCode &&
    row.fileSubtitleId !== reference.subtitleId &&
    (isSyncOnly(row) || !isInReferenceFamily(row, reference)) &&
    row.isMachineTranslated !== true
  );
}
