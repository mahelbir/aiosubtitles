import {delay} from 'es-toolkit';
import {config} from '../../config/index.js';
import {
  readSubtitleSyncMaps,
  toSubtitleSyncPairKey,
} from './read-subtitle-sync-maps.js';
import {
  isListSubtitleSyncPending,
  scheduleSubtitleSync,
} from './run-subtitle-sync.js';
import {isSubtitleSyncLocked} from './subtitle-sync-lock.js';

const SUBTITLE_SYNC_POLL_INTERVAL_MS = 250;

const pendingHolds = new Map();

export function toSubtitleSyncHoldDeadlineMs(holdStartedAtMs = Date.now()) {
  return holdStartedAtMs + config.subtitleSyncHoldDeadline;
}

export function holdSubtitleSync({
  holdDeadlineMs = toSubtitleSyncHoldDeadlineMs(),
  ...syncOptions
}) {
  const pairKey = toSubtitleSyncPairKey(syncOptions);
  let syncHold = pendingHolds.get(pairKey);
  if (syncHold) {
    syncHold.holdDeadlineMs = Math.max(syncHold.holdDeadlineMs, holdDeadlineMs);
  } else {
    syncHold = {holdDeadlineMs};
    syncHold.syncMapRead = pollSyncMap(syncHold, syncOptions).finally(() => {
      pendingHolds.delete(pairKey);
    });
    pendingHolds.set(pairKey, syncHold);
  }
  return waitUntilDeadline(syncHold.syncMapRead, holdDeadlineMs);
}

async function waitUntilDeadline(syncMapRead, holdDeadlineMs) {
  let deadlineTimer;
  const deadlinePassed = new Promise(resolve => {
    deadlineTimer = setTimeout(
      resolve,
      Math.max(0, holdDeadlineMs - Date.now()),
      null,
    );
  });
  try {
    return await Promise.race([syncMapRead, deadlinePassed]);
  } finally {
    clearTimeout(deadlineTimer);
  }
}

async function pollSyncMap(syncHold, syncOptions) {
  const pair = {
    candidateSubtitleId: syncOptions.candidateSubtitleId,
    referenceSubtitleId: syncOptions.referenceSubtitleId,
  };
  const pairKey = toSubtitleSyncPairKey(pair);
  let canStartViewerSync = isListSubtitleSyncPending(pair);
  let subtitleSync = startViewerSync(syncOptions);
  for (;;) {
    const isSyncIdle =
      subtitleSync.isSettled && !(await isSubtitleSyncLocked(pair));
    const syncMap = (await readSubtitleSyncMaps([pair])).get(pairKey);
    const remainingMs = syncHold.holdDeadlineMs - Date.now();
    if (syncMap || remainingMs <= 0) {
      return syncMap ?? null;
    }
    if (isSyncIdle) {
      if (!canStartViewerSync) {
        return null;
      }
      canStartViewerSync = false;
      subtitleSync = startViewerSync(syncOptions);
      continue;
    }
    const pollDelay = delay(
      Math.min(SUBTITLE_SYNC_POLL_INTERVAL_MS, remainingMs),
    );
    await (subtitleSync.isSettled
      ? pollDelay
      : Promise.race([pollDelay, subtitleSync.syncDone]));
  }
}

function startViewerSync(syncOptions) {
  const subtitleSync = {isSettled: false};
  subtitleSync.syncDone = scheduleSubtitleSync({
    ...syncOptions,
    isViewerWaiting: true,
  }).finally(() => {
    subtitleSync.isSettled = true;
  });
  return subtitleSync;
}
