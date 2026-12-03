import {describe, expect, it} from 'vitest';
import {SUBTITLE_SYNC_FIT_THRESHOLDS} from '@repo/subtitle-core/sync/check-sync-fit.js';
import {DEFAULT_TIMING_SETTINGS} from '@repo/subtitle-core/timing/compare-cue-timings.js';
import {SyncReferenceMode} from '../../src/constants/sync-reference-mode.js';
import {
  listHelperTierJobSpecs,
  pickConsensusReference,
  pickExactNameReference,
  pickPairThresholds,
} from '../../src/sync/helper-references.js';
import {buildTruthPairs, shiftCues, toSpokenCues} from './helpers/sync-cues.js';

const VIDEO_FILENAME = 'Film.2019.1080p.WEB-DL-GRPA.mkv';
const BASE_CUES = toSpokenCues(buildTruthPairs(40));
const SHIFTED_CUES = shiftCues(BASE_CUES, 7000);

const toCandidate = (candidateId, fields) => ({
  candidateId,
  expectedClass: null,
  languageCode: 'tur',
  releaseNames: [],
  contentKey: `key-${candidateId}`,
  cues: BASE_CUES,
  dialogueCueCount: 40,
  ...fields,
});

const toHelperFile = (candidateId, fields) =>
  toCandidate(candidateId, {
    languageCode: 'eng',
    isHelperFile: true,
    ...fields,
  });

const toVideo = (candidates, videoFilename = VIDEO_FILENAME) => ({
  videoCode: 'V90',
  videoFilename,
  candidates,
});

const pickConsensusAt = (video, helperFiles, corroboratorMin) =>
  pickConsensusReference(video, {
    helperFiles,
    corroboratorMin,
    timingSettings: DEFAULT_TIMING_SETTINGS,
  });

describe('pickExactNameReference', () => {
  it('picks the helper file whose release name has the video name key', () => {
    const helperFiles = [
      toHelperFile('V90/h01', {releaseNames: ['film 2019 1080p web dl grpa']}),
      toHelperFile('V90/h02', {
        releaseNames: ['Film.2019.720p.HDTV-OTHER'],
        dialogueCueCount: 90,
      }),
    ];
    const video = toVideo([
      toCandidate('V90/c1', {releaseNames: ['Film.2019.1080p.BluRay-GRPB']}),
    ]);
    expect(pickExactNameReference(video, {helperFiles})).toEqual({
      referenceMode: SyncReferenceMode.EXACT_NAME,
      referenceCandidateId: 'V90/h01',
      referenceCues: BASE_CUES,
      hasReferenceText: true,
      referenceLanguageCode: 'eng',
    });
    expect(SyncReferenceMode.EXACT_NAME).toBe('exact-name');
  });

  it('gives no exact-name reference for a meaningless or missing stream name', () => {
    const helperFiles = [
      toHelperFile('V90/h01', {releaseNames: ['video', 'video.mkv']}),
    ];
    expect(
      pickExactNameReference(toVideo([], 'video.mkv'), {helperFiles}),
    ).toBeNull();
    expect(pickExactNameReference(toVideo([], null), {helperFiles})).toBeNull();
    expect(
      pickExactNameReference(toVideo([], '...'), {helperFiles}),
    ).toBeNull();
  });

  it('prefers more dialogue cues, then the lowest id, among exact matches', () => {
    const releaseNames = ['Film.2019.1080p.WEB-DL-GRPA'];
    const helperFiles = [
      toHelperFile('V90/h01', {releaseNames, dialogueCueCount: 30}),
      toHelperFile('V90/h02', {releaseNames, dialogueCueCount: 50}),
    ];
    const tiedVideo = toVideo([
      toCandidate('V90/c1', {releaseNames, dialogueCueCount: 50}),
    ]);
    expect(pickExactNameReference(tiedVideo, {helperFiles})).toMatchObject({
      referenceCandidateId: 'V90/c1',
      referenceLanguageCode: 'tur',
    });
    const fewerCuesVideo = toVideo([
      toCandidate('V90/c1', {releaseNames, dialogueCueCount: 40}),
    ]);
    expect(
      pickExactNameReference(fewerCuesVideo, {helperFiles})
        ?.referenceCandidateId,
    ).toBe('V90/h02');
  });
});

