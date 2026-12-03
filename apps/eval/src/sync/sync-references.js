import {groupBy, orderBy} from 'es-toolkit';
import {parseReleaseName} from '@repo/subtitle-core/release-name/parse-release-name.js';
import {ExpectedClass} from '../constants/expected-class.js';
import {SyncReferenceMode} from '../constants/sync-reference-mode.js';

export const TIER_THREE_FAMILY_SIZE_MINS = Object.freeze([2, 3, 4]);

export const orderByDialogue = candidates =>
  orderBy(candidates, ['dialogueCueCount', 'candidateId'], ['desc', 'asc']);

export const toTextReference = (referenceMode, candidate) =>
  candidate === undefined
    ? null
    : {
        referenceMode,
        referenceCandidateId: candidate.candidateId,
        referenceCues: candidate.cues,
        hasReferenceText: true,
      };

export const toTruthReference = video => ({
  referenceMode: SyncReferenceMode.TRUTH,
  referenceCandidateId: null,
  referenceCues: video.truthCues,
  hasReferenceText: false,
});

export const pickFitsReference = (video, jobCandidate) =>
  toTextReference(
    SyncReferenceMode.FITS_TEXT,
    orderByDialogue(
      video.candidates.filter(
        candidate =>
          candidate.expectedClass === ExpectedClass.FITS &&
          candidate !== jobCandidate,
      ),
    )[0],
  );

const toGroupKey = releaseGroup => releaseGroup?.toLowerCase() ?? null;

const isTierTwoRelease = (videoRelease, releaseName) => {
  const candidateRelease = parseReleaseName(releaseName);
  const candidateGroupKey = toGroupKey(candidateRelease.releaseGroup);
  return (
    candidateRelease.releaseSourceFamily === videoRelease.releaseSourceFamily &&
    candidateGroupKey !== null &&
    candidateGroupKey !== toGroupKey(videoRelease.releaseGroup)
  );
};

export const pickTierTwoReference = video => {
  const {videoRelease} = video;
  if (
    videoRelease.releaseSourceFamily === null ||
    toGroupKey(videoRelease.releaseGroup) === null
  ) {
    return null;
  }
  return toTextReference(
    SyncReferenceMode.TIER_2,
    orderByDialogue(
      video.candidates.filter(candidate =>
        candidate.releaseNames.some(releaseName =>
          isTierTwoRelease(videoRelease, releaseName),
        ),
      ),
    )[0],
  );
};

export const pickTierThreeReference = (video, {familySizeMin}) => {
  const [largestFamily] = orderBy(
    Object.values(
      groupBy(
        video.candidates.filter(candidate => candidate.timeFamily !== null),
        candidate => candidate.timeFamily,
      ),
    ).map(familyMembers => {
      const [bestMember] = orderByDialogue(familyMembers);
      return {familySize: familyMembers.length, bestMember};
    }),
    [
      'familySize',
      ({bestMember}) => bestMember.dialogueCueCount,
      ({bestMember}) => bestMember.candidateId,
    ],
    ['desc', 'desc', 'asc'],
  );
  return largestFamily === undefined || largestFamily.familySize < familySizeMin
    ? null
    : toTextReference(SyncReferenceMode.TIER_3, largestFamily.bestMember);
};
