import {isNil, orderBy} from 'es-toolkit';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {detectArchiveKind} from '@repo/subtitle-core/archive/detect-archive-kind.js';
import {
  ARCHIVE_ENTRY_COUNT_MAX,
  ARCHIVE_INFLATED_BYTES_MAX,
  extractSubtitleEntries,
} from '@repo/subtitle-core/archive/extract-subtitle-entries.js';
import {pickArchiveEntryForVideo} from '@repo/subtitle-core/archive/pick-archive-entry.js';
import {SubtitleAlias} from '../../db/models/subtitle-alias.js';
import {SubtitleFileOrigin} from '../../db/models/subtitle-file.js';
import {config} from '../../config/index.js';
import {Subtitle} from '../../db/models/subtitle.js';
import {createLogger} from '../logger.js';
import {recordSubtitleSourceFailure} from '../record-subtitle-source-failure.js';
import {SubtitleMessage} from '../stremio-row/stremio-row-enums.js';
import {
  pickCallBreaker,
  readSubtitleSourceBreakers,
} from '../subtitle-search/subtitle-source-breaker.js';
import {
  hasSubtitleSourceBudgetRoom,
  toBudgetRecoveryWindowMs,
  trySpendSubtitleSourceBudget,
  waitOutShortBudgetRefusals,
} from '../subtitle-search/subtitle-source-budget.js';
import {
  applyListImprovementSwitch,
  readDownloadCredentials,
} from '../subtitle-source-credentials.js';
import {SubtitleAliasSource} from '../subtitle-sources/subtitle-alias-source.js';
import {
  SourceCallRefusedError,
  SourceUnavailableError,
} from '../subtitle-sources/subtitle-source-errors.js';
import {isPrivateSubtitleSourceUrl} from '../subtitle-sources/subtitle-source-request.js';
import {
  bindPackEntry,
  canDownloadPackEntry,
  expandArchive,
  storeExtractedEntry,
} from './pack-binding.js';
import {parseStoredSubtitleFile} from './read-subtitle-file.js';
import {hasSiteParts, joinSitePartEntries} from './site-parts.js';
import {
  isErrorPageFile,
  isServableSubtitleFile,
  storeSubtitleFile,
} from './store-subtitle-file.js';
import {recordSubtitleFileUse} from './subtitle-file-use.js';

const DOWNLOAD_FAILED = Object.freeze({
  subtitleMessage: SubtitleMessage.SUBTITLE_DOWNLOAD_FAILED,
});

const USER_CONFIG_DELETED = Object.freeze({
  subtitleMessage: SubtitleMessage.USER_CONFIG_DELETED,
});

const PACK_STORED = Object.freeze({isPackStored: true});

const STOPPED_REFUSAL = Object.freeze({
  isBudgetRefused: true,
  refusedWindowMs: Infinity,
  retryAtMs: null,
});

const UNKNOWN_QUOTA_COUNT = -1;

const FILE_DOWNLOAD_DEADLINE_MARGIN = 10000;

export const FILE_DOWNLOAD_DEADLINE_MS =
  config.requestTimeout > FILE_DOWNLOAD_DEADLINE_MARGIN
    ? config.requestTimeout - FILE_DOWNLOAD_DEADLINE_MARGIN
    : null;

const logger = createLogger('subtitle-download');
const pendingDownloads = new Map();

export function createFileDownloadSignal() {
  return FILE_DOWNLOAD_DEADLINE_MS === null
    ? undefined
    : AbortSignal.timeout(FILE_DOWNLOAD_DEADLINE_MS);
}

export async function readStoredSubtitleFile({subtitle, videoContext}) {
  const storedSubtitle = subtitle.isSitePack
    ? await bindPackEntry({
        packSubtitle: subtitle,
        videoId: videoContext.videoId,
        catalogSeason: videoContext.catalogSeason,
        catalogEpisode: videoContext.catalogEpisode,
        kitsuEpisode: videoContext.kitsuEpisode,
      })
    : subtitle;
  const subtitleFile = storedSubtitle?.subtitleFile;
  if (!subtitleFile) {
    return null;
  }
  if (!isServableSubtitleFile(subtitleFile)) {
    return DOWNLOAD_FAILED;
  }
  void recordSubtitleFileUse([storedSubtitle.id]);
  return {
    fileSubtitleId: storedSubtitle.id,
    parsedSubtitle: parseStoredSubtitleFile({
      subtitleFile,
      siteFps: storedSubtitle.siteFps,
    }),
  };
}

