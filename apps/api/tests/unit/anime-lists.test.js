import {StatusCodes} from 'http-status-codes';
import {describe, expect, it, vi} from 'vitest';
import {
  FRIBB_LIST_URL,
  KITSU_IMDB_LIST_URL,
  createAnimeLists,
  createAnimeSiteIdReaders,
} from '../../src/lib/video-catalog/anime-lists.js';
import {VideoIdKind} from '../../src/lib/video-catalog/parse-video-id.js';
import {SourceUnavailableError} from '../../src/lib/subtitle-sources/subtitle-source-errors.js';

const kitsuImdbList = [
  {kitsu_id: 13209, imdb_id: 'tt7441658', fromSeason: 1, fromEpisode: 1},
  {kitsu_id: 50024, imdb_id: 'tt7441658', fromSeason: 2, fromEpisode: 1},
  {kitsu_id: 12625, imdb_id: 'tt7441658', fromSeason: 0, fromEpisode: 1},
  {kitsu_id: 47442, imdb_id: 'tt7441658', fromSeason: 0, fromEpisode: 11},
  {kitsu_id: 44001, imdb_id: 'tt12299696', fromSeason: 1, fromEpisode: 1},
  {kitsu_id: 46001, imdb_id: 'tt12299696', fromSeason: 1, fromEpisode: 13},
  {kitsu_id: 2500, imdb_id: 'tt0816407', fromSeason: 2, fromEpisode: 1},
  {kitsu_id: 11614, imdb_id: 'tt5311514', title: 'Your Name.'},
  {kitsu_id: 'x', imdb_id: 'tt0000001', fromSeason: 1},
  {kitsu_id: 9001, imdb_id: 'nm0000001', fromSeason: 1},
];

const fribbList = [
  {
    type: 'TV',
    anidb_id: 19433,
    anilist_id: 195604,
    mal_id: 61967,
    kitsu_id: 50024,
    imdb_id: ['tt7441658'],
    season: {tvdb: 2, tmdb: 2},
  },
  {
    type: 'TV',
    anidb_id: 6235,
    anilist_id: 4382,
    mal_id: 4382,
    kitsu_id: 2500,
    imdb_id: ['tt0816407'],
    season: {tvdb: 1},
  },
  {
    type: 'TV',
    anidb_id: 18001,
    anilist_id: 170001,
    mal_id: 55001,
    kitsu_id: 48001,
    imdb_id: 'tt9900077',
    season: {tvdb: 3},
    episode_offset: {tvdb: 12},
  },
  {
    type: 'TV',
    anidb_id: 18002,
    anilist_id: 170002,
    mal_id: 55002,
    kitsu_id: 48002,
    imdb_id: ['tt9900077'],
    season: {tvdb: 3},
  },
  {
    type: 'MOVIE',
    anidb_id: 11829,
    anilist_id: 21519,
    mal_id: 32281,
    kitsu_id: 11614,
    imdb_id: ['tt5311514'],
  },
  {type: 'TV', anidb_id: 99001, imdb_id: ['tt9900099'], season: {tvdb: 1}},
];

function toJsonResponse(body, etag) {
  return {
    status: StatusCodes.OK,
    headers: {'content-type': 'text/plain; charset=utf-8', etag},
    body,
  };
}

function createListSite({
  kitsuBody = kitsuImdbList,
  fribbBody = fribbList,
} = {}) {
  const lists = {
    [KITSU_IMDB_LIST_URL]: {body: kitsuBody, etag: '"kitsu-1"'},
    [FRIBB_LIST_URL]: {body: fribbBody, etag: '"fribb-1"'},
  };
  const requestRemoteResource = vi.fn(async ({url, headers = {}}) => {
    const list = lists[url];
    if (list.error) {
      throw list.error;
    }
    if (list.status) {
      return {status: list.status, headers: {}, body: null};
    }
    if (headers['If-None-Match'] === list.etag) {
      return {status: StatusCodes.NOT_MODIFIED, headers: {}, body: null};
    }
    return toJsonResponse(list.body, list.etag);
  });
  return {lists, requestRemoteResource};
}

