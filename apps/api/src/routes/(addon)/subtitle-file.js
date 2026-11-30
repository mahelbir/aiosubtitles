import {z} from 'zod';
import {SubtitleFileExtension} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {Subtitle} from '../../db/models/subtitle.js';
import {ADDON_INSTALL_ROUTE_PREFIX} from '../../lib/addon-url.js';
import {SubtitleMessage} from '../../lib/stremio-row/stremio-row-enums.js';
import {URL_CODE_PATTERN} from '../../lib/stremio-row/url-code.js';
import {readStoredSubtitleFile} from '../../lib/subtitle-store/download-subtitle-file.js';
import {hasSiteParts} from '../../lib/subtitle-store/site-parts.js';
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
  writeSubtitleFile,
} from './_subtitle-file-reply.js';

const SUBTITLE_FILE_SCHEMA = {
  params: z.object({
    userConfigId: z.string(),
    installCode: z.string(),
    videoId: stremioVideoIdField,
    urlCode: z.string().regex(URL_CODE_PATTERN),
    fileExtension: z.enum(SubtitleFileExtension.values),
  }),
};

export default async function (fastify, opts) {
  const subtitleSourceRegistry = getSubtitleSourceRegistry(opts);
  const videoCatalog = getVideoCatalog(opts);

  fastify.get(
    `${ADDON_INSTALL_ROUTE_PREFIX}/subtitle-files/:videoId/:urlCode.:fileExtension`,
    {
      schema: SUBTITLE_FILE_SCHEMA,
      config: toSubtitleFileRouteConfig(),
    },
    async (request, reply) => {
      const {userConfigId, installCode, videoId, urlCode, fileExtension} =
        request.params;
      const subtitle = await Subtitle.withScope('withStoredFile').findOne({
        where: {urlCode},
      });
      if (!subtitle || hasSiteParts(subtitle)) {
        return sendSubtitleFailure(reply, SubtitleMessage.SUBTITLE_NOT_FOUND);
      }
      const directFile = subtitle.isSitePack
        ? null
        : await readStoredSubtitleFile({subtitle, videoContext: {videoId}});
      const subtitleFile =
        directFile ??
        (await readEpisodeFile({
          subtitle,
          videoContext: await resolveFileVideoContext({videoId, videoCatalog}),
          userConfigId,
          installCode,
          subtitleSourceRegistry,
        }));
      if (subtitleFile.subtitleMessage) {
        return sendSubtitleFailure(reply, subtitleFile.subtitleMessage);
      }
      return writeSubtitleFile(reply, {
        parsedSubtitle: subtitleFile.parsedSubtitle,
        fileExtension,
      });
    },
  );
}

async function readEpisodeFile({
  subtitle,
  videoContext,
  userConfigId,
  installCode,
  subtitleSourceRegistry,
}) {
  const storedFile = subtitle.isSitePack
    ? await readStoredSubtitleFile({subtitle, videoContext})
    : null;
  return (
    storedFile ??
    downloadViewerFile({
      subtitle,
      videoContext,
      cachedUserConfig: await readInstalledUserConfig({
        userConfigId,
        installCode,
      }),
      subtitleSourceRegistry,
    })
  );
}
