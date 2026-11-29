import {z} from 'zod';
import {SubtitleFileExtension} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {Subtitle} from '../../db/models/subtitle.js';
import {ADDON_ROUTE_PREFIX} from '../../lib/addon-url.js';
import {SubtitleMessage} from '../../lib/stremio-row/stremio-row-enums.js';
import {URL_CODE_PATTERN} from '../../lib/stremio-row/url-code.js';
import {readStoredSubtitleFile} from '../../lib/subtitle-store/download-subtitle-file.js';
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
import {readCachedUserConfig} from './_cached-user-config.js';
import {stremioVideoIdField} from './_stremio-video-id.js';
import {
  downloadViewerFile,
  resolveFileVideoContext,
} from './_subtitle-file-download.js';
import {
  sendSubtitleFailure,
  toSubtitleFileRouteConfig,
  writeSyncedSubtitleFile,
} from './_subtitle-file-reply.js';

const SUBTITLE_SYNC_FILE_SCHEMA = {
  params: z.object({
    userConfigId: z.string(),
    videoId: stremioVideoIdField,
    urlCode: z.string().regex(URL_CODE_PATTERN),
    referenceUrlCode: z.string().regex(URL_CODE_PATTERN),
    fileExtension: z.enum(SubtitleFileExtension.values),
  }),
};

export default async function (fastify, opts) {
  const subtitleSourceRegistry = getSubtitleSourceRegistry(opts);
  const videoCatalog = getVideoCatalog(opts);

  fastify.get(
    `${ADDON_ROUTE_PREFIX}/subtitle-sync-files/:videoId/:urlCode/:referenceUrlCode.:fileExtension`,
    {
      schema: SUBTITLE_SYNC_FILE_SCHEMA,
      config: toSubtitleFileRouteConfig(),
    },
    async (request, reply) => {
      const holdDeadlineMs = toSubtitleSyncHoldDeadlineMs();
      const {userConfigId, videoId, urlCode, referenceUrlCode, fileExtension} =
        request.params;
      const [subtitle, referenceSubtitle] = await Promise.all([
        Subtitle.withScope('withStoredFile').findOne({where: {urlCode}}),
        Subtitle.withScope('download').findOne({
          where: {urlCode: referenceUrlCode},
        }),
      ]);
      if (
        !subtitle ||
        !referenceSubtitle ||
        subtitle.isSitePack ||
        referenceSubtitle.isSitePack
      ) {
        return sendSubtitleFailure(reply, SubtitleMessage.SUBTITLE_NOT_FOUND);
      }
      const [videoContext, cachedUserConfig] = await Promise.all([
        resolveFileVideoContext({videoId, videoCatalog}),
        readCachedUserConfig(userConfigId),
      ]);
      const subtitleFile =
        (await readStoredSubtitleFile({subtitle, videoContext})) ??
        (await downloadViewerFile({
          subtitle,
          videoContext,
          cachedUserConfig,
          subtitleSourceRegistry,
        }));
      if (subtitleFile.subtitleMessage) {
        return sendSubtitleFailure(reply, subtitleFile.subtitleMessage);
      }
      const pair = {
        candidateSubtitleId: subtitle.id,
        referenceSubtitleId: referenceSubtitle.id,
      };
      const syncMap =
        (await readSubtitleSyncMaps([pair])).get(toSubtitleSyncPairKey(pair)) ??
        (await holdSubtitleSync({
          ...pair,
          userConfig: cachedUserConfig,
          videoContext,
          subtitleSourceRegistry,
          holdDeadlineMs,
        }));
      if (!syncMap) {
        return sendSubtitleFailure(
          reply,
          SubtitleMessage.SUBTITLE_SYNC_PENDING,
        );
      }
      return writeSyncedSubtitleFile(reply, {
        parsedSubtitle: subtitleFile.parsedSubtitle,
        fileExtension,
        syncMap,
      });
    },
  );
}
