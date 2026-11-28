import {groupBy, isNil, isPlainObject, maxBy} from 'es-toolkit';
import {castArray} from 'es-toolkit/compat';
import {StatusCodes} from 'http-status-codes';
import {createLogger} from '../logger.js';
import {requestRemoteResource as sendRemoteResourceRequest} from '../subtitle-sources/subtitle-source-request.js';
import {CatalogService} from './catalog-service.js';
import {
  readKitsuAnidbId,
  readKitsuAnilistId,
  toAnilistNumber,
} from './kitsu-mapping.js';
import {IMDB_ID_PATTERN, VideoIdKind} from './parse-video-id.js';

export const KITSU_IMDB_LIST_URL =
  'https://raw.githubusercontent.com/TheBeastLT/stremio-kitsu-anime/master/static/data/imdb_mapping.json';

export const FRIBB_LIST_URL =
  'https://raw.githubusercontent.com/Fribb/anime-lists/master/anime-list-mini.json';

const LIST_SHRINK_SHARE_MIN = 0.5;
const FRIBB_MOVIE_TYPE = 'MOVIE';
const FRIBB_TV_TYPE = 'TV';
const FRIBB_IMDB_ID_SEPARATOR = ',';

function toAnimeId(listValue) {
  return Number.isSafeInteger(listValue) && listValue > 0
    ? String(listValue)
    : null;
}

function toListNumber(listValue) {
  return Number.isSafeInteger(listValue) && listValue >= 0 ? listValue : null;
}

function toImdbIds(listValue) {
  const imdbIds =
    typeof listValue === 'string'
      ? listValue.split(FRIBB_IMDB_ID_SEPARATOR)
      : castArray(listValue);
  return imdbIds
    .filter(imdbId => typeof imdbId === 'string')
    .map(imdbId => imdbId.trim())
    .filter(imdbId => IMDB_ID_PATTERN.test(imdbId));
}

function toTvdbEpisodeOffset(listValue) {
  return (
    toListNumber(isPlainObject(listValue) ? listValue.tvdb : listValue) ?? 0
  );
}

function toKitsuImdbEntries(listBody) {
  if (!Array.isArray(listBody) && !isPlainObject(listBody)) {
    throw new TypeError('The Kitsu IMDb list is not a row list.');
  }
  return Object.values(listBody).flatMap(listRow => {
    const kitsuId = toAnimeId(listRow?.kitsu_id);
    const imdbId = toImdbIds(listRow?.imdb_id)[0] ?? null;
    if (kitsuId === null || imdbId === null) {
      return [];
    }
    return [
      {
        kitsuId,
        imdbId,
        fromSeason: toListNumber(listRow.fromSeason),
        fromEpisode: toListNumber(listRow.fromEpisode) ?? 1,
      },
    ];
  });
}

function toFribbEntries(listBody) {
  if (!Array.isArray(listBody)) {
    throw new TypeError('The Fribb list is not an array.');
  }
  return listBody.flatMap(listRow => {
    const kitsuId = toAnimeId(listRow?.kitsu_id);
    if (kitsuId === null) {
      return [];
    }
    return [
      {
        kitsuId,
        anidbId: toAnimeId(listRow.anidb_id),
        anilistId: toAnimeId(listRow.anilist_id),
        malId: toAnimeId(listRow.mal_id),
        imdbIds: toImdbIds(listRow.imdb_id),
        tvdbSeason: toListNumber(listRow.season?.tvdb),
        tvdbEpisodeOffset: toTvdbEpisodeOffset(listRow.episode_offset),
        isMovie: listRow.type === FRIBB_MOVIE_TYPE,
        isTv: listRow.type === FRIBB_TV_TYPE,
      },
    ];
  });
}

function indexFirstEntry(fribbEntries, readEntryKey) {
  const entriesByKey = new Map();
  for (const fribbEntry of fribbEntries) {
    const entryKey = readEntryKey(fribbEntry);
    if (entryKey !== null && !entriesByKey.has(entryKey)) {
      entriesByKey.set(entryKey, fribbEntry);
    }
  }
  return entriesByKey;
}

