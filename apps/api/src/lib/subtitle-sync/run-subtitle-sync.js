import {randomUUID} from 'node:crypto';
import {timingMapSchema} from '@repo/shared/schemas/timing-map.js';
import {sequelize} from '../../db/index.js';
import {SubtitleFile} from '../../db/models/subtitle-file.js';
import {SubtitleSyncMap} from '../../db/models/subtitle-sync-map.js';
import {Subtitle} from '../../db/models/subtitle.js';
import {redis} from '../../redis/index.js';
import {createLogger} from '../logger.js';
import {isDownloadStored} from '../subtitle-background/background-downloads.js';
import {
  enqueueSubtitleSyncJob,
  raiseSubtitleSyncPriority,
} from '../subtitle-background/background-queues.js';
import {createBackgroundSpendCheck} from '../subtitle-background/quota-spending.js';
import {
  applyListImprovementSwitch,
  readDownloadCredentials,
} from '../subtitle-source-credentials.js';
import {
  FILE_DOWNLOAD_DEADLINE_MS,
  createFileDownloadSignal,
  downloadSubtitleFile,
} from '../subtitle-store/download-subtitle-file.js';
import {readCandidateCues} from '../subtitle-store/read-video-candidates.js';
import {isServableSubtitleFile} from '../subtitle-store/store-subtitle-file.js';
import {userConfigCache} from '../user-config-cache.js';
import {
  readSubtitleSyncMaps,
  toSubtitleSyncPairKey,
} from './read-subtitle-sync-maps.js';
import {
  SUBTITLE_SYNC_METHOD_VERSION,
  SubtitleSyncVerdict,
} from './subtitle-sync-enums.js';
import {runSubtitleSyncTask} from './subtitle-sync-pool.js';

export const SUBTITLE_SYNC_ENGINE_TIMEOUT_MS = 10000;

const SUBTITLE_SYNC_LOCK_PREFIX = 'subtitle-sync-lock:v1:';

const SUBTITLE_SYNC_LOCK_MS =
  SUBTITLE_SYNC_ENGINE_TIMEOUT_MS +
  (FILE_DOWNLOAD_DEADLINE_MS ?? SUBTITLE_SYNC_ENGINE_TIMEOUT_MS);

const UNSYNCED_RESULT = Object.freeze({
  syncVerdict: SubtitleSyncVerdict.UNSYNCED,
  timingMap: null,
  syncCoverage: null,
  syncResidualP90Ms: null,
});

const logger = createLogger('subtitle-sync');
const pendingSyncs = new Map();

redis.defineCommand('releaseSubtitleSyncLock', {
  numberOfKeys: 1,
  lua: `
    if redis.call('GET', KEYS[1]) == ARGV[1] then
      return redis.call('DEL', KEYS[1])
    end
    return 0
  `,
});

export function scheduleSubtitleSync({
  candidateSubtitleId,
  referenceSubtitleId,
  userConfig,
  isViewerWaiting,
  videoContext,
  subtitleSourceRegistry,
}) {
  const pairKey = toSubtitleSyncPairKey({
    candidateSubtitleId,
    referenceSubtitleId,
  });
  const pendingSync = pendingSyncs.get(pairKey);
  if (pendingSync) {
    if (isViewerWaiting) {
      raiseSubtitleSyncPriority(pairKey);
    }
    return pendingSync;
  }
  const subtitleSync = enqueueSubtitleSyncJob({
    jobId: pairKey,
    isViewerWaiting,
    runJob: ({signal}) =>
      runSubtitleSync({
        pair: {candidateSubtitleId, referenceSubtitleId},
        userConfig,
        isViewerWaiting,
        videoContext,
        subtitleSourceRegistry,
        signal,
      }),
  }).finally(() => {
    pendingSyncs.delete(pairKey);
  });
  pendingSyncs.set(pairKey, subtitleSync);
  return subtitleSync;
}

export async function isSubtitleSyncLocked(pair) {
  try {
    return (await redis.exists(toLockKey(pair))) === 1;
  } catch {
    return false;
  }
}

async function runSubtitleSync({pair, signal, ...syncOptions}) {
  const lockToken = randomUUID();
  if (!(await takeSyncLock(pair, lockToken))) {
    return;
  }
  try {
    if ((await readSubtitleSyncMaps([pair])).size > 0) {
      return;
    }
    const syncResult = await syncStoredPair({pair, signal, ...syncOptions});
    if (syncResult) {
      await writeSyncMap(pair, syncResult);
    }
  } finally {
    await releaseSyncLock(pair, lockToken);
  }
}

