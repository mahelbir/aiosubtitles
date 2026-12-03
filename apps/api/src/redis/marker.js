import {redis} from './index.js';

export async function claimRedisMarker(markerKey, markerTtl) {
  if (markerTtl === 0) {
    return true;
  }
  try {
    return Boolean(await redis.set(markerKey, '1', 'EX', markerTtl, 'NX'));
  } catch {
    return false;
  }
}
