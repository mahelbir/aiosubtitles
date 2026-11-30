import {orderBy, uniqBy} from 'es-toolkit';
import {hasVerifiedHashMatch} from '../subtitle-store/read-video-candidates.js';
import {hasSiteParts} from '../subtitle-store/site-parts.js';

export function chooseSyncReference({candidates, videoContext}) {
  const fileCandidates = uniqBy(
    candidates.filter(
      candidate =>
        candidate.fileSubtitleId !== null && !hasSiteParts(candidate),
    ),
    ({fileSubtitleId}) => fileSubtitleId,
  );
  const corroboratedReferences = candidates
    .filter(candidate => isReferenceCandidate(candidate, videoContext))
    .map(reference => ({
      reference,
      corroboratorCount: fileCandidates.filter(
        candidate =>
          isInReferenceFamily(candidate, reference) &&
          candidate.fileFacts.contentKey !== reference.fileFacts.contentKey,
      ).length,
    }))
    .filter(({corroboratorCount}) => corroboratorCount > 0);
  if (corroboratedReferences.length === 0) {
    return null;
  }
  const [{reference}] = orderBy(
    corroboratedReferences,
    [
      ({corroboratorCount}) => corroboratorCount,
      ({reference: {fileFacts}}) => fileFacts.cueCount,
      ({reference: {urlCode}}) => urlCode,
    ],
    ['desc', 'desc', 'asc'],
  );
  return {subtitleId: reference.subtitleId, urlCode: reference.urlCode};
}

export function isInReferenceFamily({referenceComparison}, reference) {
  return (
    referenceComparison?.familyReferenceSubtitleIds.includes(
      reference.subtitleId,
    ) === true
  );
}

function isReferenceCandidate(candidate, videoContext) {
  return (
    !candidate.isSitePack &&
    !hasSiteParts(candidate) &&
    candidate.fileSubtitleId === candidate.subtitleId &&
    candidate.fileFacts?.isFileValid === true &&
    hasVerifiedHashMatch(candidate, videoContext)
  );
}
