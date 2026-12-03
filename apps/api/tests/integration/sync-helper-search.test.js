import {
  setTimeout as delay,
  setImmediate as yieldToEventLoop,
} from 'node:timers/promises';
import {strToU8} from 'fflate';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {StatusCodes} from 'http-status-codes';
import {
  CredentialKind,
  CredentialStatus,
} from '@repo/shared/constants/credential.js';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {config} from '../../src/config/index.js';
import {SubtitleVideoCandidate} from '../../src/db/models/subtitle-video-candidate.js';
import {Subtitle} from '../../src/db/models/subtitle.js';
import {computeUrlCode} from '../../src/lib/stremio-row/url-code.js';
import {drainBackgroundQueues} from '../../src/lib/subtitle-background/background-queues.js';
import {drainPendingSearches} from '../../src/lib/subtitle-search/search-subtitle-source.js';
import {createSubtitleSourceRegistry} from '../../src/lib/subtitle-sources/subtitle-source-clients.js';
import {SubtitleSourceBudgetScope} from '../../src/lib/subtitle-sources/subtitle-source-contract.js';
import {redis} from '../../src/redis/index.js';
import {
  createStubVideoCatalog,
  requestAddonPath,
  toInstallParams,
  toInstallPath,
} from '../helpers/addon-requests.js';
import {setTestAppOptions} from '../helpers/app.js';
import {createUserConfig} from '../helpers/factories.js';
import {createFixtureSubtitleSourceClient} from '../helpers/fixture-subtitle-source.js';
import {makeSubtitleSourceHit} from '../helpers/subtitle-source-factories.js';
import {
  buildDialogueTrack,
  delayCues,
  toTrackSrt,
} from '../helpers/sync-tracks.js';
import {makeSwitchStatesOnly} from '../helpers/user-config-factories.js';

const MOVIE_ID = 'tt0133093';
const VIDEO_HASH = '8e245d9679d31e12';
const MOVIE_RELEASE = 'The.Matrix.1999.1080p.BluRay.x264-AAA';
const OTHER_RELEASE = 'The.Matrix.1999.720p.WEB-DL.x264-BBB';
const STREAM_FILENAME = `${MOVIE_RELEASE}.mkv`;
const HELPER_LANGUAGE = 'eng';

const REFERENCE_CUES = buildDialogueTrack();

const thesubtitledbClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.THESUBTITLEDB,
});

const yifyClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.YIFY,
  downloadBudgets: [
    {
      budgetScope: SubtitleSourceBudgetScope.SUBTITLE_SOURCE,
      windowMs: 60000,
      requestMax: 100,
    },
  ],
});

const subdlClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.SUBDL,
  credentialKinds: [CredentialKind.API_KEY],
  canSearchWithoutCredential: vi.fn(() => false),
  canDownloadWithoutCredential: vi.fn(() => false),
});

const opensubtitlesClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.OPENSUBTITLES,
  credentialKinds: [CredentialKind.ACCOUNT, CredentialKind.API_KEY],
});

const wyzieClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.WYZIE,
  credentialKinds: [CredentialKind.API_KEY],
  canSearchWithoutCredential: vi.fn(() => false),
  canDownloadWithoutCredential: vi.fn(() => false),
  readQuota: vi.fn(),
  countSearchCalls: vi.fn(),
});

const communityClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.STREMIO_COMMUNITY_SUBTITLES,
  credentialKinds: [CredentialKind.ACCESS_TOKEN],
  isSearchCredentialScoped: true,
  canSearchWithoutCredential: vi.fn(() => false),
  canDownloadWithoutCredential: vi.fn(() => false),
});

const fixtureClients = [
  thesubtitledbClient,
  yifyClient,
  subdlClient,
  wyzieClient,
  communityClient,
  opensubtitlesClient,
];

const helperSearchedClients = [thesubtitledbClient, yifyClient];

setTestAppOptions({
  subtitleSourceRegistry: createSubtitleSourceRegistry(fixtureClients),
  videoCatalog: createStubVideoCatalog(),
});

let fileDelayIndex = 0;

beforeEach(() => {
  for (const client of fixtureClients) {
    client.searchSubtitles.mockReset().mockResolvedValue([]);
    client.downloadSubtitle
      .mockReset()
      .mockImplementation(async () => toDownload(nextTrackSrt()));
  }
  wyzieClient.readQuota.mockReset();
  wyzieClient.countSearchCalls.mockReset().mockReturnValue(1);
});