function createLoggerSpy() {
  return {info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn()};
}

async function loadAnimeLists(listSite = createListSite()) {
  const logger = createLoggerSpy();
  const animeLists = createAnimeLists({
    requestRemoteResource: listSite.requestRemoteResource,
    logger,
  });
  await animeLists.refreshAnimeLists();
  return {animeLists, logger, ...listSite};
}

describe('the anime lists on an IMDb episode', () => {
  it('finds the kitsu entry the kitsu list starts at the season and episode', async () => {
    const {animeLists} = await loadAnimeLists();

    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt7441658',
        catalogSeason: 2,
        catalogEpisode: 1,
      }),
    ).toEqual({kitsuId: '50024', kitsuEpisode: 1});
    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt7441658',
        catalogSeason: 1,
        catalogEpisode: 170,
      }),
    ).toEqual({kitsuId: '13209', kitsuEpisode: 170});
  });

  it('counts the kitsu episode from where a split season starts', async () => {
    const {animeLists} = await loadAnimeLists();
    const findEpisode = catalogEpisode =>
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt12299696',
        catalogSeason: 1,
        catalogEpisode,
      });

    expect(findEpisode(12)).toEqual({kitsuId: '44001', kitsuEpisode: 12});
    expect(findEpisode(13)).toEqual({kitsuId: '46001', kitsuEpisode: 1});
    expect(findEpisode(20)).toEqual({kitsuId: '46001', kitsuEpisode: 8});
  });

  it('places a special by where its kitsu entry starts in season zero', async () => {
    const {animeLists} = await loadAnimeLists();

    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt7441658',
        catalogSeason: 0,
        catalogEpisode: 12,
      }),
    ).toEqual({kitsuId: '47442', kitsuEpisode: 2});
  });

  it('keeps the kitsu list season over a Fribb season that disagrees', async () => {
    const {animeLists} = await loadAnimeLists();

    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt0816407',
        catalogSeason: 2,
        catalogEpisode: 3,
      }),
    ).toEqual({kitsuId: '2500', kitsuEpisode: 3});
    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt0816407',
        catalogSeason: 1,
        catalogEpisode: 3,
      }),
    ).toBeNull();
  });

  it('falls back to the Fribb season and offset for a season the kitsu list lacks', async () => {
    const {animeLists} = await loadAnimeLists();
    const findEpisode = catalogEpisode =>
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt9900077',
        catalogSeason: 3,
        catalogEpisode,
      });

    expect(findEpisode(5)).toEqual({kitsuId: '48002', kitsuEpisode: 5});
    expect(findEpisode(13)).toEqual({kitsuId: '48001', kitsuEpisode: 1});
  });

  it('settles a Fribb season tie on the TV entry and leaves a tie without one unmapped', async () => {
    const tiedEntries = [
      {type: 'ONA', kitsu_id: 6846, imdb_id: ['tt0288988'], season: {tvdb: 1}},
      {type: 'TV', kitsu_id: 1838, imdb_id: ['tt0288988'], season: {tvdb: 1}},
      {type: 'OVA', kitsu_id: 7001, imdb_id: ['tt0288988'], season: {tvdb: 0}},
      {type: 'OVA', kitsu_id: 7002, imdb_id: ['tt0288988'], season: {tvdb: 0}},
      {type: 'OVA', kitsu_id: 7003, imdb_id: ['tt0288988'], season: {tvdb: 2}},
    ];
    const {animeLists} = await loadAnimeLists(
      createListSite({fribbBody: [...fribbList, ...tiedEntries]}),
    );
    const findEpisode = catalogSeason =>
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt0288988',
        catalogSeason,
        catalogEpisode: 2,
      });

    expect(findEpisode(1)).toEqual({kitsuId: '1838', kitsuEpisode: 2});
    expect(findEpisode(0)).toBeNull();
    expect(findEpisode(2)).toEqual({kitsuId: '7003', kitsuEpisode: 2});
  });

  it('answers null for an IMDb id no list knows and for a Fribb entry without a kitsu id', async () => {
    const {animeLists} = await loadAnimeLists();

    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt0903747',
        catalogSeason: 1,
        catalogEpisode: 1,
      }),
    ).toBeNull();
    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt9900099',
        catalogSeason: 1,
        catalogEpisode: 1,
      }),
    ).toBeNull();
  });

  it('skips a kitsu list row without a numeric kitsu id or an IMDb id', async () => {
    const {animeLists} = await loadAnimeLists();

    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt0000001',
        catalogSeason: 1,
        catalogEpisode: 1,
      }),
    ).toBeNull();
  });

  it('maps an anime movie to its kitsu entry without an episode', async () => {
    const {animeLists} = await loadAnimeLists();

    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt5311514',
        catalogSeason: null,
        catalogEpisode: null,
      }),
    ).toEqual({kitsuId: '11614', kitsuEpisode: null});
  });

  it('maps an anime movie the kitsu list lacks through its Fribb movie entry', async () => {
    const {animeLists} = await loadAnimeLists(
      createListSite({kitsuBody: kitsuImdbList.slice(0, 1)}),
    );

    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt5311514',
        catalogSeason: null,
        catalogEpisode: null,
      }),
    ).toEqual({kitsuId: '11614', kitsuEpisode: null});
  });

  it('answers null for a season without an episode', async () => {
    const {animeLists} = await loadAnimeLists();

    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt7441658',
        catalogSeason: 2,
        catalogEpisode: null,
      }),
    ).toBeNull();
  });

  it('knows no anime before the lists load', () => {
    const animeLists = createAnimeLists({
      requestRemoteResource: createListSite().requestRemoteResource,
      logger: createLoggerSpy(),
    });

    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt7441658',
        catalogSeason: 2,
        catalogEpisode: 1,
      }),
    ).toBeNull();
  });
});

