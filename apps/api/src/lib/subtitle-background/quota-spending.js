import {delay, isNil, partition, sumBy} from 'es-toolkit';
import {CredentialStatus} from '@repo/shared/constants/credential.js';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {
  hasListImprovementSwitch,
  isListImprovementOn,
} from '@repo/shared/lib/list-improvement-switch.js';
import {config} from '../../config/index.js';
import {createLogger} from '../logger.js';
import {userConfigCache} from '../user-config-cache.js';
import {
  hasFreeDownloadPath,
  hasVerifiedHashMatch,
} from '../subtitle-store/read-video-candidates.js';
import {
  downloadCandidate,
  isCandidateStored,
  isDownloadStored,
  limitPerLanguage,
  orderByNameScore,
} from './background-downloads.js';

const SHORT_BUDGET_WINDOW_MAX_MS = 10000;

const SHORT_WINDOW_ATTEMPT_MAX = 3;

const STOPPED_DOWNLOAD = Object.freeze({isStored: false, isStopped: true});

const OPENSUBTITLES_REFERENCE_SOURCES = [
  SubtitleSource.OPENSUBTITLES,
  SubtitleSource.OPENSUBTITLES_V3,
];

const logger = createLogger('subtitle-background');

export function isQuotaSpendAllowed({quotaChecks, quotaShare}) {
  const quotaAllowedCount = sumBy(
    quotaChecks,
    quotaCheck => quotaCheck.quotaAllowedCount,
  );
  const quotaSpentCount =
    quotaAllowedCount -
    sumBy(quotaChecks, quotaCheck => quotaCheck.quotaRemainingCount);
  return (
    quotaAllowedCount > 0 && quotaSpentCount / quotaAllowedCount < quotaShare
  );
}

export function createQuotaShareCheck({client, credentials, signal}) {
  return async () =>
    !signal?.aborted &&
    isQuotaSpendAllowed({
      quotaChecks: await readQuotaChecks(client, credentials),
      quotaShare: config.subtitleBackgroundQuotaShare,
    });
}

export function createListImprovementCheck({userConfigId, subtitleSource}) {
  return async () => {
    const currentUserConfig = await userConfigCache.get(userConfigId);
    return isListImprovementOn({
      listImprovementSwitchStates:
        currentUserConfig?.listImprovementSwitchStates,
      subtitleSource,
    });
  };
}

export function createBackgroundSpendCheck({
  client,
  cachedUserConfig,
  credentials,
  signal,
}) {
  const {subtitleSource} = client;
  const userCredentials = credentials.filter(Boolean);
  const spendChecks = [
    ...(hasListImprovementSwitch(subtitleSource)
      ? [
          createListImprovementCheck({
            userConfigId: cachedUserConfig.userConfigId,
            subtitleSource,
          }),
        ]
      : []),
    ...(client.readQuota &&
    client.canUseSharedCredential !== true &&
    userCredentials.length > 0
      ? [createQuotaShareCheck({client, credentials: userCredentials, signal})]
      : []),
  ];
  return spendChecks.length > 0 ? combineSpendChecks(spendChecks) : undefined;
}

export function combineSpendChecks(spendChecks) {
  return async () => {
    for (const spendCheck of spendChecks) {
      if (!(await spendCheck())) {
        return false;
      }
    }
    return true;
  };
}

export function listVideoReferences({candidates, videoContext}) {
  return candidates.filter(
    candidate =>
      candidate.archiveEntryPath === '' &&
      hasVerifiedHashMatch(candidate, videoContext),
  );
}

export async function spendOpensubtitlesQuota({
  candidates,
  videoContext,
  accounts,
  cachedUserConfig,
  subtitleSourceRegistry,
  signal,
}) {
  const client = subtitleSourceRegistry.getSubtitleSourceClient(
    SubtitleSource.OPENSUBTITLES,
  );
  const references = listVideoReferences({candidates, videoContext});
  if (!client?.readQuota || accounts.length === 0 || references.length === 0) {
    return [];
  }
  const downloadOptions = {
    videoContext,
    cachedUserConfig,
    subtitleSourceRegistry,
    signal,
    canSpendCredential: combineSpendChecks([
      createListImprovementCheck({
        userConfigId: cachedUserConfig.userConfigId,
        subtitleSource: SubtitleSource.OPENSUBTITLES,
      }),
      createQuotaShareCheck({client, credentials: accounts, signal}),
    ]),
  };
  const downloadedIds = [];
  if (!references.some(hasStoredFile)) {
    const [reference] = orderByNameScore({
      candidates: references.filter(({subtitleSource}) =>
        OPENSUBTITLES_REFERENCE_SOURCES.includes(subtitleSource),
      ),
      videoContext,
    });
    if (!reference) {
      return downloadedIds;
    }
    const {isStored} = await downloadWithinWindows({
      candidate: reference,
      ...downloadOptions,
    });
    if (!isStored) {
      return downloadedIds;
    }
    downloadedIds.push(reference.subtitleId);
  }
  const referenceIds = new Set(references.map(({subtitleId}) => subtitleId));
  const [storedCandidates, unstoredCandidates] = partition(
    candidates.filter(
      candidate =>
        candidate.subtitleSource === SubtitleSource.OPENSUBTITLES &&
        candidate.archiveEntryPath === '' &&
        !referenceIds.has(candidate.subtitleId),
    ),
    isCandidateStored,
  );
  const quotaCandidates = limitPerLanguage(
    orderByNameScore({candidates: unstoredCandidates, videoContext}),
    storedCandidates,
  ).filter(candidate => !hasFreeDownloadPath(candidate));
  for (const candidate of quotaCandidates) {
    const {isStored, isStopped} = await downloadWithinWindows({
      candidate,
      ...downloadOptions,
    });
    if (isStopped) {
      break;
    }
    if (isStored) {
      downloadedIds.push(candidate.subtitleId);
    }
  }
  return downloadedIds;
}

function hasStoredFile({fileFacts}) {
  return fileFacts?.isFileValid === true;
}

async function downloadWithinWindows({signal, ...downloadOptions}) {
  for (
    let attemptNumber = 1;
    attemptNumber <= SHORT_WINDOW_ATTEMPT_MAX;
    attemptNumber += 1
  ) {
    if (signal?.aborted) {
      return STOPPED_DOWNLOAD;
    }
    const subtitleDownload = await downloadCandidate(downloadOptions);
    if (!subtitleDownload.isBudgetRefused) {
      return {isStored: isDownloadStored(subtitleDownload), isStopped: false};
    }
    if (
      subtitleDownload.refusedWindowMs > SHORT_BUDGET_WINDOW_MAX_MS ||
      attemptNumber === SHORT_WINDOW_ATTEMPT_MAX
    ) {
      return STOPPED_DOWNLOAD;
    }
    try {
      await delay(Math.max(0, subtitleDownload.retryAtMs - Date.now()), {
        signal,
      });
    } catch {
      return STOPPED_DOWNLOAD;
    }
  }
  return STOPPED_DOWNLOAD;
}

async function readQuotaChecks(client, credentials) {
  const quotaChecks = await Promise.all(
    credentials.map(credential =>
      client.readQuota(credential).catch(error => {
        logger.warn(
          {subtitleSource: client.subtitleSource, errorName: error?.name},
          'Quota could not be read.',
        );
        return null;
      }),
    ),
  );
  return quotaChecks.filter(
    quotaCheck =>
      quotaCheck !== null &&
      quotaCheck.credentialStatus !== CredentialStatus.INVALID &&
      !isNil(quotaCheck.quotaRemainingCount) &&
      !isNil(quotaCheck.quotaAllowedCount),
  );
}
