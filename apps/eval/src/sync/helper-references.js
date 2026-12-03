import {orderBy} from 'es-toolkit';
import {isMeaninglessName} from '@repo/subtitle-core/release-name/meaningless-name.js';
import {toReleaseNameKey} from '@repo/subtitle-core/release-name/release-name-key.js';
import {SUBTITLE_SYNC_FIT_THRESHOLDS} from '@repo/subtitle-core/sync/check-sync-fit.js';
import {compareCueTimings} from '@repo/subtitle-core/timing/compare-cue-timings.js';
import {SyncReferenceMode} from '../constants/sync-reference-mode.js';
import {listJobCandidates} from './read-sync-videos.js';
import {orderByDialogue, toTextReference} from './sync-references.js';

const toHelperReference = (referenceMode, referenceFile) =>
  referenceFile === undefined
    ? null
    : {
        ...toTextReference(referenceMode, referenceFile),
        referenceLanguageCode: referenceFile.languageCode,
      };

const isInTimeFamily = ({candidateCues, referenceCues, timingSettings}) =>
  compareCueTimings({candidateCues, referenceCues, timingSettings})
    .isSameTimeFamily;

const toVideoNameKey = videoFilename =>
  videoFilename == null || isMeaninglessName(videoFilename)
    ? ''
    : toReleaseNameKey(videoFilename);

export const pickExactNameReference = (video, {helperFiles}) => {
  const videoNameKey = toVideoNameKey(video.videoFilename);
  if (videoNameKey === '') {
    return null;
  }
  const [bestMatch] = orderByDialogue(
    [...helperFiles, ...video.candidates].filter(poolFile =>
      poolFile.releaseNames.some(
        releaseName => toReleaseNameKey(releaseName) === videoNameKey,
      ),
    ),
  );
  return toHelperReference(SyncReferenceMode.EXACT_NAME, bestMatch);
};

const listCorroborators = ({referenceFile, poolFiles, timingSettings}) =>
  poolFiles.filter(
    poolFile =>
      poolFile.contentKey !== referenceFile.contentKey &&
      isInTimeFamily({
        candidateCues: poolFile.cues,
        referenceCues: referenceFile.cues,
        timingSettings,
      }),
  );

const countContentKeys = corroborators =>
  new Set(corroborators.map(({contentKey}) => contentKey)).size;

export const pickConsensusReference = (
  video,
  {helperFiles, corroboratorMin, timingSettings},
) => {
  const consensusEntries = helperFiles.map(helperFile => {
    const userLanguageCorroborators = listCorroborators({
      referenceFile: helperFile,
      poolFiles: video.candidates,
      timingSettings,
    });
    const helperCorroborators = listCorroborators({
      referenceFile: helperFile,
      poolFiles: helperFiles,
      timingSettings,
    });
    return {
      helperFile,
      userLanguageCorroboratorCount: countContentKeys(
        userLanguageCorroborators,
      ),
      corroboratorCount: countContentKeys([
        ...userLanguageCorroborators,
        ...helperCorroborators,
      ]),
    };
  });
  const [bestEntry] = orderBy(
    consensusEntries.filter(
      consensusEntry =>
        consensusEntry.userLanguageCorroboratorCount >= 1 &&
        consensusEntry.corroboratorCount >= corroboratorMin,
    ),
    [
      'corroboratorCount',
      ({helperFile}) => helperFile.dialogueCueCount,
      ({helperFile}) => helperFile.candidateId,
    ],
    ['desc', 'desc', 'asc'],
  );
  return toHelperReference(SyncReferenceMode.CONSENSUS, bestEntry?.helperFile);
};

export const listHelperTierJobSpecs = (
  video,
  reference,
  {jobClasses, timingSettings},
) =>
  listJobCandidates(video, jobClasses)
    .filter(
      jobCandidate =>
        jobCandidate.candidateId !== reference.referenceCandidateId &&
        !isInTimeFamily({
          candidateCues: jobCandidate.cues,
          referenceCues: reference.referenceCues,
          timingSettings,
        }),
    )
    .map(jobCandidate => ({video, jobCandidate, reference}));

export const isCrossLanguagePair = ({reference, jobCandidate}) =>
  reference.referenceLanguageCode !== jobCandidate.languageCode;

export const pickPairThresholds = ({
  reference,
  jobCandidate,
  crossLanguageThresholds = null,
}) =>
  crossLanguageThresholds !== null &&
  isCrossLanguagePair({reference, jobCandidate})
    ? crossLanguageThresholds
    : SUBTITLE_SYNC_FIT_THRESHOLDS;