describe('the anime lists on an anime site id', () => {
  it('finds the kitsu id of a MyAnimeList, AniList or AniDB id', async () => {
    const {animeLists} = await loadAnimeLists();

    expect(
      animeLists.findAnimeKitsuId({
        videoIdKind: VideoIdKind.MAL,
        animeSiteId: '61967',
      }),
    ).toBe('50024');
    expect(
      animeLists.findAnimeKitsuId({
        videoIdKind: VideoIdKind.ANILIST,
        animeSiteId: '195604',
      }),
    ).toBe('50024');
    expect(
      animeLists.findAnimeKitsuId({
        videoIdKind: VideoIdKind.ANIDB,
        animeSiteId: '19433',
      }),
    ).toBe('50024');
    expect(
      animeLists.findAnimeKitsuId({
        videoIdKind: VideoIdKind.ANIDB,
        animeSiteId: '99001',
      }),
    ).toBeNull();
  });

  it('reads the AniDB and AniList ids of a kitsu id', async () => {
    const {animeLists} = await loadAnimeLists();

    expect(animeLists.readAnimeSiteIds('50024')).toEqual({
      anidbId: '19433',
      anilistId: 195604,
    });
    expect(animeLists.readAnimeSiteIds('13209')).toBeNull();
  });
});

describe('the anime site id readers', () => {
  it('read the AniDB and AniList ids from the anime lists before asking Kitsu', async () => {
    const {animeLists} = await loadAnimeLists();
    const readKitsuAnidbId = vi.fn(async () => '7000');
    const readKitsuAnilistId = vi.fn(async () => 7000);
    const {readAnidbId, readAnilistId} = createAnimeSiteIdReaders({
      animeLists,
      readKitsuAnidbId,
      readKitsuAnilistId,
    });

    expect(await readAnidbId('50024')).toBe('19433');
    expect(await readAnilistId('50024')).toBe(195604);
    expect(readKitsuAnidbId).not.toHaveBeenCalled();
    expect(readKitsuAnilistId).not.toHaveBeenCalled();
    expect(await readAnidbId('13209')).toBe('7000');
    expect(await readAnilistId('13209')).toBe(7000);
    expect(readKitsuAnidbId).toHaveBeenCalledWith('13209');
    expect(readKitsuAnilistId).toHaveBeenCalledWith('13209');
  });
});