describe('pickConsensusReference', () => {
  it('picks the helper file corroborated by a user-language candidate', () => {
    const helperFiles = [
      toHelperFile('V90/h01'),
      toHelperFile('V90/h02', {cues: SHIFTED_CUES}),
    ];
    const video = toVideo([toCandidate('V90/c1')]);
    expect(pickConsensusAt(video, helperFiles, 1)).toEqual({
      referenceMode: SyncReferenceMode.CONSENSUS,
      referenceCandidateId: 'V90/h01',
      referenceCues: BASE_CUES,
      hasReferenceText: true,
      referenceLanguageCode: 'eng',
    });
    expect(SyncReferenceMode.CONSENSUS).toBe('consensus');
  });

  it('prefers the most corroborators over more dialogue cues', () => {
    const helperFiles = [
      toHelperFile('V90/h01', {dialogueCueCount: 10}),
      toHelperFile('V90/h02', {cues: SHIFTED_CUES, dialogueCueCount: 90}),
    ];
    const video = toVideo([
      toCandidate('V90/c1'),
      toCandidate('V90/c2'),
      toCandidate('V90/c3', {cues: SHIFTED_CUES}),
    ]);
    expect(pickConsensusAt(video, helperFiles, 1)?.referenceCandidateId).toBe(
      'V90/h01',
    );
  });

  it('breaks a corroborator tie on dialogue cues, then on the lowest id', () => {
    const video = toVideo([toCandidate('V90/c1')]);
    const moreCuesHelperFiles = [
      toHelperFile('V90/h01', {dialogueCueCount: 30}),
      toHelperFile('V90/h02', {dialogueCueCount: 50}),
    ];
    expect(
      pickConsensusAt(video, moreCuesHelperFiles, 1)?.referenceCandidateId,
    ).toBe('V90/h02');
    const equalCuesHelperFiles = [
      toHelperFile('V90/h02', {dialogueCueCount: 50}),
      toHelperFile('V90/h01', {dialogueCueCount: 50}),
    ];
    expect(
      pickConsensusAt(video, equalCuesHelperFiles, 1)?.referenceCandidateId,
    ).toBe('V90/h01');
  });

  it('refuses a family with only helper corroborators', () => {
    const helperFiles = [toHelperFile('V90/h01'), toHelperFile('V90/h02')];
    const video = toVideo([toCandidate('V90/c1', {cues: SHIFTED_CUES})]);
    expect(pickConsensusAt(video, helperFiles, 1)).toBeNull();
  });

  it('never counts a same-content file as a corroborator', () => {
    const helperFiles = [toHelperFile('V90/h01', {contentKey: 'shared-key'})];
    const video = toVideo([toCandidate('V90/c1', {contentKey: 'shared-key'})]);
    expect(pickConsensusAt(video, helperFiles, 1)).toBeNull();
  });

  it('counts corroborators sharing a content key once', () => {
    const helperFiles = [
      toHelperFile('V90/h01'),
      toHelperFile('V90/h02', {contentKey: 'copied-key'}),
    ];
    const video = toVideo([toCandidate('V90/c1', {contentKey: 'copied-key'})]);
    expect(pickConsensusAt(video, helperFiles, 2)).toBeNull();
    expect(pickConsensusAt(video, helperFiles, 1)?.referenceCandidateId).toBe(
      'V90/h01',
    );
  });

  it('honours the corroborator minimum', () => {
    const helperFiles = [toHelperFile('V90/h01'), toHelperFile('V90/h02')];
    const video = toVideo([toCandidate('V90/c1')]);
    expect(pickConsensusAt(video, helperFiles, 3)).toBeNull();
    expect(pickConsensusAt(video, helperFiles, 2)?.referenceCandidateId).toBe(
      'V90/h01',
    );
  });
});

describe('listHelperTierJobSpecs', () => {
  it('leaves reference-family members out of the tier jobs', () => {
    const video = toVideo([
      toCandidate('V90/c1', {expectedClass: 'fits'}),
      toCandidate('V90/c2', {
        expectedClass: 'fits',
        cues: SHIFTED_CUES,
        releaseNames: ['Film.2019.1080p.WEB-DL-GRPA'],
      }),
      toCandidate('V90/c3', {expectedClass: 'constant', cues: SHIFTED_CUES}),
      toCandidate('V90/c4', {cues: SHIFTED_CUES}),
    ]);
    const tierSettings = {
      jobClasses: ['fits', 'constant'],
      timingSettings: DEFAULT_TIMING_SETTINGS,
    };
    const helperReference = pickConsensusAt(
      video,
      [toHelperFile('V90/h01')],
      1,
    );
    const helperJobSpecs = listHelperTierJobSpecs(
      video,
      helperReference,
      tierSettings,
    );
    expect(helperJobSpecs).toEqual([
      {video, jobCandidate: video.candidates[1], reference: helperReference},
      {video, jobCandidate: video.candidates[2], reference: helperReference},
    ]);
    const candidateReference = pickExactNameReference(video, {
      helperFiles: [],
    });
    expect(candidateReference?.referenceCandidateId).toBe('V90/c2');
    expect(
      listHelperTierJobSpecs(video, candidateReference, tierSettings).map(
        ({jobCandidate}) => jobCandidate.candidateId,
      ),
    ).toEqual(['V90/c1']);
  });
});

describe('pickPairThresholds', () => {
  it('uses the cross-language set only for a cross-language pair', () => {
    const crossLanguageThresholds = {
      ...SUBTITLE_SYNC_FIT_THRESHOLDS,
      coverage: 0.8,
    };
    const jobCandidate = toCandidate('V90/c1');
    const englishReference = {referenceLanguageCode: 'eng'};
    const turkishReference = {referenceLanguageCode: 'tur'};
    expect(
      pickPairThresholds({
        reference: englishReference,
        jobCandidate,
        crossLanguageThresholds,
      }),
    ).toBe(crossLanguageThresholds);
    expect(
      pickPairThresholds({
        reference: turkishReference,
        jobCandidate,
        crossLanguageThresholds,
      }),
    ).toBe(SUBTITLE_SYNC_FIT_THRESHOLDS);
    expect(
      pickPairThresholds({
        reference: englishReference,
        jobCandidate,
        crossLanguageThresholds: null,
      }),
    ).toBe(SUBTITLE_SYNC_FIT_THRESHOLDS);
    expect(
      pickPairThresholds({reference: englishReference, jobCandidate}),
    ).toBe(SUBTITLE_SYNC_FIT_THRESHOLDS);
  });
});
