import {orderBy, uniqBy} from 'es-toolkit';
import {
  hasVerifiedHashMatch,
  isSyncReferenceFile,
  listExactNameReferences,
  listUnstoredExactNameReferences,
} from '../subtitle-store/read-video-candidates.js';
import {hasSiteParts} from '../subtitle-store/site-parts.js';

export function resolveSyncReference({
  candidates,
  videoContext,
  isReferenceDownloadAllowed,
}) {
  const hashReference = chooseHashReference({candidates, videoContext});
  if (hashReference !== null) {
    return {
      syncReference: toSyncReference(hashReference),
      candidates,
      isHashReference: true,
    };
  }
  const exactNameReference = chooseExactNameReference({
    candidates,
    videoContext,
    isReferenceDownloadAllowed,
  });
  if (exactNameReference === null) {
    return {syncReference: null, candidates, isHashReference: false};
  }
  return {
    syncReference: toSyncReference(exactNameReference),
    candidates: candidates.map(candidate => ({
      ...candidate,
      referenceComparison: candidate.nameTierReferenceComparison,
    })),
    isHashReference: false,
  };
}

export function isInReferenceFamily({referenceComparison}, reference) {
  return (
    referenceComparison?.familyReferenceSubtitleIds.includes(
      reference.subtitleId,
    ) === true
  );
}

function toSyncReference({subtitleId, urlCode}) {
  return {subtitleId, urlCode};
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

function chooseExactNameReference({
  candidates,
  videoContext,
  isReferenceDownloadAllowed,
}) {
  const [storedReference] = orderBy(
    listExactNameReferences({candidates, videoContext}),
    [({fileFacts}) => fileFacts.cueCount, 'urlCode'],
    ['desc', 'asc'],
  );
  if (storedReference) {
    return storedReference;
  }
  const [unstoredReference] = orderBy(
    listUnstoredExactNameReferences({candidates, videoContext}).filter(
      candidate => isReferenceDownloadAllowed(candidate),
    ),
    ['urlCode'],
    ['asc'],
  );
  return unstoredReference ?? null;
}