afterEach(async () => {
  await drainListWork();
  vi.restoreAllMocks();
});

function nextTrackSrt() {
  fileDelayIndex += 1;
  return toTrackSrt(delayCues(REFERENCE_CUES, fileDelayIndex * 1300));
}

function toDownload(fileText) {
  return {
    fileBytes: strToU8(fileText),
    fileNameHint: 'subtitle.srt',
    extractedEntryPath: null,
  };
}

async function createHelperUserConfig(values = {}) {
  const {userConfig} = await createUserConfig({
    languageCodes: ['tur'],
    subtitleSyncHelperLanguage: HELPER_LANGUAGE,
    subtitleSourceSwitchStates: makeSwitchStatesOnly(
      fixtureClients.map(({subtitleSource}) => subtitleSource),
    ),
    ...values,
  });
  return userConfig;
}

function toListPath({userConfig, videoHash, videoFilename}) {
  const videoPath = `${toInstallPath(toInstallParams(userConfig))}/subtitles/movie/${MOVIE_ID}`;
  const listExtra = new URLSearchParams({
    ...(videoHash && {videoHash}),
    ...(videoFilename && {filename: videoFilename}),
  }).toString();
  return listExtra ? `${videoPath}/${listExtra}.json` : `${videoPath}.json`;
}

async function getSubtitleList({
  userConfig,
  videoHash = null,
  videoFilename = STREAM_FILENAME,
}) {
  const response = await requestAddonPath(
    toListPath({userConfig, videoHash, videoFilename}),
  );
  expect(response.statusCode).toBe(StatusCodes.OK);
  return response.json().subtitles;
}

async function drainListWork() {
  await yieldToEventLoop();
  await Promise.all([drainPendingSearches(), drainBackgroundQueues()]);
}

function makeHit(overrides = {}) {
  return makeSubtitleSourceHit({releaseNames: [MOVIE_RELEASE], ...overrides});
}

async function readLinkedUrlCodes() {
  const linkedSubtitleIds = (
    await SubtitleVideoCandidate.findAll({
      attributes: ['subtitleId'],
      where: {videoId: MOVIE_ID},
      raw: true,
    })
  ).map(({subtitleId}) => subtitleId);
  const linkedSubtitles = await Subtitle.findAll({
    attributes: ['urlCode'],
    where: {id: linkedSubtitleIds},
    raw: true,
  });
  return linkedSubtitles.map(({urlCode}) => urlCode);
}

function listHelperSearchSources() {
  return fixtureClients.flatMap(client =>
    client.searchSubtitles.mock.calls
      .filter(
        ([searchQuery]) => searchQuery.languageCodes.join() === HELPER_LANGUAGE,
      )
      .map(() => client.subtitleSource),
  );
}

function listDownloadedSiteFileIds(client) {
  return client.downloadSubtitle.mock.calls.map(
    ([subtitleRef]) => subtitleRef.siteFileId,
  );
}

function answerSearchesByLanguage(client, hitsByLanguage) {
  client.searchSubtitles.mockImplementation(async searchQuery =>
    searchQuery.languageCodes.flatMap(
      languageCode => hitsByLanguage[languageCode] ?? [],
    ),
  );
}

function toHitUrlCode(hit) {
  return computeUrlCode({...hit, archiveEntryPath: ''});
}

function readRowUrlCode({url}) {
  const [, rowUrlCode] = new URL(url).pathname.match(
    new RegExp(`/subtitle(?:-sync)?-files/${MOVIE_ID}/([^/.]+)`, 'u'),
  );
  return rowUrlCode;
}

