import {delay} from 'es-toolkit';
import {config} from '../../config/index.js';
import {
  readSubtitleSyncMaps,
  toSubtitleSyncPairKey,
} from './read-subtitle-sync-maps.js';
import {
  isSubtitleSyncLocked,
  scheduleSubtitleSync,
} from './run-subtitle-sync.js';

const SUBTITLE_SYNC_POLL_INTERVAL_MS = 250;

const pendingHolds = new Map();

export function holdSubtitleSync(syncOptions) {
  const pairKey = toSubtitleSyncPairKey(syncOptions);
  const pendingHold = pendingHolds.get(pairKey);
  if (pendingHold) {
    return pendingHold;
  }
  const subtitleSyncHold = waitForSyncMap(syncOptions).finally(() => {
    pendingHolds.delete(pairKey);
  });
  pendingHolds.set(pairKey, subtitleSyncHold);
  return subtitleSyncHold;
}

export function toSubtitleSyncHoldDeadlineMs(holdStartedAtMs = Date.now()) {
  return holdStartedAtMs + config.subtitleSyncHoldDeadline;
}

async function waitForSyncMap({
  holdDeadlineMs = toSubtitleSyncHoldDeadlineMs(),
  ...syncOptions
}) {
  const pair = {
    candidateSubtitleId: syncOptions.candidateSubtitleId,
    referenceSubtitleId: syncOptions.referenceSubtitleId,
  };
  const pairKey = toSubtitleSyncPairKey(pair);
  let isJobSettled = false;
  const subtitleSync = scheduleSubtitleSync({
    ...syncOptions,
    isViewerWaiting: true,
  }).finally(() => {
    isJobSettled = true;
  });
  for (;;) {
    const syncMap = (await readSubtitleSyncMaps([pair])).get(pairKey);
    const remainingMs = holdDeadlineMs - Date.now();
    if (syncMap || remainingMs <= 0) {
      return syncMap ?? null;
    }
    if (isJobSettled && !(await isSubtitleSyncLocked(pair))) {
      return null;
    }
    const pollDelay = delay(
      Math.min(SUBTITLE_SYNC_POLL_INTERVAL_MS, remainingMs),
    );
    await (isJobSettled ? pollDelay : Promise.race([pollDelay, subtitleSync]));
  }
}
