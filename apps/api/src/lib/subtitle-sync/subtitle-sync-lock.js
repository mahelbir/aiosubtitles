import {randomUUID} from 'node:crypto';
import {redis} from '../../redis/index.js';
import {createLogger} from '../logger.js';
import {toSubtitleSyncPairKey} from './read-subtitle-sync-maps.js';

const SUBTITLE_SYNC_LOCK_PREFIX = 'subtitle-sync-lock:v1:';

const logger = createLogger('subtitle-sync');

redis.defineCommand('releaseSubtitleSyncLock', {
  numberOfKeys: 1,
  lua: `
    if redis.call('GET', KEYS[1]) == ARGV[1] then
      return redis.call('DEL', KEYS[1])
    end
    return 0
  `,
});

export async function takeSubtitleSyncLock(pair, lockMs) {
  const lockToken = randomUUID();
  try {
    const isTaken =
      (await redis.set(toLockKey(pair), lockToken, 'PX', lockMs, 'NX')) !==
      null;
    return isTaken ? lockToken : null;
  } catch (error) {
    logger.warn({err: error}, 'Subtitle sync lock unavailable.');
    return lockToken;
  }
}

export async function releaseSubtitleSyncLock(pair, lockToken) {
  try {
    await redis.releaseSubtitleSyncLock(toLockKey(pair), lockToken);
  } catch (error) {
    logger.warn({err: error}, 'Subtitle sync lock not released.');
  }
}

export async function isSubtitleSyncLocked(pair) {
  try {
    return (await redis.exists(toLockKey(pair))) === 1;
  } catch {
    return false;
  }
}

function toLockKey(pair) {
  return `${SUBTITLE_SYNC_LOCK_PREFIX}${toSubtitleSyncPairKey(pair)}`;
}