function buildAnimeIndex({kitsuImdbEntries, fribbEntries}) {
  return {
    kitsuEntriesByImdbId: groupBy(kitsuImdbEntries, ({imdbId}) => imdbId),
    placedKitsuIds: new Set(
      kitsuImdbEntries
        .filter(({fromSeason}) => fromSeason !== null)
        .map(({kitsuId}) => kitsuId),
    ),
    fribbEntriesByImdbId: groupBy(
      fribbEntries.flatMap(fribbEntry =>
        fribbEntry.imdbIds.map(imdbId => ({imdbId, fribbEntry})),
      ),
      ({imdbId}) => imdbId,
    ),
    fribbEntriesByKitsuId: indexFirstEntry(
      fribbEntries,
      ({kitsuId}) => kitsuId,
    ),
    fribbEntriesByVideoIdKind: {
      [VideoIdKind.MAL]: indexFirstEntry(fribbEntries, ({malId}) => malId),
      [VideoIdKind.ANILIST]: indexFirstEntry(
        fribbEntries,
        ({anilistId}) => anilistId,
      ),
      [VideoIdKind.ANIDB]: indexFirstEntry(
        fribbEntries,
        ({anidbId}) => anidbId,
      ),
    },
  };
}

const EMPTY_ANIME_INDEX = buildAnimeIndex({
  kitsuImdbEntries: [],
  fribbEntries: [],
});

function listFribbEntries(animeIndex, imdbId) {
  return (animeIndex.fribbEntriesByImdbId[imdbId] ?? []).map(
    ({fribbEntry}) => fribbEntry,
  );
}

function findAnimeMovie(animeIndex, imdbId) {
  const kitsuEntry = (animeIndex.kitsuEntriesByImdbId[imdbId] ?? []).find(
    ({fromSeason}) => fromSeason === null,
  );
  const kitsuId =
    kitsuEntry?.kitsuId ??
    listFribbEntries(animeIndex, imdbId).find(({isMovie}) => isMovie)
      ?.kitsuId ??
    null;
  return kitsuId === null ? null : {kitsuId, kitsuEpisode: null};
}

function findKitsuListEpisode(
  animeIndex,
  {imdbId, catalogSeason, catalogEpisode},
) {
  const kitsuEntry = maxBy(
    (animeIndex.kitsuEntriesByImdbId[imdbId] ?? []).filter(
      ({fromSeason, fromEpisode}) =>
        fromSeason === catalogSeason && fromEpisode <= catalogEpisode,
    ),
    ({fromEpisode}) => fromEpisode,
  );
  return kitsuEntry
    ? {
        kitsuId: kitsuEntry.kitsuId,
        kitsuEpisode: catalogEpisode - kitsuEntry.fromEpisode + 1,
      }
    : null;
}

function pickUnambiguousEntry(fribbEntries) {
  const tvEntries = fribbEntries.filter(({isTv}) => isTv);
  const settledEntries = tvEntries.length > 0 ? tvEntries : fribbEntries;
  return settledEntries.length === 1 ? settledEntries[0] : null;
}

function findFribbEpisode(animeIndex, {imdbId, catalogSeason, catalogEpisode}) {
  const seasonEntries = listFribbEntries(animeIndex, imdbId).filter(
    ({kitsuId, tvdbSeason, tvdbEpisodeOffset}) =>
      !animeIndex.placedKitsuIds.has(kitsuId) &&
      tvdbSeason === catalogSeason &&
      tvdbEpisodeOffset < catalogEpisode,
  );
  const startOffset = maxBy(
    seasonEntries,
    ({tvdbEpisodeOffset}) => tvdbEpisodeOffset,
  )?.tvdbEpisodeOffset;
  const fribbEntry = pickUnambiguousEntry(
    seasonEntries.filter(
      ({tvdbEpisodeOffset}) => tvdbEpisodeOffset === startOffset,
    ),
  );
  return fribbEntry
    ? {
        kitsuId: fribbEntry.kitsuId,
        kitsuEpisode: catalogEpisode - fribbEntry.tvdbEpisodeOffset,
      }
    : null;
}

function readEtag(headers) {
  const etag = castArray(headers?.etag)[0];
  return typeof etag === 'string' ? etag : null;
}

