import {sortBy} from 'es-toolkit';
import {buildFileFacts} from '@repo/subtitle-core/file-format/file-facts.js';
import {selectDialogueCues} from '@repo/subtitle-core/sync/dialogue-cues.js';
import {buildEvalVideoContext} from '../commands/build-eval-candidates.js';
import {createFrozenStore} from '../corpus/frozen-store.js';
import {readCorpus} from '../corpus/read-corpus.js';
import {toTruthCues} from './score-retimed.js';

const isReferenceEligible = corpusCandidate =>
  corpusCandidate.isValid === true &&
  corpusCandidate.duplicateOf === null &&
  corpusCandidate.rawSha256 !== null;

const readSyncCandidate = async ({corpusCandidate, frozenStore}) => {
  const {fileFacts, parsedSubtitle} = buildFileFacts({
    bytes: await frozenStore.readBlob(corpusCandidate.rawSha256),
    fileNameHint: null,
    expectedLanguageCode: corpusCandidate.languageCode,
    fallbackFrameRate: null,
  });
  const {cues} = parsedSubtitle;
  return {
    candidateId: corpusCandidate.candidateId,
    expectedClass: corpusCandidate.expectedClass,
    timeFamily: corpusCandidate.timeFamily,
    releaseNames: corpusCandidate.parsedRowId.releaseNames,
    languageCode: corpusCandidate.languageCode,
    contentKey: fileFacts.contentKey,
    cues,
    dialogueCueCount: selectDialogueCues(cues, {hasText: true}).length,
  };
};

const readSyncVideo = async ({evalCase, frozenStore}) => ({
  videoCode: evalCase.caseCode,
  videoFilename: evalCase.video.videoFilename,
  truthAuditStatus: evalCase.truthAuditStatus,
  truthKind: evalCase.truthKind,
  truthCues: toTruthCues(evalCase.truthCues),
  videoRelease: buildEvalVideoContext(evalCase).videoRelease,
  candidates: await Promise.all(
    evalCase.candidates
      .filter(isReferenceEligible)
      .map(corpusCandidate =>
        readSyncCandidate({corpusCandidate, frozenStore}),
      ),
  ),
});

export const readSyncVideos = async ({atlasRoot, codenames}) => {
  const frozenStore = createFrozenStore(atlasRoot);
  const evalCases = await readCorpus({atlasRoot, codenames});
  return sortBy(
    await Promise.all(
      evalCases.map(evalCase => readSyncVideo({evalCase, frozenStore})),
    ),
    ['videoCode'],
  );
};

export const listJobCandidates = (video, expectedClasses) =>
  video.candidates.filter(candidate =>
    expectedClasses.includes(candidate.expectedClass),
  );
