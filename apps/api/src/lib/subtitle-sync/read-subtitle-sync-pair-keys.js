import {Op} from 'sequelize';
import {SubtitleVideoBinding} from '../../db/models/subtitle-video-binding.js';
import {Subtitle} from '../../db/models/subtitle.js';
import {toSubtitleSyncPairKey} from './read-subtitle-sync-maps.js';

export async function readSubtitleSyncPairKeys({
  candidates,
  referenceSubtitleId,
  videoId,
}) {
  const packCandidates = candidates.filter(({isSitePack}) => isSitePack);
  const innerSubtitleIds = await readBoundInnerSubtitleIds({
    packCandidates,
    videoId,
  });
  return new Map(
    candidates.map(({subtitleId, isSitePack}) => {
      const candidateSubtitleId = isSitePack
        ? (innerSubtitleIds.get(subtitleId) ?? null)
        : subtitleId;
      return [
        subtitleId,
        candidateSubtitleId === null
          ? null
          : toSubtitleSyncPairKey({candidateSubtitleId, referenceSubtitleId}),
      ];
    }),
  );
}

async function readBoundInnerSubtitleIds({packCandidates, videoId}) {
  const innerSubtitleIds = new Map();
  if (packCandidates.length === 0) {
    return innerSubtitleIds;
  }
  const bindings = await SubtitleVideoBinding.withScope('binding').findAll({
    where: {
      videoId,
      subtitleId: packCandidates.map(({subtitleId}) => subtitleId),
    },
    raw: true,
  });
  if (bindings.length === 0) {
    return innerSubtitleIds;
  }
  const packBySubtitleId = new Map(
    packCandidates.map(packCandidate => [
      packCandidate.subtitleId,
      packCandidate,
    ]),
  );
  const boundEntries = bindings.map(({subtitleId, boundArchiveEntryPath}) => {
    const {subtitleSource, siteFileId} = packBySubtitleId.get(subtitleId);
    return {
      packSubtitleId: subtitleId,
      subtitleSource,
      siteFileId,
      archiveEntryPath: boundArchiveEntryPath,
    };
  });
  const innerSubtitles = await Subtitle.withScope('download').findAll({
    where: {
      [Op.or]: boundEntries.map(
        ({subtitleSource, siteFileId, archiveEntryPath}) => ({
          subtitleSource,
          siteFileId,
          archiveEntryPath,
        }),
      ),
    },
    raw: true,
  });
  for (const boundEntry of boundEntries) {
    const innerSubtitle = innerSubtitles.find(
      ({subtitleSource, siteFileId, archiveEntryPath}) =>
        subtitleSource === boundEntry.subtitleSource &&
        siteFileId === boundEntry.siteFileId &&
        archiveEntryPath === boundEntry.archiveEntryPath,
    );
    if (innerSubtitle) {
      innerSubtitleIds.set(boundEntry.packSubtitleId, innerSubtitle.id);
    }
  }
  return innerSubtitleIds;
}
