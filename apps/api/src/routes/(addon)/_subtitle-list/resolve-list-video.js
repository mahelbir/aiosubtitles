import {isNil} from 'es-toolkit';
import {VideoType} from '@repo/shared/constants/video-type.js';
import {parseReleaseName} from '@repo/subtitle-core/release-name/parse-release-name.js';
import {toStreamNameKey} from '@repo/subtitle-core/release-name/release-name-key.js';
import {createLogger} from '../../../lib/logger.js';
import {parseStremioVideoId} from '../../../lib/video-catalog/parse-video-id.js';
import {
  UNRESOLVED_VIDEO_EPISODE,
  findVideoKitsuId,
  resolveVideoEpisode,
} from '../../../lib/video-catalog/resolve-video-episode.js';
import {
  findVideoVariantBySize,
  recordVideoVariant,
} from '../../../lib/video-catalog/video-variants.js';
import {AddonVideoType} from '../_addon-video-type.js';

const UNRESOLVED_CATALOG_META = Symbol('unresolved-catalog-meta');

const logger = createLogger('subtitle-list');

export async function resolveListVideo({
  videoId,
  videoType,
  extras,
  videoCatalog,
  raceDeadline,
}) {
  const parsedVideoId = parseStremioVideoId(videoId);
  const searchVideoType = toSearchVideoType(
    videoType,
    parsedVideoId.catalogEpisode,
  );
  const [catalogVideo, playedVideo] = await Promise.all([
    resolveCatalogVideo({
      videoId,
      parsedVideoId,
      searchVideoType,
      videoCatalog,
      raceDeadline,
    }),
    resolvePlayedVideo({videoId, extras}),
  ]);
  const {
    imdbId,
    catalogSeason,
    catalogEpisode,
    catalogMeta,
    isEpisodeResolved,
    isCatalogResolved,
    kitsuId,
    kitsuEpisode,
  } = catalogVideo;
  const imdbAnimeVideo =
    kitsuId === null && imdbId
      ? videoCatalog.findImdbAnimeVideo({
          imdbId,
          catalogSeason,
          catalogEpisode,
        })
      : null;
  const {videoHash, videoSizeBytes, videoFilename} = playedVideo;
  return {
    videoContext: {
      videoId,
      catalogSeason,
      catalogEpisode,
      kitsuEpisode,
      videoHash,
      videoRelease: videoFilename ? parseReleaseName(videoFilename) : null,
      streamNameKey: toStreamNameKey(videoFilename),
      catalogDurationMs: catalogMeta?.catalogDurationMs ?? null,
    },
    searchQuery: {
      videoId,
      videoType: searchVideoType,
      imdbId,
      kitsuId: kitsuId ?? imdbAnimeVideo?.kitsuId ?? null,
      catalogSeason,
      catalogEpisode,
      kitsuEpisode: kitsuEpisode ?? imdbAnimeVideo?.kitsuEpisode ?? null,
      tvdbId: catalogMeta?.tvdbId ?? null,
      catalogTitle: catalogMeta?.catalogTitle ?? null,
      catalogYear: catalogMeta?.catalogYear ?? null,
      videoHash,
      videoSizeBytes,
      videoFilename,
      isEpisodeResolved,
      isCatalogResolved,
    },
  };
}

function toSearchVideoType(videoType, catalogEpisode) {
  if (videoType !== AddonVideoType.ANIME) {
    return videoType;
  }
  return isNil(catalogEpisode) ? VideoType.MOVIE : VideoType.SERIES;
}

async function resolveCatalogVideo({
  videoId,
  parsedVideoId,
  searchVideoType,
  videoCatalog,
  raceDeadline,
}) {
  const catalogVideo = await raceDeadline(
    resolveVideoEpisode({
      videoId,
      resolveKitsuVideo: videoCatalog.resolveKitsuVideo,
      findAnimeKitsuId: videoCatalog.findAnimeKitsuId,
    }),
    {
      ...UNRESOLVED_VIDEO_EPISODE,
      kitsuId: findVideoKitsuId({
        parsedVideoId,
        findAnimeKitsuId: videoCatalog.findAnimeKitsuId,
      }),
      kitsuEpisode: parsedVideoId.kitsuEpisode,
    },
  );
  const catalogAnswer = catalogVideo.imdbId
    ? await raceDeadline(
        videoCatalog.readCatalogMeta({
          videoType: searchVideoType,
          imdbId: catalogVideo.imdbId,
        }),
        UNRESOLVED_CATALOG_META,
      )
    : null;
  const isCatalogResolved = catalogAnswer !== UNRESOLVED_CATALOG_META;
  return {
    imdbId: catalogVideo.imdbId,
    catalogSeason: catalogVideo.catalogSeason,
    catalogEpisode: catalogVideo.catalogEpisode,
    catalogMeta: isCatalogResolved ? catalogAnswer : null,
    kitsuId: catalogVideo.kitsuId,
    kitsuEpisode: catalogVideo.kitsuEpisode,
    isEpisodeResolved: catalogVideo.isEpisodeResolved,
    isCatalogResolved,
  };
}

async function resolvePlayedVideo({videoId, extras}) {
  const {videoHash, videoSizeBytes, videoFilename} = extras;
  if (videoHash !== null) {
    if (videoSizeBytes !== null) {
      recordVideoVariant({
        videoId,
        videoHash,
        videoSizeBytes,
        videoFilename,
      }).catch(error => {
        logger.warn({errorName: error.name}, 'Video variant write failed.');
      });
    }
    return extras;
  }
  if (videoSizeBytes === null) {
    return extras;
  }
  const videoVariant = await findVideoVariantBySize({videoId, videoSizeBytes});
  return {
    videoHash: videoVariant?.videoHash ?? null,
    videoSizeBytes,
    videoFilename: videoFilename ?? videoVariant?.videoFilename ?? null,
  };
}