describe('the sync helper language search', () => {
  it('searches every eligible source once for the helper language alone inside the first list, never OpenSubtitles', async () => {
    const userConfig = await createHelperUserConfig();

    await getSubtitleList({userConfig});

    expect(listHelperSearchSources().toSorted()).toEqual(
      helperSearchedClients
        .map(({subtitleSource}) => subtitleSource)
        .toSorted(),
    );
  });

  it('searches with only a video hash', async () => {
    const userConfig = await createHelperUserConfig();

    await getSubtitleList({
      userConfig,
      videoHash: VIDEO_HASH,
      videoFilename: null,
    });

    expect(listHelperSearchSources().toSorted()).toEqual(
      helperSearchedClients
        .map(({subtitleSource}) => subtitleSource)
        .toSorted(),
    );
  });

  it.each([
    ['sync is off', {isSubtitleSyncEnabled: false}, {}],
    ['the helper language is off', {subtitleSyncHelperLanguage: null}, {}],
    [
      'the helper language is one of the user languages',
      {languageCodes: ['tur', HELPER_LANGUAGE]},
      {},
    ],
    [
      'the play has neither a hash nor a release name key',
      {},
      {videoFilename: null},
    ],
    [
      'the play has only a meaningless filename',
      {},
      {videoFilename: 'video.mp4'},
    ],
  ])('does not search when %s', async (_, configValues, listOptions) => {
    const userConfig = await createHelperUserConfig(configValues);

    await getSubtitleList({userConfig, ...listOptions});

    expect(listHelperSearchSources()).toEqual([]);
  });

  it('stores and links its hits in the first list, and never lists them', async () => {
    const userConfig = await createHelperUserConfig();
    const helperHit = makeHit({languageCode: HELPER_LANGUAGE});
    const userHit = makeHit({releaseNames: [OTHER_RELEASE]});
    answerSearchesByLanguage(thesubtitledbClient, {
      tur: [userHit],
      [HELPER_LANGUAGE]: [helperHit],
    });

    const subtitles = await getSubtitleList({userConfig});

    expect(await readLinkedUrlCodes()).toEqual(
      expect.arrayContaining([toHitUrlCode(helperHit), toHitUrlCode(userHit)]),
    );
    expect(subtitles.map(({lang}) => lang)).not.toContain(HELPER_LANGUAGE);
    expect(subtitles.map(readRowUrlCode)).toContain(toHitUrlCode(userHit));
    expect(subtitles.map(readRowUrlCode)).not.toContain(
      toHitUrlCode(helperHit),
    );
    expect(
      subtitles.filter(({url}) => url.includes('/subtitle-sync-files/')),
    ).toEqual([
      expect.objectContaining({
        url: expect.stringContaining(`/${toHitUrlCode(helperHit)}.srt`),
      }),
    ]);
  });

  it('skips a source whose user key waits on its switch, and searches it with the switch on', async () => {
    const credentials = [
      {
        subtitleSource: SubtitleSource.SUBDL,
        credentialKind: CredentialKind.API_KEY,
        credentialSecret: {apiKey: 'subdl-key'},
      },
    ];
    const [switchOffConfig, switchOnConfig] = await Promise.all([
      createHelperUserConfig({credentials}),
      createHelperUserConfig({
        credentials,
        listImprovementSwitchStates: {[SubtitleSource.SUBDL]: true},
      }),
    ]);

    await getSubtitleList({userConfig: switchOffConfig});
    const switchOffSources = listHelperSearchSources();
    subdlClient.searchSubtitles.mockClear();
    await getSubtitleList({userConfig: switchOnConfig});

    expect(switchOffSources).not.toContain(SubtitleSource.SUBDL);
    expect(subdlClient.searchSubtitles).toHaveBeenCalledWith(
      expect.objectContaining({languageCodes: [HELPER_LANGUAGE]}),
      expect.objectContaining({apiKey: 'subdl-key'}),
    );
  });

  it('skips a source whose user key is past its background quota share, and searches it within the share', async () => {
    const credentials = [
      {
        subtitleSource: SubtitleSource.WYZIE,
        credentialKind: CredentialKind.API_KEY,
        credentialSecret: {apiKey: 'wyzie-key'},
      },
    ];
    const [spentConfig, freshConfig] = await Promise.all([
      createHelperUserConfig({credentials}),
      createHelperUserConfig({credentials}),
    ]);
    wyzieClient.readQuota.mockResolvedValue({
      credentialStatus: CredentialStatus.VALID,
      quotaRemainingCount: 100,
      quotaAllowedCount: 1000,
      quotaResetAt: null,
    });

    await getSubtitleList({userConfig: spentConfig});
    const spentSources = listHelperSearchSources();
    wyzieClient.searchSubtitles.mockClear();
    wyzieClient.readQuota.mockResolvedValue({
      credentialStatus: CredentialStatus.VALID,
      quotaRemainingCount: 1000,
      quotaAllowedCount: 1000,
      quotaResetAt: null,
    });
    await getSubtitleList({userConfig: freshConfig});

    expect(wyzieClient.readQuota).toHaveBeenCalled();
    expect(spentSources).not.toContain(SubtitleSource.WYZIE);
    expect(wyzieClient.searchSubtitles).toHaveBeenCalledWith(
      expect.objectContaining({languageCodes: [HELPER_LANGUAGE]}),
      expect.objectContaining({apiKey: 'wyzie-key'}),
    );
  });

  it('counts every search call of a source against its background quota share', async () => {
    const credentials = [
      {
        subtitleSource: SubtitleSource.WYZIE,
        credentialKind: CredentialKind.API_KEY,
        credentialSecret: {apiKey: 'wyzie-key'},
      },
    ];
    const [singleCallConfig, threeCallConfig] = await Promise.all([
      createHelperUserConfig({credentials}),
      createHelperUserConfig({credentials}),
    ]);
    wyzieClient.readQuota.mockResolvedValue({
      credentialStatus: CredentialStatus.VALID,
      quotaRemainingCount: 502,
      quotaAllowedCount: 1000,
      quotaResetAt: null,
    });

    await getSubtitleList({userConfig: singleCallConfig});
    const singleCallSources = listHelperSearchSources();
    wyzieClient.searchSubtitles.mockClear();
    wyzieClient.countSearchCalls.mockReturnValue(3);
    await redis.del(await redis.keys('subtitle-search-cache:v1:*'));
    await getSubtitleList({userConfig: threeCallConfig});

    expect(singleCallSources).toContain(SubtitleSource.WYZIE);
    expect(wyzieClient.countSearchCalls).toHaveBeenCalledWith(
      expect.objectContaining({languageCodes: [HELPER_LANGUAGE]}),
    );
    expect(listHelperSearchSources()).not.toContain(SubtitleSource.WYZIE);
  });

  it('waits for the helper search no longer than the search deadline, and stores a late hit for the next list', async () => {
    const userConfig = await createHelperUserConfig();
    const lateHelperHit = makeHit({
      subtitleSource: SubtitleSource.YIFY,
      languageCode: HELPER_LANGUAGE,
    });
    yifyClient.searchSubtitles.mockImplementation(async searchQuery => {
      if (searchQuery.languageCodes.join() !== HELPER_LANGUAGE) {
        return [];
      }
      await delay(config.subtitleSearchDeadline + 500);
      return [lateHelperHit];
    });
    const startedAt = Date.now();

    await getSubtitleList({userConfig});
    const listDurationMs = Date.now() - startedAt;
    const replyLinkedUrlCodes = await readLinkedUrlCodes();
    await drainPendingSearches();

    expect(listDurationMs).toBeLessThan(config.subtitleSearchDeadline + 500);
    expect(replyLinkedUrlCodes).not.toContain(toHitUrlCode(lateHelperHit));
    expect(await readLinkedUrlCodes()).toContain(toHitUrlCode(lateHelperHit));
  });

  it('schedules no background helper search, cooldown marker or exact-name download', async () => {
    const userConfig = await createHelperUserConfig();
    const helperHit = makeHit({languageCode: HELPER_LANGUAGE});
    answerSearchesByLanguage(thesubtitledbClient, {
      [HELPER_LANGUAGE]: [helperHit],
    });

    await getSubtitleList({userConfig});
    const replyHelperSources = listHelperSearchSources();
    await drainListWork();

    expect(listHelperSearchSources()).toEqual(replyHelperSources);
    expect(await redis.keys('sync-helper-search:*')).toEqual([]);
    expect(listDownloadedSiteFileIds(thesubtitledbClient)).not.toContain(
      helperHit.siteFileId,
    );
  });

  it('searches the helper language again once the search cache is gone', async () => {
    const userConfig = await createHelperUserConfig();

    await getSubtitleList({userConfig});
    await drainListWork();
    for (const client of fixtureClients) {
      client.searchSubtitles.mockClear();
    }
    await redis.del(await redis.keys('subtitle-search-cache:v1:*'));
    await getSubtitleList({userConfig});

    expect(listHelperSearchSources().toSorted()).toEqual(
      helperSearchedClients
        .map(({subtitleSource}) => subtitleSource)
        .toSorted(),
    );
  });

  it('never searches a credential-scoped source', async () => {
    const userConfig = await createHelperUserConfig({
      credentials: [
        {
          subtitleSource: SubtitleSource.STREMIO_COMMUNITY_SUBTITLES,
          credentialKind: CredentialKind.ACCESS_TOKEN,
          credentialSecret: {accessToken: 'community-token'},
        },
      ],
    });

    await getSubtitleList({userConfig});

    expect(communityClient.searchSubtitles).toHaveBeenCalled();
    expect(listHelperSearchSources()).not.toContain(
      SubtitleSource.STREMIO_COMMUNITY_SUBTITLES,
    );
  });
});
