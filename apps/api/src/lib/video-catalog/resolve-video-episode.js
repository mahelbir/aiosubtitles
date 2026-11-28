import {createLogger} from '../logger.js';
import {VideoIdKind, parseStremioVideoId} from './parse-video-id.js';

const logger = createLogger('video-catalog');

export const UNRESOLVED_VIDEO_EPISODE = Object.freeze({
  imdbId: null,
  catalogSeason: null,
  catalogEpisode: null,
  isEpisodeResolved: false,
});

const UNMAPPED_VIDEO_EPISODE = Object.freeze({
  imdbId: null,
  catalogSeason: null,
  catalogEpisode: null,
  isEpisodeResolved: true,
});

export function findVideoKitsuId({parsedVideoId, findAnimeKitsuId}) {
  const {videoIdKind, kitsuId, animeSiteId} = parsedVideoId;
  if (videoIdKind === VideoIdKind.KITSU) {
    return kitsuId;
  }
  return animeSiteId === null
    ? null
    : findAnimeKitsuId({videoIdKind, animeSiteId});
}

export async function resolveVideoEpisode({
  videoId,
  resolveKitsuVideo,
  findAnimeKitsuId,
}) {
  const parsedVideoId = parseStremioVideoId(videoId);
  const {videoIdKind, kitsuEpisode} = parsedVideoId;
  if (videoIdKind === VideoIdKind.IMDB || videoIdKind === VideoIdKind.OTHER) {
    return {
      imdbId: parsedVideoId.imdbId,
      catalogSeason: parsedVideoId.catalogSeason,
      catalogEpisode: parsedVideoId.catalogEpisode,
      kitsuId: null,
      kitsuEpisode,
      isEpisodeResolved: true,
    };
  }
  const kitsuId = findVideoKitsuId({parsedVideoId, findAnimeKitsuId});
  if (kitsuId === null) {
    return {...UNMAPPED_VIDEO_EPISODE, kitsuId, kitsuEpisode};
  }
  try {
    const kitsuVideo = await resolveKitsuVideo({kitsuId, kitsuEpisode});
    return {
      imdbId: kitsuVideo?.imdbId ?? null,
      catalogSeason: kitsuVideo?.catalogSeason ?? null,
      catalogEpisode: kitsuVideo?.catalogEpisode ?? null,
      kitsuId,
      kitsuEpisode,
      isEpisodeResolved: true,
    };
  } catch (error) {
    logger.warn({errorName: error.name}, 'Kitsu lookup failed.');
    return {...UNRESOLVED_VIDEO_EPISODE, kitsuId, kitsuEpisode};
  }
}