async function syncStoredPair({
  pair,
  userConfig,
  isViewerWaiting,
  videoContext,
  subtitleSourceRegistry,
  signal,
}) {
  const jobUserConfig = isViewerWaiting
    ? userConfig
    : await userConfigCache.get(userConfig.userConfigId);
  if (!isViewerWaiting && !jobUserConfig) {
    return null;
  }
  const downloadSignal = AbortSignal.any(
    [signal, createFileDownloadSignal()].filter(Boolean),
  );
  const storedSubtitles = await Promise.all(
    [pair.candidateSubtitleId, pair.referenceSubtitleId].map(subtitleId =>
      storeSyncFile({
        subtitleId,
        userConfig: jobUserConfig,
        isViewerWaiting,
        videoContext,
        subtitleSourceRegistry,
        signal: downloadSignal,
      }),
    ),
  );
  if (signal.aborted || !storedSubtitles.every(Boolean)) {
    return null;
  }
  const cuesBySubtitleId = await readCandidateCues(
    storedSubtitles.map(({id, siteFps}) => ({fileSubtitleId: id, siteFps})),
  );
  const candidateCues = cuesBySubtitleId.get(pair.candidateSubtitleId);
  const referenceCues = cuesBySubtitleId.get(pair.referenceSubtitleId);
  if (!candidateCues || !referenceCues) {
    return UNSYNCED_RESULT;
  }
  return alignPair({candidateCues, referenceCues, signal});
}

async function storeSyncFile({
  subtitleId,
  userConfig,
  isViewerWaiting,
  videoContext,
  subtitleSourceRegistry,
  signal,
}) {
  const subtitle =
    await Subtitle.withScope('withStoredFile').findByPk(subtitleId);
  if (!subtitle || subtitle.isSitePack) {
    return null;
  }
  if (subtitle.subtitleFile) {
    return isServableSubtitleFile(subtitle.subtitleFile) ? subtitle : null;
  }
  const subtitleDownload = await downloadSubtitleFile({
    subtitle,
    videoContext,
    cachedUserConfig: userConfig,
    isBackground: !isViewerWaiting,
    subtitleSourceRegistry,
    canSpendCredential: isViewerWaiting
      ? undefined
      : await createSyncSpendCheck({
          subtitle,
          userConfig,
          subtitleSourceRegistry,
          signal,
        }),
    signal,
  });
  return isDownloadStored(subtitleDownload) ? subtitle : null;
}

async function createSyncSpendCheck({
  subtitle,
  userConfig,
  subtitleSourceRegistry,
  signal,
}) {
  const client = subtitleSourceRegistry.getSubtitleSourceClient(
    subtitle.subtitleSource,
  );
  if (!client) {
    return undefined;
  }
  return createBackgroundSpendCheck({
    client,
    cachedUserConfig: userConfig,
    credentials: applyListImprovementSwitch({
      cachedUserConfig: userConfig,
      subtitleSource: subtitle.subtitleSource,
      credentials: await readDownloadCredentials({
        client,
        cachedUserConfig: userConfig,
        isBackground: true,
      }),
    }),
    signal,
  });
}

async function alignPair({candidateCues, referenceCues, signal}) {
  try {
    return toSyncResult(
      await runSubtitleSyncTask(
        {candidateCues, referenceCues, hasReferenceText: true},
        {
          signal: AbortSignal.any([
            signal,
            AbortSignal.timeout(SUBTITLE_SYNC_ENGINE_TIMEOUT_MS),
          ]),
        },
      ),
    );
  } catch (error) {
    if (signal.aborted) {
      return null;
    }
    logger.warn({errorName: error?.name}, 'Subtitle sync engine failed.');
    return UNSYNCED_RESULT;
  }
}

function toSyncResult({timingMap, isSynced, coverage, residualP90Ms}) {
  if (!timingMapSchema.safeParse(timingMap).success) {
    return UNSYNCED_RESULT;
  }
  return {
    syncVerdict: isSynced
      ? SubtitleSyncVerdict.SYNCED
      : SubtitleSyncVerdict.UNSYNCED,
    timingMap,
    syncCoverage: coverage,
    syncResidualP90Ms:
      residualP90Ms === null ? null : Math.round(residualP90Ms),
  };
}

async function writeSyncMap(pair, syncResult) {
  await sequelize.transaction(async transaction => {
    const storedFiles = await SubtitleFile.findAllLocked(
      {
        attributes: ['subtitleId'],
        where: {
          subtitleId: [pair.candidateSubtitleId, pair.referenceSubtitleId],
        },
        raw: true,
      },
      transaction,
    );
    if (storedFiles.length < 2) {
      return;
    }
    await SubtitleSyncMap.upsert(
      {
        ...pair,
        ...syncResult,
        syncMethodVersion: SUBTITLE_SYNC_METHOD_VERSION,
        syncedAt: new Date(),
      },
      {transaction},
    );
  });
}

function toLockKey(pair) {
  return `${SUBTITLE_SYNC_LOCK_PREFIX}${toSubtitleSyncPairKey(pair)}`;
}

async function takeSyncLock(pair, lockToken) {
  try {
    return (
      (await redis.set(
        toLockKey(pair),
        lockToken,
        'PX',
        SUBTITLE_SYNC_LOCK_MS,
        'NX',
      )) !== null
    );
  } catch (error) {
    logger.warn({errorName: error?.name}, 'Subtitle sync lock unavailable.');
    return true;
  }
}

async function releaseSyncLock(pair, lockToken) {
  try {
    await redis.releaseSubtitleSyncLock(toLockKey(pair), lockToken);
  } catch (error) {
    logger.warn({errorName: error?.name}, 'Subtitle sync lock not released.');
  }
}
