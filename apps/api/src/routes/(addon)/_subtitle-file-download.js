import {
  createFileDownloadSignal,
  downloadSubtitleFile,
} from '../../lib/subtitle-store/download-subtitle-file.js';
import {resolveVideoEpisode} from '../../lib/video-catalog/resolve-video-episode.js';

export async function resolveFileVideoContext({videoId, videoCatalog}) {
  return {
    videoId,
    ...(await resolveVideoEpisode({
      videoId,
      resolveKitsuVideo: videoCatalog.resolveKitsuVideo,
      findAnimeKitsuId: videoCatalog.findAnimeKitsuId,
    })),
  };
}

export function downloadViewerFile({
  subtitle,
  videoContext,
  cachedUserConfig,
  subtitleSourceRegistry,
}) {
  return downloadSubtitleFile({
    subtitle,
    videoContext,
    cachedUserConfig,
    isBackground: false,
    subtitleSourceRegistry,
    signal: createFileDownloadSignal(),
  });
}
