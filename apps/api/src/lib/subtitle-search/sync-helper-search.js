import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {createLogger} from '../logger.js';
import {createBackgroundSpendCheck} from '../subtitle-background/quota-spending.js';
import {
  applyListImprovementSwitch,
  readSearchCredentials,
} from '../subtitle-source-credentials.js';
import {toServedSearchQuery} from '../subtitle-sources/subtitle-source-contract.js';
import {searchSubtitleSource} from './search-subtitle-source.js';

const logger = createLogger('subtitle-search');

export function toSyncHelperSearchQuery({
  cachedUserConfig,
  videoContext,
  searchQuery,
}) {
  return isSyncHelperSearchWanted(cachedUserConfig) &&
    Boolean(videoContext.videoHash || videoContext.streamNameKey)
    ? {
        ...searchQuery,
        languageCodes: [cachedUserConfig.subtitleSyncHelperLanguage],
      }
    : null;
}

export function canSearchSyncHelperLanguage({client, syncHelperSearchQuery}) {
  const {subtitleSource} = client;
  return (
    syncHelperSearchQuery !== null &&
    SubtitleSource.has(subtitleSource) &&
    SubtitleSource.item(subtitleSource).canSearchSyncHelperLanguage === true &&
    toServedSearchQuery(client, syncHelperSearchQuery) !== null
  );
}

export async function searchSyncHelperLanguage({
  client,
  cachedUserConfig,
  syncHelperSearchQuery,
  signal,
}) {
  const {credentials, hasConfiguredCredential} = readSearchCredentials({
    cachedUserConfig,
    client,
  });
  const switchedCredentials = applyListImprovementSwitch({
    cachedUserConfig,
    subtitleSource: client.subtitleSource,
    credentials,
  });
  if (hasConfiguredCredential && switchedCredentials.length === 0) {
    return;
  }
  const canSpendCredential = createBackgroundSpendCheck({
    client,
    cachedUserConfig,
    credentials: switchedCredentials,
    signal,
  });
  const isSpendRefused =
    canSpendCredential &&
    !(await canSpendCredential({
      callCount: client.countSearchCalls?.(syncHelperSearchQuery) ?? 1,
    }).catch(error => {
      logger.warn(
        {subtitleSource: client.subtitleSource, errorName: error?.name},
        'Sync helper search spend check failed.',
      );
      return false;
    }));
  if (isSpendRefused) {
    return;
  }
  await searchSubtitleSource({
    client,
    searchQuery: syncHelperSearchQuery,
    credentials: switchedCredentials,
    hasConfiguredCredential,
    signal,
  });
}

function isSyncHelperSearchWanted({
  isSubtitleSyncEnabled,
  subtitleSyncHelperLanguage,
  languageCodes,
}) {
  return (
    isSubtitleSyncEnabled &&
    Boolean(subtitleSyncHelperLanguage) &&
    !languageCodes.includes(subtitleSyncHelperLanguage)
  );
}
