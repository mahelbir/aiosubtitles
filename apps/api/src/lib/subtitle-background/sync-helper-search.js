import {groupBy, uniq} from 'es-toolkit';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {createLogger} from '../logger.js';
import {searchSubtitleSource} from '../subtitle-search/search-subtitle-source.js';
import {
  applyListImprovementSwitch,
  readDownloadCredentials,
  readSearchCredentials,
} from '../subtitle-source-credentials.js';
import {
  hasExactNameMatch,
  readVideoCandidates,
} from '../subtitle-store/read-video-candidates.js';
import {hasSiteParts} from '../subtitle-store/site-parts.js';
import {
  isBackgroundDownloadAllowed,
  isCandidateStored,
  orderByNameScore,
} from './background-downloads.js';
import {
  compareWithReferences,
  downloadFreeCandidates,
  readAvailableJobUserConfig,
  toPlayKey,
} from './background-jobs.js';
import {runBackgroundJob, trackBackgroundJob} from './background-queues.js';
import {createBackgroundSpendCheck} from './quota-spending.js';

export const SUBTITLE_SYNC_HELPER_DOWNLOAD_MAX = 10;

const logger = createLogger('subtitle-background');
const runningPlayKeys = new Set();

export function scheduleSyncHelperSearch({
  cachedUserConfig,
  videoContext,
  searchQuery,
  syncReference,
  subtitleSourceRegistry,
}) {
  const {
    isSubtitleSyncEnabled,
    subtitleSyncHelperLanguage,
    languageCodes,
    subtitleSourceSwitchStates,
  } = cachedUserConfig;
  if (
    !isSubtitleSyncEnabled ||
    syncReference !== null ||
    !subtitleSyncHelperLanguage ||
    languageCodes.includes(subtitleSyncHelperLanguage) ||
    (!videoContext.videoHash && !videoContext.streamNameKey)
  ) {
    return;
  }
  const searchClients = subtitleSourceRegistry
    .listSubtitleSourceClients()
    .filter(
      client =>
        subtitleSourceSwitchStates[client.subtitleSource] !== false &&
        canSearchSyncHelperLanguage(client),
    );
  const playKey = toPlayKey({cachedUserConfig, videoContext});
  if (searchClients.length === 0 || runningPlayKeys.has(playKey)) {
    return;
  }
  runningPlayKeys.add(playKey);
  void trackBackgroundJob(({signal}) =>
    runSyncHelperSearch({
      cachedUserConfig,
      videoContext,
      searchQuery: {
        ...searchQuery,
        languageCodes: [subtitleSyncHelperLanguage],
      },
      searchClients,
      subtitleSourceRegistry,
      signal,
    }),
  )
    .catch(error => {
      logger.warn({errorName: error?.name}, 'Sync helper search failed.');
    })
    .finally(() => {
      runningPlayKeys.delete(playKey);
    });
}

export async function downloadExactNameCandidates({
  candidates,
  videoContext,
  cachedUserConfig,
  subtitleSourceRegistry,
}) {
  const sourceCandidates = candidates.filter(
    candidate =>
      candidate.subtitleSource !== SubtitleSource.OPENSUBTITLES &&
      cachedUserConfig.subtitleSourceSwitchStates[candidate.subtitleSource] !==
        false &&
      !hasSiteParts(candidate),
  );
  const downloadTargets = orderByNameScore({
    candidates: sourceCandidates.filter(candidate =>
      isExactNameDownloadTarget({
        candidate,
        videoContext,
        cachedUserConfig,
        subtitleSourceRegistry,
      }),
    ),
    videoContext,
  }).slice(0, SUBTITLE_SYNC_HELPER_DOWNLOAD_MAX);
  const downloadedIdLists = await Promise.all(
    Object.entries(groupBy(downloadTargets, readSubtitleSource)).map(
      ([subtitleSource, sourceTargets]) =>
        runBackgroundJob({
          subtitleSource,
          runJob: ({signal}) =>
            downloadSourceTargets({
              client:
                subtitleSourceRegistry.getSubtitleSourceClient(subtitleSource),
              candidates: [
                ...sourceTargets,
                ...sourceCandidates.filter(
                  candidate =>
                    candidate.subtitleSource === subtitleSource &&
                    isCandidateStored(candidate),
                ),
              ],
              videoContext,
              cachedUserConfig,
              subtitleSourceRegistry,
              signal,
            }),
        }),
    ),
  );
  return downloadedIdLists.flatMap(downloadedIds => downloadedIds ?? []);
}

