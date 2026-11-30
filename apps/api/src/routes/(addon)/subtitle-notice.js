import {z} from 'zod';
import {ADDON_INSTALL_ROUTE_PREFIX} from '../../lib/addon-url.js';
import {
  SubtitleMessage,
  SubtitleNotice,
} from '../../lib/stremio-row/stremio-row-enums.js';
import {
  sendSubtitleFailure,
  toSubtitleFileRouteConfig,
  writeMessageText,
} from './_subtitle-file-reply.js';

const SUBTITLE_NOTICE_SCHEMA = {
  params: z.object({
    userConfigId: z.string(),
    installCode: z.string(),
    noticeName: z.string(),
  }),
};

export default async function (fastify) {
  fastify.get(
    `${ADDON_INSTALL_ROUTE_PREFIX}/subtitle-notices/:noticeName.srt`,
    {
      schema: SUBTITLE_NOTICE_SCHEMA,
      config: toSubtitleFileRouteConfig(),
    },
    async (request, reply) => {
      const {noticeName} = request.params;
      if (!SubtitleNotice.has(noticeName)) {
        return sendSubtitleFailure(reply, SubtitleMessage.SUBTITLE_NOT_FOUND);
      }
      return writeMessageText(
        reply,
        SubtitleNotice.item(noticeName).noticeFileText,
      );
    },
  );
}
