import {getAddonInstallUrl} from '../addon-url.js';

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
  installCode,
  videoId,
  fileRoute,
  filePath,
}) => {
  const encodedVideoId = encodeVideoId(videoId);
  if (isVideoIdTooLong(videoId, encodedVideoId)) {
    return null;
  }
  return `${getAddonInstallUrl({baseUrl, userConfigId, installCode})}/${fileRoute}/${encodedVideoId}/${filePath}`;
};

export const buildSubtitleUrl = ({
  baseUrl,
  userConfigId,
  installCode,
  videoId,
  urlCode,
  fileExtension,
}) =>
  buildVideoFileUrl({
    baseUrl,
    userConfigId,
    installCode,
    videoId,
    fileRoute: 'subtitle-files',
    filePath: `${urlCode}.${fileExtension}`,
  });

export const buildSubtitleSyncUrl = ({
  baseUrl,
  userConfigId,
  installCode,
  videoId,
  urlCode,
  referenceUrlCode,
  fileExtension,
}) =>
  buildVideoFileUrl({
    baseUrl,
    userConfigId,
    installCode,
    videoId,
    fileRoute: 'subtitle-sync-files',
    filePath: `${urlCode}/${referenceUrlCode}.${fileExtension}`,
  });