async function runSyncHelperSearch({
  cachedUserConfig,
  videoContext,
  searchQuery,
  searchClients,
  subtitleSourceRegistry,
  signal,
}) {
  await Promise.all(
    searchClients.map(client =>
      runBackgroundJob({
        subtitleSource: client.subtitleSource,
        runJob: ({signal: jobSignal}) =>
          searchHelperLanguage({
            client,
            cachedUserConfig,
            searchQuery,
            signal: jobSignal,
          }),
      }),
    ),
  );
  if (signal.aborted) {
    return;
  }
  const candidates = await readVideoCandidates({
    videoId: videoContext.videoId,
    videoContext,
  });
  await downloadExactNameCandidates({
    candidates,
    videoContext,
    cachedUserConfig,
    subtitleSourceRegistry,
  });
  if (signal.aborted) {
    return;
  }
  const storedCandidates = await readVideoCandidates({
    videoId: videoContext.videoId,
    videoContext,
  });
  await compareWithReferences({
    videoContext,
    candidateSubtitleIds: uniq(
      storedCandidates
        .map(({fileSubtitleId}) => fileSubtitleId)
        .filter(Boolean),
    ),
  });
}

async function searchHelperLanguage({
  client,
  cachedUserConfig,
  searchQuery,
  signal,
}) {
  const jobUserConfig = await readAvailableJobUserConfig({
    cachedUserConfig,
    client,
  });
  if (!jobUserConfig || signal.aborted) {
    return;
  }
  const {credentials, hasConfiguredCredential} = readSearchCredentials({
    cachedUserConfig: jobUserConfig,
    client,
  });
  const switchedCredentials = applyListImprovementSwitch({
    cachedUserConfig: jobUserConfig,
    subtitleSource: client.subtitleSource,
    credentials,
  });
  if (hasConfiguredCredential && switchedCredentials.length === 0) {
    return;
  }
  const canSpendCredential = createBackgroundSpendCheck({
    client,
    cachedUserConfig: jobUserConfig,
    credentials: switchedCredentials,
    signal,
  });
  if (canSpendCredential && !(await canSpendCredential())) {
    return;
  }
  await searchSubtitleSource({
    client,
    searchQuery,
    credentials: switchedCredentials,
    hasConfiguredCredential,
    signal,
  });
}

async function downloadSourceTargets({
  client,
  candidates,
  videoContext,
  cachedUserConfig,
  subtitleSourceRegistry,
  signal,
}) {
  const jobUserConfig = await readAvailableJobUserConfig({
    cachedUserConfig,
    client,
  });
  if (!jobUserConfig || signal.aborted) {
    return [];
  }
  return downloadFreeCandidates({
    client,
    candidates,
    videoContext,
    credentials: await readDownloadCredentials({
      cachedUserConfig: jobUserConfig,
      client,
      isBackground: true,
    }),
    cachedUserConfig: jobUserConfig,
    subtitleSourceRegistry,
    signal,
  });
}

function isExactNameDownloadTarget({
  candidate,
  videoContext,
  cachedUserConfig,
  subtitleSourceRegistry,
}) {
  const client = subtitleSourceRegistry.getSubtitleSourceClient(
    candidate.subtitleSource,
  );
  return (
    Boolean(client) &&
    candidate.isCandidateLinked &&
    !candidate.isSitePack &&
    candidate.archiveEntryPath === '' &&
    !isCandidateStored(candidate) &&
    hasExactNameMatch(candidate, videoContext) &&
    isBackgroundDownloadAllowed({client, cachedUserConfig, candidate})
  );
}

function canSearchSyncHelperLanguage({subtitleSource}) {
  return (
    SubtitleSource.has(subtitleSource) &&
    SubtitleSource.item(subtitleSource).canSearchSyncHelperLanguage === true
  );
}

function readSubtitleSource({subtitleSource}) {
  return subtitleSource;
}
