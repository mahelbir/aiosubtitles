import {compact, isNil, pickBy} from 'es-toolkit';
import {toInstallPath} from './addon-requests.js';

const EXTRA_NAMES = ['videoHash', 'videoSize', 'filename'];
const URI_COMPONENT_SUB_DELIM_PATTERN = /[!'()*]/g;

export function buildStremioListUrl({
  userConfigId,
  installCode,
  videoType,
  videoId,
  extras = {},
}) {
  return toListUrl({
    userConfigId,
    installCode,
    videoType,
    videoId: encodeURIComponent(videoId),
    extraSegment: toExtraSegment(
      pickBy(extras, extraValue => !isNil(extraValue)),
      encodeURIComponent,
    ),
  });
}

export function buildNuvioDesktopListUrl({
  userConfigId,
  installCode,
  videoType,
  videoId,
  extras = {},
}) {
  return toListUrl({
    userConfigId,
    installCode,
    videoType,
    videoId: encodeUnreserved(videoId),
    extraSegment: toExtraSegment(toNuvioExtras(extras), encodeUnreserved),
  });
}

export function buildNuvioLegacyRequests({
  userConfigId,
  installCode,
  videoType,
  videoId,
  extras = {},
}) {
  const extraSegment = toExtraSegment(toNuvioExtras(extras), encodeUnreserved);
  const listRequest = {userConfigId, installCode, videoType, videoId};
  return compact([
    toListUrl({...listRequest, extraSegment: ''}),
    extraSegment && toListUrl({...listRequest, extraSegment}),
  ]);
}

function toListUrl({
  userConfigId,
  installCode,
  videoType,
  videoId,
  extraSegment,
}) {
  const videoPath = `${toInstallPath({userConfigId, installCode})}/subtitles/${videoType}/${videoId}`;
  return extraSegment
    ? `${videoPath}/${extraSegment}.json`
    : `${videoPath}.json`;
}

function toExtraSegment(extras, encodeExtraValue) {
  return EXTRA_NAMES.filter(extraName => Object.hasOwn(extras, extraName))
    .map(
      extraName =>
        `${extraName}=${encodeExtraValue(String(extras[extraName]))}`,
    )
    .join('&');
}

function toNuvioExtras({videoHash, videoSize, filename}) {
  return pickBy(
    {
      videoHash: videoHash?.trim(),
      videoSize: videoSize > 0 ? videoSize : null,
      filename: filename?.trim(),
    },
    extraValue => !isNil(extraValue) && extraValue !== '',
  );
}

function encodeUnreserved(extraValue) {
  return encodeURIComponent(extraValue).replace(
    URI_COMPONENT_SUB_DELIM_PATTERN,
    subDelim =>
      `%${subDelim.charCodeAt(0).toString(16).toUpperCase().padStart(2, '0')}`,
  );
}
