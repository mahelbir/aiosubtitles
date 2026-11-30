import {once} from 'es-toolkit';
import {z} from 'zod';
import {SubtitleFileExtension} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {Subtitle} from '../../db/models/subtitle.js';
import {ADDON_INSTALL_ROUTE_PREFIX} from '../../lib/addon-url.js';
import {SubtitleMessage} from '../../lib/stremio-row/stremio-row-enums.js';
import {URL_CODE_PATTERN} from '../../lib/stremio-row/url-code.js';
import {readStoredSubtitleFile} from '../../lib/subtitle-store/download-subtitle-file.js';
import {isPackWithoutEpisode} from '../../lib/subtitle-store/pack-binding.js';
import {hasSiteParts} from '../../lib/subtitle-store/site-parts.js';
import {
  holdSubtitleSync,
  toSubtitleSyncHoldDeadlineMs,
} from '../../lib/subtitle-sync/hold-subtitle-sync.js';
import {
  readSubtitleSyncMaps,
  toSubtitleSyncPairKey,
} from '../../lib/subtitle-sync/read-subtitle-sync-maps.js';
import {getSubtitleSourceRegistry} from '../_subtitle-source-registry.js';
import {getVideoCatalog} from '../_video-catalog.js';
import {readInstalledUserConfig} from './_cached-user-config.js';
import {stremioVideoIdField} from './_stremio-video-id.js';
import {
  downloadViewerFile,
  resolveFileVideoContext,
} from './_subtitle-file-download.js';
import {
  sendSubtitleFailure,
  toSubtitleFileRouteConfig,
  writeSyncedSubtitleFile,
  writeUnsyncedSubtitleFile,
} from './_subtitle-file-reply.js';

const SUBTITLE_SYNC_FILE_SCHEMA = {
  params: z.object({
    userConfigId: z.string(),
    installCode: z.string(),
    videoId: stremioVideoIdField,
    urlCode: z.string().regex(URL_CODE_PATTERN),
    referenceUrlCode: z.string().regex(URL_CODE_PATTERN),
    fileExtension: z.enum(SubtitleFileExtension.values),
  }),
};

const PACK_WITHOUT_EPISODE = Object.freeze({
  subtitleMessage: SubtitleMessage.SUBTITLE_NOT_FOUND,
});

export default async function (fastify, opts) {
  const subtitleSourceRegistry = getSubtitleSourceRegistry(opts);
  const videoCatalog = getVideoCatalog(opts);

  fastify.get(
    `${ADDON_INSTALL_ROUTE_PREFIX}/subtitle-sync-files/:videoId/:urlCode/:referenceUrlCode.:fileExtension`,
    {
      schema: SUBTITLE_SYNC_FILE_SCHEMA,
      config: toSubtitleFileRouteConfig(),
    },
    async (request, reply) => {
      const holdDeadlineMs = toSubtitleSyncHoldDeadlineMs();
      const {
        userConfigId,
        installCode,
        videoId,
        urlCode,
        referenceUrlCode,
        fileExtension,
      } = request.params;
      if (urlCode === referenceUrlCode) {
        return sendSubtitleFailure(reply, SubtitleMessage.SUBTITLE_NOT_FOUND);
      }
      const [subtitle, referenceSubtitle] = await Promise.all([
        Subtitle.withScope('withStoredFile').findOne({where: {urlCode}}),
        Subtitle.withScope('download').findOne({
          where: {urlCode: referenceUrlCode},
        }),
      ]);
      if (
        !subtitle ||
        !referenceSubtitle ||
        referenceSubtitle.isSitePack ||
        hasSiteParts(referenceSubtitle)
      ) {
        return sendSubtitleFailure(reply, SubtitleMessage.SUBTITLE_NOT_FOUND);
      }
      const readJobContext = once(async () => {
        const [videoContext, cachedUserConfig] = await Promise.all([
          resolveFileVideoContext({videoId, videoCatalog}),
          readInstalledUserConfig({userConfigId, installCode}),
        ]);
        return {videoContext, cachedUserConfig};
      });
      const [candidateFile, plainSyncMap] = await Promise.all([
        subtitle.isSitePack
          ? readPackCandidateFile({
              packSubtitle: subtitle,
              readJobContext,
              subtitleSourceRegistry,
            })
          : readCandidateFile({
              subtitle,
              videoId,
              readJobContext,
              subtitleSourceRegistry,
            }),
        subtitle.isSitePack
          ? null
          : readPairSyncMap({
              candidateSubtitleId: subtitle.id,
              referenceSubtitleId: referenceSubtitle.id,
            }),
      ]);
      if (candidateFile.subtitleMessage) {
        return sendSubtitleFailure(reply, candidateFile.subtitleMessage);
      }
      const {subtitleFile} = candidateFile;
      const pair = {
        candidateSubtitleId: candidateFile.candidateSubtitleId,
        referenceSubtitleId: referenceSubtitle.id,
      };
      const storedSyncMap = subtitle.isSitePack
        ? await readPairSyncMap(pair)
        : plainSyncMap;
      const {syncMap, isSyncPending} = storedSyncMap
        ? {syncMap: storedSyncMap, isSyncPending: false}
        : await holdSyncMap({
            pair,
            jobContext: await readJobContext(),
            subtitleSourceRegistry,
            holdDeadlineMs,
          });
      if (isSyncPending) {
        return sendSubtitleFailure(
          reply,
          SubtitleMessage.SUBTITLE_SYNC_PENDING,
        );
      }
      const fileReply = {
        parsedSubtitle: subtitleFile.parsedSubtitle,
        fileExtension,
      };
      return syncMap
        ? writeSyncedSubtitleFile(reply, {...fileReply, syncMap})
        : writeUnsyncedSubtitleFile(reply, fileReply);
    },
  );
}

async function readCandidateFile({
  subtitle,
  videoId,
  readJobContext,
  subtitleSourceRegistry,
}) {
  const subtitleFile =
    (await readStoredSubtitleFile({subtitle, videoContext: {videoId}})) ??
    (await downloadViewerFile({
      subtitle,
      ...(await readJobContext()),
      subtitleSourceRegistry,
    }));
  return subtitleFile.subtitleMessage
    ? subtitleFile
    : {subtitleFile, candidateSubtitleId: subtitle.id};
}

async function readPackCandidateFile({
  packSubtitle,
  readJobContext,
  subtitleSourceRegistry,
}) {
  const jobContext = await readJobContext();
  const {videoContext} = jobContext;
  const subtitleFile =
    (await readStoredSubtitleFile({subtitle: packSubtitle, videoContext})) ??
    (await downloadViewerFile({
      subtitle: packSubtitle,
      ...jobContext,
      subtitleSourceRegistry,
    }));
  if (subtitleFile.subtitleMessage) {
    return (await isPackWithoutEpisode({packSubtitle, videoContext}))
      ? PACK_WITHOUT_EPISODE
      : subtitleFile;
  }
  return subtitleFile.fileSubtitleId
    ? {subtitleFile, candidateSubtitleId: subtitleFile.fileSubtitleId}
    : PACK_WITHOUT_EPISODE;
}

async function readPairSyncMap(pair) {
  return (await readSubtitleSyncMaps([pair])).get(toSubtitleSyncPairKey(pair));
}

function holdSyncMap({
  pair,
  jobContext,
  subtitleSourceRegistry,
  holdDeadlineMs,
}) {
  return holdSubtitleSync({
    ...pair,
    userConfig: jobContext.cachedUserConfig,
    videoContext: jobContext.videoContext,
    subtitleSourceRegistry,
    holdDeadlineMs,
  });
}
