import {setImmediate as yieldToEventLoop} from 'node:timers/promises';
import {strToU8} from 'fflate';
import {afterEach, beforeEach, describe, expect, it, vi} from 'vitest';
import {StatusCodes} from 'http-status-codes';
import {
  CredentialKind,
  CredentialStatus,
} from '@repo/shared/constants/credential.js';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {SubtitleFileOrigin} from '../../src/db/models/subtitle-file.js';
import {Subtitle} from '../../src/db/models/subtitle.js';
import {UserConfig} from '../../src/db/models/user-config.js';
import {computeUrlCode} from '../../src/lib/stremio-row/url-code.js';
import {
  drainBackgroundQueues,
  runBackgroundJob,
} from '../../src/lib/subtitle-background/background-queues.js';
import {SUBTITLE_SYNC_HELPER_DOWNLOAD_MAX} from '../../src/lib/subtitle-background/sync-helper-search.js';
import {createSubtitleSourceRegistry} from '../../src/lib/subtitle-sources/subtitle-source-clients.js';
import {SubtitleSourceBudgetScope} from '../../src/lib/subtitle-sources/subtitle-source-contract.js';
import {persistSearchHits} from '../../src/lib/subtitle-store/persist-search-hits.js';
import {storeSubtitleFile} from '../../src/lib/subtitle-store/store-subtitle-file.js';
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
const SYNC_URL_PATTERN =
  /\/subtitle-sync-files\/[^/]+\/([\da-f]{64})\/([\da-f]{64})\.(?:srt|ass)$/;
const ENGLISH_LINES = [
  'I have to get home early tonight',
  'My mother must have made dinner already',
  'We should not be late for the meeting tomorrow',
  'Please do not forget to close the door',
  'The weather looks quite cold today',
  'The children are playing in the garden',
  'I left the book on top of the table',
  'I have never seen this road before',
  'The phone battery is almost empty',
  'Would you like to have a coffee with me',
  'The city lights can be seen from far away',
  'Do not say you are cold, put on your coat',
];

const REFERENCE_CUES = buildDialogueTrack();

const ENGLISH_REFERENCE_SRT = toTrackSrt(
  REFERENCE_CUES.map((cue, cueIndex) => ({
    ...cue,
    text: `${ENGLISH_LINES[cueIndex % ENGLISH_LINES.length]} ${cueIndex + 1}.`,
  })),
);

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
  await drainBackgroundQueues();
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
  await yieldToEventLoop();
  await drainBackgroundQueues();
  return response.json().subtitles;
}

