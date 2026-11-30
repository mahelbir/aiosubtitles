import {take} from 'es-toolkit';
import {hasSiteParts} from '../subtitle-store/site-parts.js';
import {isInReferenceFamily} from './choose-sync-reference.js';

export function selectSyncSlots({
  rows,
  reference,
  subtitleSyncLanguageLimit,
  subtitleLanguageLimit,
  canDownloadInBackground = () => true,
}) {
  if (reference === null) {
    return [];
  }
  return take(
    rows.filter(
      row => isSyncEligible(row, reference) && canDownloadInBackground(row),
    ),
    Math.min(subtitleSyncLanguageLimit, subtitleLanguageLimit),
  );
}

function isSyncEligible(row, reference) {
  return (
    row.urlCode !== reference.urlCode &&
    row.fileSubtitleId !== reference.subtitleId &&
    (hasSiteParts(row) || !isInReferenceFamily(row, reference))
  );
}
