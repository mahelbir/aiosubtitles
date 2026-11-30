import {Op} from 'sequelize';
import {SubtitleSyncMap} from '../../db/models/subtitle-sync-map.js';
import {SUBTITLE_SYNC_METHOD_VERSION} from './subtitle-sync-enums.js';

export function toSubtitleSyncPairKey({
  candidateSubtitleId,
  referenceSubtitleId,
}) {
  return `${candidateSubtitleId}:${referenceSubtitleId}`;
}

export function fromSubtitleSyncPairKey(pairKey) {
  const [candidateSubtitleId, referenceSubtitleId] = pairKey.split(':');
  return {candidateSubtitleId, referenceSubtitleId};
}

export async function readSubtitleSyncMaps(pairs) {
  const syncMaps = new Map();
  if (pairs.length === 0) {
    return syncMaps;
  }
  const storedMaps = await SubtitleSyncMap.withScope('verdict').findAll({
    where: {
      syncMethodVersion: SUBTITLE_SYNC_METHOD_VERSION,
      [Op.or]: pairs.map(({candidateSubtitleId, referenceSubtitleId}) => ({
        candidateSubtitleId,
        referenceSubtitleId,
      })),
    },
    raw: true,
  });
  for (const storedMap of storedMaps) {
    syncMaps.set(toSubtitleSyncPairKey(storedMap), {
      syncVerdict: storedMap.syncVerdict,
      timingMap: storedMap.timingMap,
    });
  }
  return syncMaps;
}
