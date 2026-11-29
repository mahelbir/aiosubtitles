import {describe, expect, it} from 'vitest';
import {parseReleaseName} from '@repo/subtitle-core/release-name/parse-release-name.js';
import {SyncReferenceMode} from '../../src/constants/sync-reference-mode.js';
import {
  pickFitsReference,
  pickTierThreeReference,
  pickTierTwoReference,
  toTruthReference,
} from '../../src/sync/sync-references.js';

const toCandidate = (candidateId, fields) => ({
  candidateId,
  expectedClass: null,
  timeFamily: null,
  releaseNames: [],
  cues: [{startMs: 0, endMs: 1000, text: candidateId}],
  dialogueCueCount: 10,
  ...fields,
});

const toVideo = (
  candidates,
  videoFilename = 'Film.2019.1080p.WEB-DL-GRPA.mkv',
) => ({
  videoCode: 'V90',
  truthCues: [{startMs: 0, endMs: 1000, text: ''}],
  videoRelease: parseReleaseName(videoFilename),
  candidates,
});

describe('toTruthReference', () => {
  it('uses the truth timeline as a reference with no text', () => {
    const video = toVideo([]);
    expect(toTruthReference(video)).toEqual({
      referenceMode: SyncReferenceMode.TRUTH,
      referenceCandidateId: null,
      referenceCues: video.truthCues,
      hasReferenceText: false,
    });
  });
});

describe('pickFitsReference', () => {
  const video = toVideo([
    toCandidate('V90/c1', {expectedClass: 'fits', dialogueCueCount: 10}),
    toCandidate('V90/c2', {expectedClass: 'fits', dialogueCueCount: 30}),
    toCandidate('V90/c3', {expectedClass: 'constant', dialogueCueCount: 90}),
  ]);

  it('takes the fits candidate with the most dialogue cues', () => {
    expect(pickFitsReference(video, video.candidates[2])).toMatchObject({
      referenceMode: SyncReferenceMode.FITS_TEXT,
      referenceCandidateId: 'V90/c2',
      hasReferenceText: true,
    });
  });

  it('takes the next fits candidate when the job candidate is the first', () => {
    expect(
      pickFitsReference(video, video.candidates[1])?.referenceCandidateId,
    ).toBe('V90/c1');
  });

  it('gives no reference without another fits candidate', () => {
    const lonelyVideo = toVideo([video.candidates[0], video.candidates[2]]);
    expect(
      pickFitsReference(lonelyVideo, lonelyVideo.candidates[0]),
    ).toBeNull();
  });
});

describe('pickTierTwoReference', () => {
  it('takes a same-family release from another group', () => {
    const video = toVideo([
      toCandidate('V90/c1', {releaseNames: ['Film.2019.1080p.WEB-DL-GRPA']}),
      toCandidate('V90/c2', {
        releaseNames: ['Film.2019.1080p.BluRay.x264-GRPB'],
        dialogueCueCount: 90,
      }),
      toCandidate('V90/c3', {releaseNames: ['Film.2019.720p.WEBRip-GRPC']}),
    ]);
    expect(pickTierTwoReference(video)).toMatchObject({
      referenceMode: SyncReferenceMode.TIER_2,
      referenceCandidateId: 'V90/c3',
      hasReferenceText: true,
    });
  });

  it('gives no reference when the video name has no group', () => {
    const video = toVideo(
      [toCandidate('V90/c1', {releaseNames: ['Film.2019.WEB-DL-GRPB']})],
      'Film.2019.mkv',
    );
    expect(pickTierTwoReference(video)).toBeNull();
  });
});

describe('pickTierThreeReference', () => {
  const video = toVideo([
    toCandidate('V90/c1', {timeFamily: 'f1', dialogueCueCount: 10}),
    toCandidate('V90/c2', {timeFamily: 'f1', dialogueCueCount: 20}),
    toCandidate('V90/c3', {timeFamily: 'f1', dialogueCueCount: 5}),
    toCandidate('V90/c4', {timeFamily: 'f2', dialogueCueCount: 99}),
    toCandidate('V90/c5', {timeFamily: null, dialogueCueCount: 99}),
  ]);

  it('takes the best member of the largest time family', () => {
    expect(pickTierThreeReference(video, {familySizeMin: 3})).toMatchObject({
      referenceMode: SyncReferenceMode.TIER_3,
      referenceCandidateId: 'V90/c2',
      hasReferenceText: true,
    });
  });

  it('gives no reference when the largest family is below the minimum', () => {
    expect(pickTierThreeReference(video, {familySizeMin: 4})).toBeNull();
  });
});
