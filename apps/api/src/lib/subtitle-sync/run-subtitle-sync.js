import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {timingMapSchema} from '@repo/shared/schemas/timing-map.js';
import {sequelize} from '../../db/index.js';
import {SubtitleFile} from '../../db/models/subtitle-file.js';
import {SubtitleSyncMap} from '../../db/models/subtitle-sync-map.js';
import {Subtitle} from '../../db/models/subtitle.js';
import {createLogger} from '../logger.js';
import {
  isBackgroundDownloadAllowed,
  isDownloadStored,
} from '../subtitle-background/background-downloads.js';
import {
  enqueueSubtitleSyncJob,
  raiseSubtitleSyncPriority,
  trackBackgroundJob,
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
import {bindPackEntry} from '../subtitle-store/pack-binding.js';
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
import {
  releaseSubtitleSyncLock,
  takeSubtitleSyncLock,
} from './subtitle-sync-lock.js';
import {runSubtitleSyncTask} from './subtitle-sync-pool.js';

export const SUBTITLE_SYNC_ENGINE_TIMEOUT_MS = 10000;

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

export function scheduleSubtitleSync({
  candidateSubtitleId,
  referenceSubtitleId,
  userConfig,
  isViewerWaiting,
  isHashReference = false,
  videoContext,
  subtitleSourceRegistry,
}) {
  const pair = {candidateSubtitleId, referenceSubtitleId};
  const pairKey = toSubtitleSyncPairKey(pair);
  const pendingSync = pendingSyncs.get(pairKey);
  if (pendingSync) {
    if (isViewerWaiting && !pendingSync.hasWaitingViewer) {
      pendingSync.hasWaitingViewer = true;
      pendingSync.viewerJoin.resolve(userConfig);
      raiseSubtitleSyncPriority(pairKey);
    }
    return pendingSync.subtitleSync;
  }
  const syncJob = {
    isViewerWaiting,
    isHashReference,
    hasWaitingViewer: isViewerWaiting,
    viewerJoin: Promise.withResolvers(),
  };
  syncJob.subtitleSync = trackBackgroundJob(async ({signal}) => {
    try {
      await runSubtitleSync({
        pair,
        syncJob,
        userConfig,
        videoContext,
        subtitleSourceRegistry,
        signal,
      });
    } catch (error) {
      if (!signal.aborted) {
        logger.warn({err: error}, 'Subtitle sync job failed.');
      }
    }
  }).finally(() => {
    pendingSyncs.delete(pairKey);
  });
  pendingSyncs.set(pairKey, syncJob);
  return syncJob.subtitleSync;
}

export function isListSubtitleSyncPending(pair) {
  return (
    pendingSyncs.get(toSubtitleSyncPairKey(pair))?.isViewerWaiting === false
  );
}

async function runSubtitleSync({pair, syncJob, ...syncOptions}) {
  const lockToken = await takeSubtitleSyncLock(pair, SUBTITLE_SYNC_LOCK_MS);
  if (!lockToken) {
    return;
  }
  try {
    if ((await readSubtitleSyncMaps([pair])).size > 0) {
      return;
    }
    const storedPair = await storePair({pair, syncJob, ...syncOptions});
    if (storedPair) {
      await enqueueSubtitleSyncJob({
        jobId: toSubtitleSyncPairKey(pair),
        isViewerWaiting: syncJob.hasWaitingViewer,
        runJob: ({signal}) => syncStoredPair({...storedPair, signal}),
      });
    }
  } finally {
    await releaseSubtitleSyncLock(pair, lockToken);
  }
}

async function storePair({
  pair,
  userConfig,
  syncJob,
  videoContext,
  subtitleSourceRegistry,
  signal,
}) {
  const {isViewerWaiting} = syncJob;
  const jobUserConfig = isViewerWaiting
    ? userConfig
    : await userConfigCache.get(userConfig.userConfigId);
  if (!isViewerWaiting && !jobUserConfig) {
    return null;
  }
  const storedSubtitles = await Promise.all(
    [
      {subtitleId: pair.candidateSubtitleId, canBePack: true},
      {subtitleId: pair.referenceSubtitleId, canBePack: false},
    ].map(syncFile =>
      storeSyncFile({
        ...syncFile,
        userConfig: jobUserConfig,
        syncJob,
        videoContext,
        subtitleSourceRegistry,
        signal,
      }),
    ),
  );
  if (signal.aborted || !storedSubtitles.every(Boolean)) {
    return null;
  }
  const [candidateSubtitle, referenceSubtitle] = storedSubtitles;
  const syncPair = {
    candidateSubtitleId: candidateSubtitle.id,
    referenceSubtitleId: referenceSubtitle.id,
  };
  if (
    syncPair.candidateSubtitleId !== pair.candidateSubtitleId &&
    (await readSubtitleSyncMaps([syncPair])).size > 0
  ) {
    return null;
  }
  return {syncPair, storedSubtitles};
}

async function syncStoredPair({syncPair, storedSubtitles, signal}) {
  const cuesBySubtitleId = await readCandidateCues(
    storedSubtitles.map(({id, siteFps}) => ({fileSubtitleId: id, siteFps})),
  );
  const candidateCues = cuesBySubtitleId.get(syncPair.candidateSubtitleId);
  const referenceCues = cuesBySubtitleId.get(syncPair.referenceSubtitleId);
  const syncResult =
    candidateCues && referenceCues
      ? await alignPair({candidateCues, referenceCues, signal})
      : UNSYNCED_RESULT;
  if (syncResult) {
    await writeSyncMap(syncPair, syncResult);
  }
}

async function storeSyncFile({subtitleId, canBePack, ...downloadOptions}) {
  const subtitle =
    await Subtitle.withScope('withStoredFile').findByPk(subtitleId);
  if (!subtitle || (subtitle.isSitePack && !canBePack)) {
    return null;
  }
  if (subtitle.isSitePack) {
    return storePackSyncFile({packSubtitle: subtitle, ...downloadOptions});
  }
  if (subtitle.subtitleFile) {
    return toServableSubtitle(subtitle);
  }
  return (await downloadSyncFile({subtitle, ...downloadOptions}))
    ? subtitle
    : null;
}

async function storePackSyncFile({packSubtitle, ...downloadOptions}) {
  const packEntry = {packSubtitle, ...downloadOptions.videoContext};
  const boundSubtitle = toServableSubtitle(await bindPackEntry(packEntry));
  if (boundSubtitle) {
    return boundSubtitle;
  }
  if (!(await downloadSyncFile({subtitle: packSubtitle, ...downloadOptions}))) {
    return null;
  }
  return toServableSubtitle(await bindPackEntry(packEntry));
}

function toServableSubtitle(subtitle) {
  return subtitle?.subtitleFile && isServableSubtitleFile(subtitle.subtitleFile)
    ? subtitle
    : null;
}

async function downloadSyncFile({
  subtitle,
  userConfig,
  syncJob,
  videoContext,
  subtitleSourceRegistry,
  signal,
}) {
  const {subtitleSource} = subtitle;
  const client = subtitleSourceRegistry.getSubtitleSourceClient(subtitleSource);
  const fileDownload = {
    subtitle,
    videoContext,
    cachedUserConfig: userConfig,
    subtitleSourceRegistry,
  };
  if (!client) {
    return false;
  }
  if (syncJob.isViewerWaiting) {
    return downloadViewerSyncFile(fileDownload, signal);
  }
  if (syncJob.hasWaitingViewer) {
    return downloadJoinedViewerSyncFile({fileDownload, syncJob, signal});
  }
  if (
    !isBackgroundDownloadAllowed({
      client,
      cachedUserConfig: userConfig,
      candidate: subtitle,
    })
  ) {
    return false;
  }
  const listDownload = downloadListSyncFile({
    fileDownload,
    client,
    syncJob,
    signal,
  });
  let isListDownloadSettled = false;
  const viewerDownload = syncJob.viewerJoin.promise.then(
    () =>
      !isListDownloadSettled &&
      downloadJoinedViewerSyncFile({fileDownload, syncJob, signal}),
  );
  return Promise.race([
    listDownload.then(subtitleDownload => {
      const isStored =
        subtitleDownload !== null && isDownloadStored(subtitleDownload);
      if (!isStored && syncJob.hasWaitingViewer) {
        return viewerDownload;
      }
      isListDownloadSettled = true;
      return isStored;
    }),
    viewerDownload,
  ]);
}

async function downloadListSyncFile({fileDownload, client, syncJob, signal}) {
  try {
    const canSpendCredential = await createSyncSpendCheck({
      client,
      userConfig: fileDownload.cachedUserConfig,
      syncJob,
      signal,
    });
    return syncJob.hasWaitingViewer
      ? null
      : await downloadSubtitleFile({
          ...fileDownload,
          isBackground: true,
          canSpendCredential,
          signal: toDownloadSignal(signal),
        });
  } catch (error) {
    if (!signal.aborted) {
      logger.warn(
        {subtitleSource: client.subtitleSource, errorName: error?.name},
        'Subtitle sync download failed.',
      );
    }
    return null;
  }
}

async function downloadJoinedViewerSyncFile({fileDownload, syncJob, signal}) {
  return downloadViewerSyncFile(
    {...fileDownload, cachedUserConfig: await syncJob.viewerJoin.promise},
    signal,
  );
}

async function downloadViewerSyncFile(fileDownload, signal) {
  return isDownloadStored(
    await downloadSubtitleFile({
      ...fileDownload,
      isBackground: false,
      signal: toDownloadSignal(signal),
    }),
  );
}

function toDownloadSignal(signal) {
  return AbortSignal.any([signal, createFileDownloadSignal()].filter(Boolean));
}

async function createSyncSpendCheck({client, userConfig, syncJob, signal}) {
  if (
    client.subtitleSource === SubtitleSource.OPENSUBTITLES &&
    !syncJob.isHashReference
  ) {
    return refuseCredentialSpend;
  }
  return createBackgroundSpendCheck({
    client,
    cachedUserConfig: userConfig,
    credentials: applyListImprovementSwitch({
      cachedUserConfig: userConfig,
      subtitleSource: client.subtitleSource,
      credentials: await readDownloadCredentials({
        client,
        cachedUserConfig: userConfig,
        isBackground: true,
      }),
    }),
    signal,
  });
}

async function refuseCredentialSpend() {
  return false;
}

async function alignPair({candidateCues, referenceCues, signal}) {
  const engineDeadline = AbortSignal.timeout(SUBTITLE_SYNC_ENGINE_TIMEOUT_MS);
  try {
    const engineResult = await runSubtitleSyncTask(
      {candidateCues, referenceCues, hasReferenceText: true},
      {signal: AbortSignal.any([signal, engineDeadline])},
    );
    if (engineResult.isEngineFailed) {
      logger.warn(
        {errorName: engineResult.engineErrorName},
        'Subtitle sync engine failed.',
      );
      return UNSYNCED_RESULT;
    }
    return toSyncResult(engineResult);
  } catch (error) {
    if (signal.aborted) {
      return null;
    }
    if (engineDeadline.aborted) {
      logger.warn('Subtitle sync engine timed out.');
      return UNSYNCED_RESULT;
    }
    logger.error({err: error}, 'Subtitle sync worker failed.');
    return null;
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
