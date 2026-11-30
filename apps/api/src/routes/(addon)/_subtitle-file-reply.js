import {attemptAsync} from 'es-toolkit';
import {SubtitleFileExtension} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {buildMessageSrt} from '@repo/subtitle-core/file-format/message-srt.js';
import {renderSubtitleFile} from '@repo/subtitle-core/file-format/render-subtitle.js';
import {config} from '../../config/index.js';
import {RATE_LIMIT_HEADER_VALUE, RateLimitKey} from '../../lib/rate-limit.js';
import {SubtitleMessage} from '../../lib/stremio-row/stremio-row-enums.js';
import {renderSyncedSubtitleFile} from '../../lib/subtitle-sync/render-synced-subtitle.js';
import {SubtitleSyncVerdict} from '../../lib/subtitle-sync/subtitle-sync-enums.js';
import {readCachedUserConfig} from './_cached-user-config.js';

const SUBTITLE_CONTENT_TYPES = Object.freeze({
  [SubtitleFileExtension.SRT]: 'application/x-subrip; charset=utf-8',
  [SubtitleFileExtension.ASS]: 'text/x-ssa; charset=utf-8',
});

const FILE_CACHE_CONTROL = 'public, max-age=31536000, immutable';

const SYNCED_FILE_CACHE_CONTROL = 'no-cache';

const UNCACHED_CACHE_CONTROL = 'no-store';

const RETRY_AFTER_HEADER = 'retry-after';

const URL_CODE_PARAM_PATHS = new Set(['/urlCode', '/referenceUrlCode']);

const UNSYNCED_SYNC_MAP = Object.freeze({
  syncVerdict: SubtitleSyncVerdict.UNSYNCED,
  timingMap: null,
});

const SUBTITLE_FILE_RATE_LIMITS = [
  {max: config.rateLimitSubtitleFileIpMax, timeWindow: config.rateLimitWindow},
  {
    key: RateLimitKey.USER_CONFIG,
    max: config.rateLimitSubtitleFileUserConfigMax,
    timeWindow: config.rateLimitWindow,
    identify: identifyStoredUserConfig,
  },
];

export function toSubtitleFileRouteConfig() {
  return {
    isAddonRoute: true,
    rateLimits: SUBTITLE_FILE_RATE_LIMITS,
    replyAddonFallback: (request, reply, error) =>
      sendSubtitleFailure(
        reply,
        hasMalformedUrlCode(error)
          ? SubtitleMessage.SUBTITLE_NOT_FOUND
          : SubtitleMessage.SUBTITLE_DOWNLOAD_FAILED,
      ),
    onRateLimited: (request, result, reply) =>
      sendSubtitleFailure(
        reply.header(
          RETRY_AFTER_HEADER,
          RATE_LIMIT_HEADER_VALUE[RETRY_AFTER_HEADER](result),
        ),
        SubtitleMessage.RATE_LIMITED,
      ),
  };
}

export function writeSubtitleFile(reply, {parsedSubtitle, fileExtension}) {
  writeFileHeaders(reply, {fileExtension, cacheControl: FILE_CACHE_CONTROL});
  return renderSubtitleFile({parsedSubtitle, fileExtension});
}

export function writeSyncedSubtitleFile(
  reply,
  {parsedSubtitle, fileExtension, syncMap},
) {
  writeFileHeaders(reply, {
    fileExtension,
    cacheControl: SYNCED_FILE_CACHE_CONTROL,
  });
  return renderSyncedSubtitleFile({parsedSubtitle, fileExtension, syncMap});
}

export function writeUnsyncedSubtitleFile(
  reply,
  {parsedSubtitle, fileExtension},
) {
  writeFileHeaders(reply, {
    fileExtension,
    cacheControl: UNCACHED_CACHE_CONTROL,
  });
  return renderSyncedSubtitleFile({
    parsedSubtitle,
    fileExtension,
    syncMap: UNSYNCED_SYNC_MAP,
  });
}

export function writeMessageText(reply, messageText) {
  writeFileHeaders(reply, {
    fileExtension: SubtitleFileExtension.SRT,
    cacheControl: UNCACHED_CACHE_CONTROL,
  });
  return buildMessageSrt(messageText);
}

export function sendSubtitleFailure(reply, subtitleMessage) {
  return reply
    .code(SubtitleMessage.item(subtitleMessage).statusCode)
    .header('cache-control', UNCACHED_CACHE_CONTROL)
    .send();
}

function hasMalformedUrlCode(error) {
  return (
    error?.validation?.some(({instancePath}) =>
      URL_CODE_PARAM_PATHS.has(instancePath),
    ) ?? false
  );
}

function writeFileHeaders(reply, {fileExtension, cacheControl}) {
  return reply
    .type(SUBTITLE_CONTENT_TYPES[fileExtension])
    .header('cache-control', cacheControl);
}

async function identifyStoredUserConfig(request) {
  const [, cachedUserConfig] = await attemptAsync(() =>
    readCachedUserConfig(request.params.userConfigId),
  );
  return cachedUserConfig?.userConfigId ?? null;
}
