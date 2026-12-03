import {compact, noop, uniq} from 'es-toolkit';
import {z} from 'zod';
import {StatusCodes} from 'http-status-codes';
import {config} from '../../config/index.js';
import {ADDON_INSTALL_ROUTE_PREFIX} from '../../lib/addon-url.js';
import {RateLimitKey} from '../../lib/rate-limit.js';
import {buildNoticeRow} from '../../lib/stremio-row/build-notice-row.js';
import {buildStremioSubtitles} from '../../lib/stremio-row/build-stremio-subtitles.js';
import {
  drainPendingSearches,
  searchSubtitleSource,
} from '../../lib/subtitle-search/search-subtitle-source.js';
import {startShutdownDeadline} from '../../lib/shutdown-deadline.js';
import {
  canClientDownloadInBackground,
  isBackgroundSyncDownloadAllowed,
} from '../../lib/subtitle-background/background-downloads.js';
import {
  scheduleListBackgroundWork,
  scheduleReferenceComparison,
} from '../../lib/subtitle-background/background-jobs.js';
import {
  canSearchSyncHelperLanguage,
  searchSyncHelperLanguage,
  toSyncHelperSearchQuery,
} from '../../lib/subtitle-background/sync-helper-search.js';
import {
  readDownloadCredentials,
  readSearchCredentials,
} from '../../lib/subtitle-source-credentials.js';
import {toSubtitleRowValues} from '../../lib/subtitle-sources/subtitle-source-contract.js';
import {
  isSingleSubtitleFile,
  readCandidateCues,
  readVideoCandidates,
} from '../../lib/subtitle-store/read-video-candidates.js';
import {recordSubtitleFileUse} from '../../lib/subtitle-store/subtitle-file-use.js';
import {resolveSyncReference} from '../../lib/subtitle-sync/choose-sync-reference.js';
import {
  readSubtitleSyncMaps,
  toSubtitleSyncPairKey,
} from '../../lib/subtitle-sync/read-subtitle-sync-maps.js';
import {readSubtitleSyncPairs} from '../../lib/subtitle-sync/read-subtitle-sync-pairs.js';
import {scheduleSubtitleSync} from '../../lib/subtitle-sync/run-subtitle-sync.js';
import {
  SubtitleSyncState,
  SubtitleSyncVerdict,
} from '../../lib/subtitle-sync/subtitle-sync-enums.js';
import {getRequestBaseUrl} from '../_request-base-url.js';
import {getSubtitleSourceRegistry} from '../_subtitle-source-registry.js';
import {getVideoCatalog} from '../_video-catalog.js';
import {AddonVideoType} from './_addon-video-type.js';
import {
  identifyInstalledUserConfig,
  readInstalledUserConfig,
} from './_cached-user-config.js';
import {stremioVideoIdField} from './_stremio-video-id.js';
import {
  collectVideoCandidates,
  readOpensubtitlesNotice,
} from './_subtitle-list/collect-candidates.js';
import {
  listNearDuplicateCandidates,
  rankVideoCandidates,
} from './_subtitle-list/rank-candidates.js';
import {
  parseSubtitleListExtras,
  readRawExtraSegment,
} from './_subtitle-list/read-list-request.js';
import {createRequestDeadline} from './_subtitle-list/request-deadline.js';
import {resolveListVideo} from './_subtitle-list/resolve-list-video.js';

const LIST_CACHE_CONTROL = 'no-store';

const SYNC_STATE_READ_RESERVE_MS = 250;

const EMPTY_SUBTITLE_LIST = Object.freeze({subtitles: []});

const listParamsSchema = z.object({
  userConfigId: z.string(),
  installCode: z.string(),
  type: z.enum(AddonVideoType.values),
  videoId: stremioVideoIdField,
});

