import {orderBy, uniqBy} from 'es-toolkit';
import {
  hasVerifiedHashMatch,
  isSyncReferenceFile,
  listExactNameReferences,
} from '../subtitle-store/read-video-candidates.js';
import {hasSiteParts} from '../subtitle-store/site-parts.js';

export function chooseSyncReference({candidates, videoContext}) {
  const reference =
    chooseHashReference({candidates, videoContext}) ??
    chooseExactNameReference({candidates, videoContext});
  return reference === null
    ? null
    : {subtitleId: reference.subtitleId, urlCode: reference.urlCode};
}

export function isInReferenceFamily({referenceComparison}, reference) {
  return (
    referenceComparison?.familyReferenceSubtitleIds.includes(
      reference.subtitleId,
    ) === true
  );
}

function chooseHashReference({candidates, videoContext}) {
  const fileCandidates = uniqBy(
    candidates.filter(
      candidate =>
        candidate.fileSubtitleId !== null && !hasSiteParts(candidate),
    ),
    ({fileSubtitleId}) => fileSubtitleId,
  );
  const corroboratedReferences = candidates
    .filter(
      candidate =>
        isSyncReferenceFile(candidate) &&
        hasVerifiedHashMatch(candidate, videoContext),
    )
    .map(reference => ({
      reference,
      corroboratorCount: fileCandidates.filter(
        candidate =>
          isInReferenceFamily(candidate, reference) &&
          candidate.fileFacts.contentKey !== reference.fileFacts.contentKey,
      ).length,
    }))
    .filter(({corroboratorCount}) => corroboratorCount > 0);
  const [bestEntry] = orderBy(
    corroboratedReferences,
    [
      ({corroboratorCount}) => corroboratorCount,
      ({reference: {fileFacts}}) => fileFacts.cueCount,
      ({reference: {urlCode}}) => urlCode,
    ],
    ['desc', 'desc', 'asc'],
  );
  return bestEntry?.reference ?? null;
}

function chooseExactNameReference({candidates, videoContext}) {
  const [reference] = orderBy(
    listExactNameReferences({candidates, videoContext}),
    [({fileFacts}) => fileFacts.cueCount, 'urlCode'],
    ['desc', 'asc'],
  );
  return reference ?? null;
}