export async function downloadSubtitleFile(downloadOptions) {
  const {urlCode} = downloadOptions.subtitle;
  for (;;) {
    const pendingDownload = pendingDownloads.get(urlCode);
    if (!pendingDownload) {
      return finishDownload(
        downloadOptions,
        await leadDownload(downloadOptions),
      );
    }
    const joinedFile = await joinDownload(
      downloadOptions,
      await pendingDownload,
    );
    if (joinedFile) {
      return joinedFile;
    }
  }
}

function leadDownload(downloadOptions) {
  const {urlCode} = downloadOptions.subtitle;
  const pendingDownload = fetchSubtitleFile(downloadOptions).finally(() => {
    pendingDownloads.delete(urlCode);
  });
  pendingDownloads.set(urlCode, pendingDownload);
  return pendingDownload;
}

async function finishDownload(downloadOptions, fetchedFile) {
  if (
    !downloadOptions.subtitle.isSitePack ||
    fetchedFile.subtitleMessage ||
    fetchedFile.isBudgetRefused
  ) {
    return fetchedFile;
  }
  return (await readStoredSubtitleFile(downloadOptions)) ?? DOWNLOAD_FAILED;
}

async function joinDownload(downloadOptions, leaderFile) {
  if (leaderFile.subtitleMessage || leaderFile.isBudgetRefused) {
    return null;
  }
  return downloadOptions.subtitle.isSitePack
    ? readStoredSubtitleFile(downloadOptions)
    : leaderFile;
}

async function fetchSubtitleFile(downloadOptions) {
  const {subtitle, videoContext} = downloadOptions;
  try {
    const storedFile = await readStoredSubtitleFile({
      subtitle: subtitle.isSitePack
        ? subtitle
        : await Subtitle.withScope('withStoredFile').findByPk(subtitle.id),
      videoContext,
    });
    if (storedFile) {
      return storedFile.subtitleMessage || !subtitle.isSitePack
        ? storedFile
        : PACK_STORED;
    }
    if (subtitle.isSitePack && !(await canDownloadPack(downloadOptions))) {
      return DOWNLOAD_FAILED;
    }
    const fileDownload = await downloadFromSources(downloadOptions);
    if (fileDownload.isBudgetRefused) {
      return downloadOptions.isBackground ? fileDownload : DOWNLOAD_FAILED;
    }
    if (fileDownload.subtitleMessage) {
      return fileDownload;
    }
    return await storeDownload({...downloadOptions, ...fileDownload});
  } catch (error) {
    logDownloadFailure(subtitle.subtitleSource, error);
    return DOWNLOAD_FAILED;
  }
}

async function canDownloadPack({subtitle, videoContext}) {
  return !isNil(videoContext.catalogEpisode) && canDownloadPackEntry(subtitle);
}

async function downloadFromSources({
  subtitle,
  videoContext,
  cachedUserConfig,
  isBackground,
  subtitleSourceRegistry,
  canSpendCredential,
  signal,
}) {
  const {subtitleSource} = subtitle;
  const client = subtitleSourceRegistry.getSubtitleSourceClient(subtitleSource);
  if (!client || !(await client.isAvailable())) {
    return DOWNLOAD_FAILED;
  }
  if (
    subtitleSource === SubtitleSource.OPENSUBTITLES &&
    !hasSiteParts(subtitle)
  ) {
    const aliasDownload = await downloadThroughV3({
      subtitle,
      videoContext,
      cachedUserConfig,
      isBackground,
      subtitleSourceRegistry,
    });
    if (aliasDownload?.isBudgetRefused) {
      if (isBackground) {
        return aliasDownload;
      }
    } else if (aliasDownload) {
      return {
        ...aliasDownload,
        fileOrigin: SubtitleFileOrigin.OPENSUBTITLES_V3,
      };
    }
  }
  const subtitleRef = toSubtitleRef(subtitle, videoContext);
  if (!subtitleRef) {
    return DOWNLOAD_FAILED;
  }
  const sourceCredentials = await readDownloadCredentials({
    client,
    cachedUserConfig,
    isBackground,
  });
  const candidateCredentials = isBackground
    ? applyListImprovementSwitch({
        cachedUserConfig,
        subtitleSource,
        credentials: sourceCredentials,
      })
    : sourceCredentials;
  if (candidateCredentials.length === 0) {
    return cachedUserConfig ? DOWNLOAD_FAILED : USER_CONFIG_DELETED;
  }
  if ((await readDownloadBreakers(client)).keyedCall.isOpen) {
    return STOPPED_REFUSAL;
  }
  const credentialDownload = {
    client,
    subtitleRef,
    candidateCredentials: await orderByQuota(client, candidateCredentials),
    isBackground,
    canSpendCredential,
    signal,
  };
  const sourceDownload = hasSiteParts(subtitle)
    ? await downloadSiteParts({
        ...credentialDownload,
        sitePartFileIds: subtitle.sitePartFileIds,
      })
    : await downloadWithCredentials(credentialDownload);
  return sourceDownload ?? DOWNLOAD_FAILED;
}