export function createAnimeLists({
  requestRemoteResource = sendRemoteResourceRequest,
  logger = createLogger('video-catalog'),
} = {}) {
  const animeListStates = [
    {
      listName: 'kitsu-imdb',
      listUrl: KITSU_IMDB_LIST_URL,
      toListEntries: toKitsuImdbEntries,
      listEntries: [],
      etag: null,
    },
    {
      listName: 'fribb',
      listUrl: FRIBB_LIST_URL,
      toListEntries: toFribbEntries,
      listEntries: [],
      etag: null,
    },
  ];
  const [kitsuImdbState, fribbState] = animeListStates;
  let animeIndex = EMPTY_ANIME_INDEX;

  async function refreshAnimeList(animeListState) {
    try {
      const response = await requestRemoteResource({
        serviceName: CatalogService.ANIME_LISTS,
        url: animeListState.listUrl,
        headers: animeListState.etag
          ? {'If-None-Match': animeListState.etag}
          : {},
        acceptedStatuses: [StatusCodes.NOT_MODIFIED],
      });
      if (response.status === StatusCodes.NOT_MODIFIED) {
        return false;
      }
      if (response.status !== StatusCodes.OK) {
        throw new RangeError(`Status ${response.status}.`);
      }
      const listEntries = animeListState.toListEntries(response.body);
      if (
        listEntries.length === 0 ||
        listEntries.length <
          animeListState.listEntries.length * LIST_SHRINK_SHARE_MIN
      ) {
        throw new RangeError('The anime list shrank.');
      }
      animeListState.listEntries = listEntries;
      animeListState.etag = readEtag(response.headers);
      return true;
    } catch (error) {
      logger.warn(
        {animeList: animeListState.listName, errorName: error.name},
        'Anime list refresh failed, the list in use stays.',
      );
      return false;
    }
  }

  async function refreshAnimeLists() {
    const listChanges = await Promise.all(
      animeListStates.map(refreshAnimeList),
    );
    if (!listChanges.some(Boolean)) {
      return;
    }
    animeIndex = buildAnimeIndex({
      kitsuImdbEntries: kitsuImdbState.listEntries,
      fribbEntries: fribbState.listEntries,
    });
    logger.info(
      {
        kitsuImdbEntryCount: kitsuImdbState.listEntries.length,
        fribbEntryCount: fribbState.listEntries.length,
      },
      'Anime lists loaded.',
    );
  }

  function findImdbAnimeVideo({imdbId, catalogSeason, catalogEpisode}) {
    if (isNil(catalogSeason)) {
      return isNil(catalogEpisode) ? findAnimeMovie(animeIndex, imdbId) : null;
    }
    if (isNil(catalogEpisode)) {
      return null;
    }
    const imdbEpisode = {imdbId, catalogSeason, catalogEpisode};
    return (
      findKitsuListEpisode(animeIndex, imdbEpisode) ??
      findFribbEpisode(animeIndex, imdbEpisode)
    );
  }

  function findAnimeKitsuId({videoIdKind, animeSiteId}) {
    return (
      animeIndex.fribbEntriesByVideoIdKind[videoIdKind]?.get(animeSiteId)
        ?.kitsuId ?? null
    );
  }

  function readAnimeSiteIds(kitsuId) {
    const fribbEntry = animeIndex.fribbEntriesByKitsuId.get(kitsuId);
    return fribbEntry
      ? {
          anidbId: fribbEntry.anidbId,
          anilistId: toAnilistNumber(fribbEntry.anilistId),
        }
      : null;
  }

  return {
    refreshAnimeLists,
    findImdbAnimeVideo,
    findAnimeKitsuId,
    readAnimeSiteIds,
  };
}

export function createAnimeSiteIdReaders({
  animeLists,
  readKitsuAnidbId,
  readKitsuAnilistId,
}) {
  return {
    readAnidbId: kitsuId =>
      animeLists.readAnimeSiteIds(kitsuId)?.anidbId ??
      readKitsuAnidbId(kitsuId),
    readAnilistId: kitsuId =>
      animeLists.readAnimeSiteIds(kitsuId)?.anilistId ??
      readKitsuAnilistId(kitsuId),
  };
}

export const animeLists = createAnimeLists();

export const {readAnidbId, readAnilistId} = createAnimeSiteIdReaders({
  animeLists,
  readKitsuAnidbId,
  readKitsuAnilistId,
});