const SUBTITLE_LIST_ROUTES = [
  {
    listUrl: `${ADDON_INSTALL_ROUTE_PREFIX}/subtitles/:type/:videoId.json`,
    listParamsSchema,
  },
  {
    listUrl: `${ADDON_INSTALL_ROUTE_PREFIX}/subtitles/:type/:videoId/:extra.json`,
    listParamsSchema: listParamsSchema.extend({extra: z.string()}),
  },
];

const SUBTITLE_LIST_RESPONSE_SCHEMA = {
  [StatusCodes.OK]: z
    .object({
      subtitles: z.array(
        z.object({
          id: z.string(),
          url: z.string(),
          lang: z.string(),
          label: z.string(),
          subtitleFileName: z.string().optional(),
        }),
      ),
    })
    .describe('The Stremio subtitle list'),
};

const SUBTITLE_LIST_ROUTE_CONFIG = {
  isAddonRoute: true,
  rateLimitGroup: 'subtitle-list',
  rateLimits: [
    {
      max: config.rateLimitSubtitleListIpMax,
      timeWindow: config.rateLimitWindow,
    },
    {
      key: RateLimitKey.USER_CONFIG,
      max: config.rateLimitSubtitleListUserConfigMax,
      timeWindow: config.rateLimitWindow,
      identify: identifyInstalledUserConfig,
    },
  ],
  replyAddonFallback: (request, reply) => sendEmptySubtitleList(reply),
  onRateLimited: (request, result, reply) => sendEmptySubtitleList(reply),
};