async function downloadSiteParts({
  sitePartFileIds,
  subtitleRef,
  ...credentialDownload
}) {
  if (
    !(await canSpendSiteParts({
      ...credentialDownload,
      callCount: sitePartFileIds.length,
    }))
  ) {
    return STOPPED_REFUSAL;
  }
  const partDownloads = [];
  for (const sitePartFileId of sitePartFileIds) {
    const partDownload = await waitOutShortBudgetRefusals(
      () =>
        downloadWithCredentials({
          ...credentialDownload,
          subtitleRef: {...subtitleRef, siteFileId: sitePartFileId},
        }),
      {signal: credentialDownload.signal},
    );
    if (!partDownload?.sourceDownload) {
      return partDownload;
    }
    partDownloads.push(partDownload);
  }
  return {
    sourceDownloads: partDownloads.map(({sourceDownload}) => sourceDownload),
    fileOrigin: partDownloads.some(
      ({fileOrigin}) => fileOrigin === SubtitleFileOrigin.USER_CREDENTIAL,
    )
      ? SubtitleFileOrigin.USER_CREDENTIAL
      : partDownloads[0].fileOrigin,
  };
}

async function canSpendSiteParts({
  client,
  candidateCredentials,
  isBackground,
  canSpendCredential,
  callCount,
}) {
  if (canSpendCredential && !(await canSpendCredential({callCount}))) {
    return false;
  }
  const budgetRooms = await Promise.all(
    candidateCredentials.map(
      credential =>
        (credential === null &&
          client.canDownloadWithSharedCredential === true) ||
        hasSubtitleSourceBudgetRoom({
          client,
          credentialId: credential?.credentialId ?? null,
          isBackground,
          callCount,
        }),
    ),
  );
  return budgetRooms.some(Boolean);
}

async function downloadThroughV3({
  subtitle,
  videoContext,
  cachedUserConfig,
  isBackground,
  subtitleSourceRegistry,
}) {
  const client = subtitleSourceRegistry.getSubtitleSourceClient(
    SubtitleSource.OPENSUBTITLES_V3,
  );
  const aliasSubtitle = client && (await findV3Subtitle(subtitle.id));
  const subtitleRef =
    aliasSubtitle && toSubtitleRef(aliasSubtitle, videoContext);
  if (!subtitleRef) {
    return null;
  }
  return downloadWithCredentials({
    client,
    subtitleRef,
    candidateCredentials: await readDownloadCredentials({
      client,
      cachedUserConfig,
      isBackground,
    }),
    isBackground,
  });
}

async function findV3Subtitle(subtitleId) {
  const subtitleAlias = await SubtitleAlias.findOne({
    attributes: ['aliasSiteFileId'],
    where: {subtitleId, aliasSource: SubtitleAliasSource.OPENSUBTITLES_V3},
  });
  if (!subtitleAlias) {
    return null;
  }
  return Subtitle.findOne({
    attributes: Subtitle.downloadAttributes,
    where: {
      subtitleSource: SubtitleSource.OPENSUBTITLES_V3,
      siteFileId: subtitleAlias.aliasSiteFileId,
      archiveEntryPath: '',
    },
  });
}

function readDownloadBreakers(client, nowMs = Date.now()) {
  return readSubtitleSourceBreakers(
    client,
    nowMs,
    toBudgetRecoveryWindowMs(client.downloadBudgets),
  );
}

async function orderByQuota(client, candidateCredentials) {
  if (!client.readQuota || candidateCredentials.length < 2) {
    return candidateCredentials;
  }
  const quotaCounts = await Promise.all(
    candidateCredentials.map(credential => readQuotaCount(client, credential)),
  );
  return orderBy(
    candidateCredentials
      .map((credential, credentialIndex) => ({
        credential,
        quotaCount: quotaCounts[credentialIndex],
      }))
      .filter(({quotaCount}) => quotaCount !== null),
    ['quotaCount'],
    ['desc'],
  ).map(({credential}) => credential);
}

