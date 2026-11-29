import {Op} from 'sequelize';
import {SubtitleAlias} from '../../src/db/models/subtitle-alias.js';
import {SubtitleFile} from '../../src/db/models/subtitle-file.js';
import {SubtitleHashMatch} from '../../src/db/models/subtitle-hash-match.js';
import {SubtitleReferenceComparison} from '../../src/db/models/subtitle-reference-comparison.js';
import {SubtitleVideoBinding} from '../../src/db/models/subtitle-video-binding.js';
import {SubtitleVideoCandidate} from '../../src/db/models/subtitle-video-candidate.js';

export async function countSubtitleDependents(subtitleId) {
  const [
    fileCount,
    candidateCount,
    aliasCount,
    hashMatchCount,
    bindingCount,
    comparisonCount,
  ] = await Promise.all([
    SubtitleFile.count({where: {subtitleId}}),
    SubtitleVideoCandidate.count({where: {subtitleId}}),
    SubtitleAlias.count({where: {subtitleId}}),
    SubtitleHashMatch.count({where: {subtitleId}}),
    SubtitleVideoBinding.count({where: {subtitleId}}),
    SubtitleReferenceComparison.count({
      where: {
        [Op.or]: [
          {candidateSubtitleId: subtitleId},
          {referenceSubtitleId: subtitleId},
        ],
      },
    }),
  ]);
  return {
    fileCount,
    candidateCount,
    aliasCount,
    hashMatchCount,
    bindingCount,
    comparisonCount,
  };
}