export default async function (fastify, opts) {
  const subtitleSourceRegistry = getSubtitleSourceRegistry(opts);
  const videoCatalog = getVideoCatalog(opts);

  fastify.addHook('preClose', () =>
    drainPendingSearches({signal: startShutdownDeadline()}),
  );

  for (const {listUrl, listParamsSchema: params} of SUBTITLE_LIST_ROUTES) {
    fastify.get(
      listUrl,
      {
        schema: {params, response: SUBTITLE_LIST_RESPONSE_SCHEMA},
        config: SUBTITLE_LIST_ROUTE_CONFIG,
      },
      async (request, reply) => {
        const requestStartedAt = Date.now() - reply.elapsedTime;
        const requestDeadline = createRequestDeadline(
          requestStartedAt + config.subtitleSearchDeadline,
        );
        const listDeadline = createRequestDeadline(
          requestStartedAt + config.subtitleListDeadline,
        );
        const syncJobDeadline = createRequestDeadline(
          requestStartedAt +
            config.subtitleListDeadline -
            SYNC_STATE_READ_RESERVE_MS,
        );
        reply.header('cache-control', LIST_CACHE_CONTROL);
        const {
          userConfigId,
          installCode,
          type: videoType,
          videoId,
          extra,
        } = request.params;
        const cachedUserConfig = await readInstalledUserConfig({
          userConfigId,
          installCode,
        });
        if (!cachedUserConfig) {
          return EMPTY_SUBTITLE_LIST;
        }
        const {
          languageCodes,
          subtitleLanguageLimit,
          subtitleNotePlacements,
          shouldKeepAssStyling,
        } = cachedUserConfig;
        const {videoContext, searchQuery} = await resolveListVideo({
          videoId,
          videoType,
          extras: parseSubtitleListExtras(
            extra === undefined ? undefined : readRawExtraSegment(request.url),
          ),
          videoCatalog,
          raceDeadline: requestDeadline.raceDeadline,
        });
        const searchSignal = requestDeadline.toSignal();
        const scopedUrlCodes = [];
        const availableClients =
          await subtitleSourceRegistry.listAvailableSubtitleSourceClients();
        const searchClients = availableClients.filter(
          ({subtitleSource}) =>
            cachedUserConfig.subtitleSourceSwitchStates[subtitleSource] !==
            false,
        );
        const syncHelperSearchQuery = toSyncHelperSearchQuery({
          cachedUserConfig,
          videoContext,
          searchQuery,
        });
        await requestDeadline.raceDeadline(
          Promise.all([
            ...searchClients.map(async client => {
              const searchHits = await searchSubtitleSource({
                client,
                searchQuery: {...searchQuery, languageCodes},
                ...readSearchCredentials({cachedUserConfig, client}),
                signal: searchSignal,
              });
              if (client.isSearchCredentialScoped) {
                scopedUrlCodes.push(
                  ...searchHits.map(
                    searchHit => toSubtitleRowValues(searchHit).urlCode,
                  ),
                );
              }
            }),
            ...searchClients
              .filter(client =>
                canSearchSyncHelperLanguage({client, syncHelperSearchQuery}),
              )
              .map(client =>
                searchSyncHelperLanguage({
                  client,
                  cachedUserConfig,
                  syncHelperSearchQuery,
                  signal: searchSignal,
                }),
              ),
          ]),
          null,
        );
        const videoCandidates = await readVideoCandidates({
          videoId,
          videoContext,
          scopedUrlCodes,
        });
        void recordSubtitleFileUse(
          compact(videoCandidates.map(({fileSubtitleId}) => fileSubtitleId)),
        );
        const {
          syncReference,
          candidates: referenceCandidates,
          isHashReference,
        } = cachedUserConfig.isSubtitleSyncEnabled
          ? resolveSyncReference({
              candidates: videoCandidates,
              videoContext,
              isReferenceDownloadAllowed: candidate =>
                isBackgroundSyncDownloadAllowed({
                  client: searchClients.find(
                    ({subtitleSource}) =>
                      subtitleSource === candidate.subtitleSource,
                  ),
                  cachedUserConfig,
                  candidate,
                }),
            })
          : {
              syncReference: null,
              candidates: videoCandidates,
              isHashReference: false,
            };
        const candidates = await collectVideoCandidates({
          cachedUserConfig,
          videoContext,
          candidates: referenceCandidates,
          subtitleSourceRegistry,
        });
        const {rankedRows, hiddenSubtitleCount} = rankVideoCandidates({
          candidates,
          videoContext,
          languageCodes,
          subtitleLanguageLimit,
          subtitleNotePlacements,
          cuesByFileSubtitleId: await requestDeadline.raceDeadline(
            readCandidateCues(listNearDuplicateCandidates(candidates), {
              signal: requestDeadline.toSignal(),
            }),
            new Map(),
          ),
          syncReference,
          subtitleSyncLanguageLimit: cachedUserConfig.subtitleSyncLanguageLimit,
          canDownloadInBackground: candidate =>
            canClientDownloadInBackground({
              client: subtitleSourceRegistry.getSubtitleSourceClient(
                candidate.subtitleSource,
              ),
              candidate,
            }),
        });
        const syncSlotRows = rankedRows.filter(({isSyncSlot}) => isSyncSlot);
        const syncStates = await settleSyncSlotStates({
          request,
          syncJobDeadline,
          listDeadline,
          syncSlotRows,
          syncReference,
          isHashReference,
          videoId,
          videoContext,
          videoCandidates,
          cachedUserConfig,
          subtitleSourceRegistry,
        });
        const baseUrl = getRequestBaseUrl(request);
        const subtitles = buildStremioSubtitles({
          rankedRows,
          baseUrl,
          userConfigId,
          installCode,
          videoId,
          shouldKeepAssStyling,
          syncReference,
          syncStates,
        });
        if (hiddenSubtitleCount > 0) {
          subtitles.push(
            buildNoticeRow({
              baseUrl,
              userConfigId,
              installCode,
              subtitleNotice: readOpensubtitlesNotice(cachedUserConfig),
              languageCode: languageCodes[0],
              hiddenSubtitleCount,
            }),
          );
        }
        const credentialsBySource = await readCredentialsBySource({
          cachedUserConfig,
          clients: availableClients,
        }).catch(error => {
          request.log.warn(
            {errorName: error?.name},
            'Background credentials could not be read, so no background work runs.',
          );
          return null;
        });
        if (credentialsBySource === null) {
          return {subtitles};
        }
        scheduleAfterReply({
          request,
          reply,
          failureMessage: 'Background work could not be scheduled.',
          scheduleWork: () =>
            scheduleListBackgroundWork({
              cachedUserConfig,
              videoContext,
              candidates: videoCandidates,
              credentialsBySource,
              subtitleSourceRegistry,
            }),
        });
        return {subtitles};
      },
    );
  }
}