function makeHit(overrides = {}) {
  return makeSubtitleSourceHit({releaseNames: [MOVIE_RELEASE], ...overrides});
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

function readSyncRow({url}) {
  const [, urlCode, referenceUrlCode] = url.match(SYNC_URL_PATTERN) ?? [];
  return urlCode ? {urlCode, referenceUrlCode} : null;
}

async function storeReferenceSubtitle(hit, fileText) {
  await persistSearchHits({videoId: MOVIE_ID, searchHits: [hit]});
  const subtitle = await Subtitle.findOne({
    attributes: ['id', 'urlCode'],
    where: {urlCode: computeUrlCode({...hit, archiveEntryPath: ''})},
  });
  await storeSubtitleFile({
    subtitleId: subtitle.id,
    fileBytes: strToU8(fileText),
    fileNameHint: 'subtitle.srt',
    fileOrigin: SubtitleFileOrigin.DIRECT,
    expectedLanguageCode: hit.languageCode,
    fallbackFrameRate: null,
  });
  return subtitle;
}

describe('the sync helper language search', () => {
  it('searches every eligible source once for the helper language alone, never OpenSubtitles', async () => {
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

  it('does not search when the list already has a reference', async () => {
    const userConfig = await createHelperUserConfig();
    await storeReferenceSubtitle(
      makeHit({languageCode: HELPER_LANGUAGE}),
      ENGLISH_REFERENCE_SRT,
    );
    answerSearchesByLanguage(thesubtitledbClient, {
      tur: [makeHit({releaseNames: [OTHER_RELEASE]})],
    });

    const subtitles = await getSubtitleList({userConfig});

    expect(subtitles.map(readSyncRow).filter(Boolean)).toHaveLength(1);
    expect(listHelperSearchSources()).toEqual([]);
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
    await getSubtitleList({userConfig: threeCallConfig});

    expect(singleCallSources).toContain(SubtitleSource.WYZIE);
    expect(wyzieClient.countSearchCalls).toHaveBeenCalledWith(
      expect.objectContaining({languageCodes: [HELPER_LANGUAGE]}),
    );
    expect(listHelperSearchSources()).not.toContain(SubtitleSource.WYZIE);
  });

  it('starts no second search for the same play within the search cache window, even once the search cache is gone', async () => {
    const userConfig = await createHelperUserConfig();

    await getSubtitleList({userConfig});
    const firstSources = listHelperSearchSources();
    for (const client of fixtureClients) {
      client.searchSubtitles.mockClear();
    }
    await redis.del(await redis.keys('subtitle-search-cache:v1:*'));
    await getSubtitleList({userConfig});

    expect(firstSources).not.toEqual([]);
    expect(listHelperSearchSources()).toEqual([]);
  });

  it('does not search once sync turns off before its job runs', async () => {
    const userConfig = await createHelperUserConfig();
    const {promise: gate, resolve: openGate} = Promise.withResolvers();
    for (const {subtitleSource} of helperSearchedClients) {
      void runBackgroundJob({subtitleSource, runJob: () => gate});
    }

    const response = await requestAddonPath(
      toListPath({userConfig, videoFilename: STREAM_FILENAME}),
    );
    await UserConfig.update(
      {isSubtitleSyncEnabled: false},
      {where: {id: userConfig.id}, individualHooks: true},
    );
    openGate();
    await yieldToEventLoop();
    await drainBackgroundQueues();

    expect(response.statusCode).toBe(StatusCodes.OK);
    expect(listHelperSearchSources()).toEqual([]);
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

describe('the exact-name downloads of the sync helper search', () => {
  it('downloads only the hits whose release name matches the play, in any language', async () => {
    const userConfig = await createHelperUserConfig();
    const matchingHelperHit = makeHit({languageCode: HELPER_LANGUAGE});
    const otherHelperHit = makeHit({
      languageCode: HELPER_LANGUAGE,
      releaseNames: [OTHER_RELEASE],
    });
    const matchingFrenchHit = makeHit({languageCode: 'fre'});
    await persistSearchHits({
      videoId: MOVIE_ID,
      searchHits: [matchingFrenchHit],
    });
    answerSearchesByLanguage(thesubtitledbClient, {
      [HELPER_LANGUAGE]: [matchingHelperHit, otherHelperHit],
    });

    await getSubtitleList({userConfig});

    expect(listDownloadedSiteFileIds(thesubtitledbClient).toSorted()).toEqual(
      [matchingHelperHit.siteFileId, matchingFrenchHit.siteFileId].toSorted(),
    );
  });

  it(`downloads at most ${SUBTITLE_SYNC_HELPER_DOWNLOAD_MAX} exact-name matches for a play`, async () => {
    const userConfig = await createHelperUserConfig();
    answerSearchesByLanguage(yifyClient, {
      [HELPER_LANGUAGE]: Array.from(
        {length: SUBTITLE_SYNC_HELPER_DOWNLOAD_MAX + 2},
        () =>
          makeHit({
            subtitleSource: SubtitleSource.YIFY,
            languageCode: HELPER_LANGUAGE,
          }),
      ),
    });

    await getSubtitleList({userConfig});

    expect(yifyClient.downloadSubtitle).toHaveBeenCalledTimes(
      SUBTITLE_SYNC_HELPER_DOWNLOAD_MAX,
    );
  });

  it('times the next list against the downloaded match and never lists a helper-language row', async () => {
    const userConfig = await createHelperUserConfig();
    const referenceHit = makeHit({languageCode: HELPER_LANGUAGE});
    const otherHelperHit = makeHit({
      languageCode: HELPER_LANGUAGE,
      releaseNames: [OTHER_RELEASE],
    });
    const userHits = [
      makeHit({releaseNames: [OTHER_RELEASE], siteDownloadCount: 900}),
      makeHit({releaseNames: [OTHER_RELEASE], siteDownloadCount: 800}),
    ];
    const familyHit = makeHit({
      releaseNames: [OTHER_RELEASE],
      siteDownloadCount: 1000,
    });
    answerSearchesByLanguage(thesubtitledbClient, {
      tur: [familyHit, ...userHits],
      [HELPER_LANGUAGE]: [referenceHit, otherHelperHit],
    });
    const fileTextBySiteFileId = new Map([
      [referenceHit.siteFileId, ENGLISH_REFERENCE_SRT],
      [familyHit.siteFileId, toTrackSrt(REFERENCE_CUES)],
    ]);
    thesubtitledbClient.downloadSubtitle.mockImplementation(async subtitleRef =>
      toDownload(
        fileTextBySiteFileId.get(subtitleRef.siteFileId) ?? nextTrackSrt(),
      ),
    );
    const referenceUrlCode = computeUrlCode({
      ...referenceHit,
      archiveEntryPath: '',
    });

    const firstSubtitles = await getSubtitleList({userConfig});
    const nextSubtitles = await getSubtitleList({userConfig});

    expect(firstSubtitles.map(readSyncRow).filter(Boolean)).toEqual([]);
    expect(nextSubtitles.map(readSyncRow).filter(Boolean)).toEqual(
      userHits.map(hit => ({
        urlCode: computeUrlCode({...hit, archiveEntryPath: ''}),
        referenceUrlCode,
      })),
    );
    expect(
      [...firstSubtitles, ...nextSubtitles].map(({lang}) => lang),
    ).not.toContain(HELPER_LANGUAGE);
  });
});