async function readQuotaCount(client, credential) {
  if (!credential) {
    return UNKNOWN_QUOTA_COUNT;
  }
  try {
    const {quotaRemainingCount} = await client.readQuota(credential);
    return quotaRemainingCount ?? UNKNOWN_QUOTA_COUNT;
  } catch (error) {
    logDownloadFailure(client.subtitleSource, error);
    const isCredentialRejected = await recordSubtitleSourceFailure({
      client,
      error,
      nowMs: Date.now(),
    });
    return isCredentialRejected ? null : UNKNOWN_QUOTA_COUNT;
  }
}

async function downloadWithCredentials({
  client,
  subtitleRef,
  candidateCredentials,
  isBackground,
  canSpendCredential,
  signal,
}) {
  let budgetRefusal = null;
  let hasSiteCall = false;
  const toRefusal = refusal => (hasSiteCall ? null : refusal);
  for (const credential of candidateCredentials) {
    if (signal?.aborted) {
      break;
    }
    const nowMs = Date.now();
    const isServerPathCall =
      credential === null && client.canDownloadWithSharedCredential === true;
    const callBreaker = pickCallBreaker(
      await readDownloadBreakers(client, nowMs),
      {isKeylessCall: credential === null && !isServerPathCall},
    );
    if (callBreaker.isOpen) {
      return toRefusal(STOPPED_REFUSAL);
    }
    if (canSpendCredential && !(await canSpendCredential())) {
      return toRefusal(STOPPED_REFUSAL);
    }
    const serverPath = isServerPathCall
      ? createServerPathReserver({client, isBackground})
      : null;
    if (!serverPath) {
      const spendAnswer = await trySpendSubtitleSourceBudget({
        client,
        credentialId: credential?.credentialId ?? null,
        isBackground,
        nowMs,
      });
      if (!spendAnswer.isSpent) {
        budgetRefusal = toWiderRefusal(
          budgetRefusal,
          toBudgetRefusal(spendAnswer),
        );
        continue;
      }
      hasSiteCall = true;
    }
    try {
      return {
        sourceDownload: await client.downloadSubtitle(subtitleRef, credential, {
          signal,
          ...(serverPath ? {reserveCall: serverPath.reserveCall} : {}),
        }),
        fileOrigin: credential
          ? SubtitleFileOrigin.USER_CREDENTIAL
          : SubtitleFileOrigin.DIRECT,
      };
    } catch (error) {
      hasSiteCall ||= serverPath?.hasGrantedCall === true;
      if (error instanceof SourceCallRefusedError) {
        budgetRefusal = toWiderRefusal(
          budgetRefusal,
          serverPath?.keylessRefusal ?? STOPPED_REFUSAL,
        );
        continue;
      }
      logDownloadFailure(client.subtitleSource, error);
      await recordSubtitleSourceFailure({client, error, nowMs: Date.now()});
    }
  }
  return toRefusal(budgetRefusal);
}

function createServerPathReserver({client, isBackground}) {
  const serverPath = {
    hasGrantedCall: false,
    keylessRefusal: null,
    async reserveCall({budgetCredentialId}) {
      const nowMs = Date.now();
      const isKeylessCall = budgetCredentialId === null;
      if (
        isKeylessCall &&
        (await readDownloadBreakers(client, nowMs)).keylessCall.isOpen
      ) {
        serverPath.keylessRefusal = STOPPED_REFUSAL;
        return false;
      }
      const spendAnswer = await trySpendSubtitleSourceBudget({
        client,
        credentialId: budgetCredentialId,
        isBackground,
        nowMs,
      });
      if (!spendAnswer.isSpent) {
        if (isKeylessCall) {
          serverPath.keylessRefusal = toBudgetRefusal(spendAnswer);
        }
        return false;
      }
      serverPath.hasGrantedCall = true;
      return true;
    },
  };
  return serverPath;
}

function toBudgetRefusal({refusedWindowMs, refusedRequestMax, retryAtMs}) {
  return refusedRequestMax === 0
    ? STOPPED_REFUSAL
    : {isBudgetRefused: true, refusedWindowMs, retryAtMs};
}

function toWiderRefusal(currentRefusal, nextRefusal) {
  return currentRefusal &&
    currentRefusal.refusedWindowMs >= nextRefusal.refusedWindowMs
    ? currentRefusal
    : nextRefusal;
}

function toSubtitleRef(
  subtitle,
  {catalogSeason, catalogEpisode, kitsuEpisode = null},
) {
  if (subtitle.siteFileUrl && isUnsafeSiteFileUrl(subtitle.siteFileUrl)) {
    return null;
  }
  return {
    subtitleSource: subtitle.subtitleSource,
    siteFileId: subtitle.siteFileId,
    siteFileUrl: subtitle.siteFileUrl,
    catalogSeason,
    catalogEpisode,
    kitsuEpisode,
    isSitePack: subtitle.isSitePack,
  };
}