function scheduleAfterReply({request, reply, failureMessage, scheduleWork}) {
  reply.then(
    () =>
      Promise.try(scheduleWork).catch(error => {
        request.log.warn({errorName: error?.name}, failureMessage);
      }),
    noop,
  );
}

async function readCredentialsBySource({cachedUserConfig, clients}) {
  return Object.fromEntries(
    await Promise.all(
      clients.map(async client => [
        client.subtitleSource,
        await readDownloadCredentials({
          cachedUserConfig,
          client,
          isBackground: true,
        }),
      ]),
    ),
  );
}

async function readSyncSlotStates({syncSlotRows, syncReference, videoId}) {
  const syncPairs = await readSubtitleSyncPairs({
    candidates: syncSlotRows,
    referenceSubtitleId: syncReference.subtitleId,
    videoId,
  });
  const syncMaps = await readSubtitleSyncMaps(compact([...syncPairs.values()]));
  return new Map(
    syncSlotRows.map(({subtitleId, urlCode}) => {
      const syncPair = syncPairs.get(subtitleId);
      return [
        urlCode,
        toSyncState(syncPair && syncMaps.get(toSubtitleSyncPairKey(syncPair))),
      ];
    }),
  );
}

function toSyncState(syncMap) {
  if (!syncMap) {
    return SubtitleSyncState.SYNCING;
  }
  return syncMap.syncVerdict === SubtitleSyncVerdict.SYNCED
    ? SubtitleSyncState.SYNCED
    : SubtitleSyncState.UNSYNCED;
}

async function settleSyncSlotStates({
  request,
  syncJobDeadline,
  listDeadline,
  syncSlotRows,
  syncReference,
  isHashReference,
  videoId,
  videoContext,
  videoCandidates,
  cachedUserConfig,
  subtitleSourceRegistry,
}) {
  if (syncSlotRows.length === 0) {
    return new Map();
  }
  const readStates = () =>
    readSyncSlotStates({syncSlotRows, syncReference, videoId}).catch(error => {
      request.log.warn(
        {errorName: error?.name},
        'Sync states could not be read, so every sync row shows as syncing.',
      );
      return new Map();
    });
  const syncStates = await readStates();
  const syncJobs = syncSlotRows
    .filter(
      ({urlCode}) =>
        (syncStates.get(urlCode) ?? SubtitleSyncState.SYNCING) ===
        SubtitleSyncState.SYNCING,
    )
    .map(({subtitleId}) =>
      scheduleSubtitleSync({
        candidateSubtitleId: subtitleId,
        referenceSubtitleId: syncReference.subtitleId,
        userConfig: cachedUserConfig,
        isViewerWaiting: false,
        isHashReference,
        videoContext,
        subtitleSourceRegistry,
      }),
    );
  if (syncJobs.length === 0) {
    return syncStates;
  }
  if (!isHashReference) {
    scheduleReferenceComparison({
      syncJobs,
      videoContext,
      candidateSubtitleIds: uniq([
        ...compact(videoCandidates.map(({fileSubtitleId}) => fileSubtitleId)),
        ...syncSlotRows
          .filter(isSingleSubtitleFile)
          .map(({subtitleId}) => subtitleId),
      ]),
    });
  }
  await syncJobDeadline.raceDeadline(Promise.all(syncJobs), null);
  return listDeadline.raceDeadline(readStates(), syncStates);
}

function sendEmptySubtitleList(reply) {
  return reply
    .code(StatusCodes.OK)
    .header('cache-control', LIST_CACHE_CONTROL)
    .send(EMPTY_SUBTITLE_LIST);
}
