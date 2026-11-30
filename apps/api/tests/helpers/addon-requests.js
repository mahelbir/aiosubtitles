import {vi} from 'vitest';
import {toInstallCode} from '../../src/lib/crypto.js';
import {getTestApp, getTestAppBasePath} from './app.js';

const CLIENT_IP_PREFIX = '203.0.113.';

export const UNKNOWN_INSTALL_CODE = 'unknown-install-code';

export function toClientIp(callerIndex) {
  return `${CLIENT_IP_PREFIX}${callerIndex + 1}`;
}

export function asClientIp(callerIndex) {
  return {'x-real-ip': toClientIp(callerIndex)};
}

export function toInstallParams(userConfig) {
  return {
    userConfigId: userConfig.id,
    installCode: toInstallCode(userConfig.passwordHash),
  };
}

export function toInstallPath({userConfigId, installCode}) {
  return `/addon/${userConfigId}/${installCode}`;
}

export function toListPath({
  userConfigId,
  installCode,
  videoType = 'movie',
  videoId,
}) {
  return `${toInstallPath({userConfigId, installCode})}/subtitles/${videoType}/${videoId}.json`;
}

export function toFilePath({
  userConfigId,
  installCode,
  videoId,
  urlCode,
  fileExtension = 'srt',
}) {
  return `${toInstallPath({userConfigId, installCode})}/subtitle-files/${videoId}/${urlCode}.${fileExtension}`;
}

export function toSyncFilePath({
  userConfigId,
  installCode,
  videoId,
  urlCode,
  referenceUrlCode,
  fileExtension = 'srt',
}) {
  return `${toInstallPath({userConfigId, installCode})}/subtitle-sync-files/${videoId}/${urlCode}/${referenceUrlCode}.${fileExtension}`;
}

export function toNoticePath({userConfigId, installCode, noticeName}) {
  return `${toInstallPath({userConfigId, installCode})}/subtitle-notices/${noticeName}.srt`;
}

export function toManifestPath({userConfigId, installCode}) {
  return `${toInstallPath({userConfigId, installCode})}/manifest.json`;
}

export async function requestAddonPath(addonPath, headers = {}) {
  const app = await getTestApp();
  return app.inject({
    method: 'GET',
    url: `${getTestAppBasePath()}${addonPath}`,
    headers,
  });
}

export function createStubVideoCatalog() {
  return {
    readCatalogMeta: vi.fn(async () => null),
    resolveKitsuVideo: vi.fn(async () => null),
    findImdbAnimeVideo: vi.fn(() => null),
    findAnimeKitsuId: vi.fn(() => null),
  };
}