function isUnsafeSiteFileUrl(siteFileUrl) {
  try {
    return isPrivateSubtitleSourceUrl(siteFileUrl);
  } catch {
    return true;
  }
}

async function storeDownload({
  subtitle,
  videoContext,
  sourceDownload,
  sourceDownloads,
  fileOrigin,
}) {
  if (subtitle.isSitePack) {
    return storePackDownload({
      subtitle,
      videoContext,
      sourceDownload,
      fileOrigin,
    });
  }
  const subtitleEntry = sourceDownloads
    ? await readJoinedEntry({subtitle, sourceDownloads, videoContext})
    : await readDownloadEntry(sourceDownload, videoContext);
  if (!subtitleEntry) {
    return DOWNLOAD_FAILED;
  }
  const storedFile = await storeSubtitleFile({
    subtitleId: subtitle.id,
    fileBytes: subtitleEntry.fileBytes,
    fileNameHint: subtitleEntry.fileNameHint,
    fileOrigin,
    expectedLanguageCode: subtitle.siteLanguageCode,
    fallbackFrameRate: subtitle.siteFps,
  });
  if (isErrorPageFile(storedFile.fileFacts)) {
    throw new SourceUnavailableError({
      subtitleSource: subtitle.subtitleSource,
      cause: new Error('Error page in place of the file.'),
    });
  }
  return isServableSubtitleFile(storedFile.fileFacts)
    ? storedFile
    : DOWNLOAD_FAILED;
}

async function storePackDownload({
  subtitle,
  videoContext,
  sourceDownload,
  fileOrigin,
}) {
  const {fileBytes, fileNameHint, extractedEntryPath} = sourceDownload;
  if (extractedEntryPath) {
    await storeExtractedEntry({
      packSubtitle: subtitle,
      videoId: videoContext.videoId,
      archiveEntryPath: extractedEntryPath,
      fileBytes,
      fileNameHint,
      fileOrigin,
    });
    return PACK_STORED;
  }
  if (detectArchiveKind(fileBytes) === null) {
    return DOWNLOAD_FAILED;
  }
  const innerSubtitles = await expandArchive({
    packSubtitle: subtitle,
    fileBytes,
    fileOrigin,
  });
  return innerSubtitles.length > 0 ? PACK_STORED : DOWNLOAD_FAILED;
}

function readDownloadEntry(
  {fileBytes, fileNameHint, extractedEntryPath},
  videoContext,
) {
  return readSubtitleEntry({
    fileBytes,
    fileNameHint: fileNameHint ?? extractedEntryPath,
    videoContext,
  });
}

async function readJoinedEntry({subtitle, sourceDownloads, videoContext}) {
  const partEntries = await Promise.all(
    sourceDownloads.map(partDownload =>
      readDownloadEntry(partDownload, videoContext),
    ),
  );
  return partEntries.every(Boolean)
    ? joinSitePartEntries({
        partEntries,
        expectedLanguageCode: subtitle.siteLanguageCode,
        fallbackFrameRate: subtitle.siteFps,
      })
    : null;
}

async function readSubtitleEntry({fileBytes, fileNameHint, videoContext}) {
  if (detectArchiveKind(fileBytes) === null) {
    return {fileBytes, fileNameHint};
  }
  const archiveEntries = await extractSubtitleEntries(fileBytes, {
    inflatedBytesMax: ARCHIVE_INFLATED_BYTES_MAX,
    entryCountMax: ARCHIVE_ENTRY_COUNT_MAX,
  });
  if (videoContext.isEpisodeResolved === false && archiveEntries.length > 1) {
    return null;
  }
  const entryPath = pickArchiveEntryForVideo({
    entryPaths: archiveEntries.map(({entryPath}) => entryPath),
    seasonNumber: videoContext.catalogSeason,
    episodeNumber: videoContext.catalogEpisode,
    alternateEpisodeNumber: videoContext.kitsuEpisode ?? null,
  });
  const archiveEntry = archiveEntries.find(
    entry => entry.entryPath === entryPath,
  );
  return archiveEntry
    ? {fileBytes: archiveEntry.entryBytes, fileNameHint: archiveEntry.entryPath}
    : null;
}

function logDownloadFailure(subtitleSource, error) {
  logger.warn(
    {subtitleSource, errorName: error?.name},
    'Subtitle download failed.',
  );
}