describe('the anime lists refresh', () => {
  it('asks each list again with the ETag it last saw and keeps the lists on a 304', async () => {
    const {animeLists, requestRemoteResource} = await loadAnimeLists();
    requestRemoteResource.mockClear();

    await animeLists.refreshAnimeLists();

    const sentTags = Object.fromEntries(
      requestRemoteResource.mock.calls.map(([{url, headers}]) => [
        url,
        headers['If-None-Match'],
      ]),
    );
    expect(sentTags).toEqual({
      [KITSU_IMDB_LIST_URL]: '"kitsu-1"',
      [FRIBB_LIST_URL]: '"fribb-1"',
    });
    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt7441658',
        catalogSeason: 2,
        catalogEpisode: 1,
      }),
    ).toEqual({kitsuId: '50024', kitsuEpisode: 1});
  });

  it('takes a changed list in place of the old one', async () => {
    const listSite = createListSite();
    const {animeLists, lists} = await loadAnimeLists(listSite);
    lists[KITSU_IMDB_LIST_URL] = {
      body: [
        ...kitsuImdbList,
        {kitsu_id: 51001, imdb_id: 'tt9911111', fromSeason: 1},
      ],
      etag: '"kitsu-2"',
    };

    await animeLists.refreshAnimeLists();

    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt9911111',
        catalogSeason: 1,
        catalogEpisode: 4,
      }),
    ).toEqual({kitsuId: '51001', kitsuEpisode: 4});
  });

  it('keeps the lists in use when a refresh fails or answers another shape', async () => {
    const {animeLists, lists, logger} = await loadAnimeLists();
    lists[KITSU_IMDB_LIST_URL] = {
      error: new SourceUnavailableError({
        subtitleSource: 'anime-lists',
        cause: new Error('Status 500.'),
      }),
    };
    lists[FRIBB_LIST_URL] = {body: {entries: []}, etag: '"fribb-2"'};

    await animeLists.refreshAnimeLists();

    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt7441658',
        catalogSeason: 2,
        catalogEpisode: 1,
      }),
    ).toEqual({kitsuId: '50024', kitsuEpisode: 1});
    expect(animeLists.readAnimeSiteIds('50024')).toEqual({
      anidbId: '19433',
      anilistId: 195604,
    });
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });

  it('reads a kitsu list keyed by row as well as a row list', async () => {
    const {animeLists} = await loadAnimeLists(
      createListSite({kitsuBody: Object.fromEntries(kitsuImdbList.entries())}),
    );

    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt7441658',
        catalogSeason: 2,
        catalogEpisode: 1,
      }),
    ).toEqual({kitsuId: '50024', kitsuEpisode: 1});
  });

  it('keeps the lists in use when a list is missing or comes back as text', async () => {
    const listSite = createListSite();
    const {animeLists, logger} = await loadAnimeLists(listSite);
    listSite.lists[KITSU_IMDB_LIST_URL] = {body: 'moved', etag: '"kitsu-2"'};
    listSite.lists[FRIBB_LIST_URL] = {status: StatusCodes.NOT_FOUND};

    await animeLists.refreshAnimeLists();

    expect(
      animeLists.findImdbAnimeVideo({
        imdbId: 'tt12299696',
        catalogSeason: 1,
        catalogEpisode: 13,
      }),
    ).toEqual({kitsuId: '46001', kitsuEpisode: 1});
    expect(logger.warn).toHaveBeenCalledTimes(2);
  });

  it('refuses a list that shrinks below half of the one in use', async () => {
    const {animeLists, lists} = await loadAnimeLists();
    lists[FRIBB_LIST_URL] = {body: fribbList.slice(0, 1), etag: '"fribb-2"'};

    await animeLists.refreshAnimeLists();

    expect(
      animeLists.findAnimeKitsuId({
        videoIdKind: VideoIdKind.MAL,
        animeSiteId: '32281',
      }),
    ).toBe('11614');
  });
});
