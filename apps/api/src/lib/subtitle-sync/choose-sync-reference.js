import {orderBy, uniqBy} from 'es-toolkit';
import {selectDialogueCues} from '@repo/subtitle-core/sync/dialogue-cues.js';
import {SubtitleReferenceComparison} from '../../db/models/subtitle-reference-comparison.js';
import {
  hasVerifiedHashMatch,
  readCandidateCues,
} from '../subtitle-store/read-video-candidates.js';

export async function chooseSyncReference({candidates, videoContext}) {
  const references = candidates.filter(candidate =>
    isReferenceCandidate(candidate, videoContext),
  );
  if (references.length === 0) {
    return null;
  }
  const fileCandidates = uniqBy(
    candidates.filter(({fileSubtitleId}) => fileSubtitleId !== null),
    ({fileSubtitleId}) => fileSubtitleId,
  );
  const comparisons = await SubtitleReferenceComparison.withScope(
    'timeFamily',
  ).findAll({
    where: {
      referenceSubtitleId: references.map(({subtitleId}) => subtitleId),
      candidateSubtitleId: fileCandidates.map(
        ({fileSubtitleId}) => fileSubtitleId,
      ),
      isSameTimeFamily: true,
    },
    raw: true,
  });
  const contentKeys = new Map(
    fileCandidates.map(({fileSubtitleId, fileFacts}) => [
      fileSubtitleId,
      fileFacts.contentKey,
    ]),
  );
  const corroboratedReferences = references
    .map(reference => ({
      reference,
      corroboratorCount: comparisons.filter(
        ({candidateSubtitleId, referenceSubtitleId}) =>
          referenceSubtitleId === reference.subtitleId &&
          contentKeys.get(candidateSubtitleId) !==
            reference.fileFacts.contentKey,
      ).length,
    }))
    .filter(({corroboratorCount}) => corroboratorCount > 0);
  if (corroboratedReferences.length === 0) {
    return null;
  }
  const dialogueCueCounts =
    corroboratedReferences.length > 1
      ? await readDialogueCueCounts(
          corroboratedReferences.map(({reference}) => reference),
        )
      : new Map();
  const [{reference}] = orderBy(
    corroboratedReferences,
    [
      ({corroboratorCount}) => corroboratorCount,
      ({reference: {subtitleId}}) => dialogueCueCounts.get(subtitleId) ?? 0,
      ({reference: {urlCode}}) => urlCode,
    ],
    ['desc', 'desc', 'asc'],
  );
  return {subtitleId: reference.subtitleId, urlCode: reference.urlCode};
}

function isReferenceCandidate(candidate, videoContext) {
  return (
    !candidate.isSitePack &&
    candidate.fileSubtitleId === candidate.subtitleId &&
    candidate.fileFacts?.isFileValid === true &&
    hasVerifiedHashMatch(candidate, videoContext)
  );
}

async function readDialogueCueCounts(references) {
  const cuesBySubtitleId = await readCandidateCues(references);
  return new Map(
    [...cuesBySubtitleId].map(([subtitleId, cues]) => [
      subtitleId,
      selectDialogueCues(cues, {hasText: true}).length,
    ]),
  );
}
