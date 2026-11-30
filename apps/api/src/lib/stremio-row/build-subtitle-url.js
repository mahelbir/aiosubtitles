import {getAddonUrl} from '../addon-url.js';

export const VIDEO_ID_LENGTH_MAX = 128;
const NON_PCHAR_PATTERN = /[^A-Za-z0-9\-._~!$&'()*+,;=:@]/gu;
const NON_ASCII_PATTERN = /\P{ASCII}/u;

const encodeVideoId = videoId =>
  videoId.toWellFormed().replace(NON_PCHAR_PATTERN, encodeURIComponent);

const isVideoIdTooLong = (videoId, encodedVideoId) => {
  const measuredVideoId = NON_ASCII_PATTERN.test(videoId)
    ? encodedVideoId
    : videoId;
  return measuredVideoId.length > VIDEO_ID_LENGTH_MAX;
};

const buildVideoFileUrl = ({
  baseUrl,
  userConfigId,
  videoId,
  fileRoute,
  filePath,
}) => {
  const encodedVideoId = encodeVideoId(videoId);
  if (isVideoIdTooLong(videoId, encodedVideoId)) {
    return null;
  }
  return `${getAddonUrl({baseUrl, userConfigId})}/${fileRoute}/${encodedVideoId}/${filePath}`;
};

export const buildSubtitleUrl = ({
  baseUrl,
  userConfigId,
  videoId,
  urlCode,
  fileExtension,
}) =>
  buildVideoFileUrl({
    baseUrl,
    userConfigId,
    videoId,
    fileRoute: 'subtitle-files',
    filePath: `${urlCode}.${fileExtension}`,
  });

export const buildSubtitleSyncUrl = ({
  baseUrl,
  userConfigId,
  videoId,
  urlCode,
  referenceUrlCode,
  fileExtension,
}) =>
  buildVideoFileUrl({
    baseUrl,
    userConfigId,
    videoId,
    fileRoute: 'subtitle-sync-files',
    filePath: `${urlCode}/${referenceUrlCode}.${fileExtension}`,
  });
