import {Enum} from 'enum-plus';

export const VideoIdKind = Enum({
  IMDB: {value: 'imdb', isAnime: false},
  KITSU: {value: 'kitsu', isAnime: true},
  MAL: {value: 'mal', isAnime: true},
  ANILIST: {value: 'anilist', isAnime: true},
  ANIDB: {value: 'anidb', isAnime: true},
  OTHER: {value: 'other', isAnime: false},
});

export const ANIME_VIDEO_ID_KINDS = VideoIdKind.toList({
  extra: videoIdKind => ({isAnime: videoIdKind.raw.isAnime}),
})
  .filter(({isAnime}) => isAnime)
  .map(({value}) => value);

export const IMDB_VIDEO_ID_PREFIX = 'tt';

export const VIDEO_ID_PREFIXES = [
  IMDB_VIDEO_ID_PREFIX,
  ...ANIME_VIDEO_ID_KINDS,
];

export const IMDB_ID_PATTERN = new RegExp(`^${IMDB_VIDEO_ID_PREFIX}\\d+$`);
const CATALOG_ID_PATTERN = /^\d+$/;

function toCatalogNumber(part) {
  return part !== undefined && CATALOG_ID_PATTERN.test(part)
    ? Number(part)
    : null;
}

export function parseStremioVideoId(videoId) {
  const [catalogId, ...catalogParts] = videoId.split(':');
  if (IMDB_ID_PATTERN.test(catalogId)) {
    return {
      videoIdKind: VideoIdKind.IMDB,
      imdbId: catalogId,
      kitsuId: null,
      animeSiteId: null,
      catalogSeason: toCatalogNumber(catalogParts[0]),
      catalogEpisode: toCatalogNumber(catalogParts[1]),
      kitsuEpisode: null,
    };
  }
  if (
    ANIME_VIDEO_ID_KINDS.includes(catalogId) &&
    CATALOG_ID_PATTERN.test(catalogParts[0] ?? '')
  ) {
    const kitsuEpisode = toCatalogNumber(catalogParts[1]);
    const isKitsu = catalogId === VideoIdKind.KITSU;
    return {
      videoIdKind: catalogId,
      imdbId: null,
      kitsuId: isKitsu ? catalogParts[0] : null,
      animeSiteId: isKitsu ? null : catalogParts[0],
      catalogSeason: null,
      catalogEpisode: kitsuEpisode,
      kitsuEpisode,
    };
  }
  return {
    videoIdKind: VideoIdKind.OTHER,
    imdbId: null,
    kitsuId: null,
    animeSiteId: null,
    catalogSeason: null,
    catalogEpisode: null,
    kitsuEpisode: null,
  };
}
