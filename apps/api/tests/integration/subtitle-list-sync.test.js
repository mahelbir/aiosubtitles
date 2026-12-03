import {strToU8} from 'fflate';
import {Op} from 'sequelize';
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from 'vitest';
import {StatusCodes} from 'http-status-codes';
import {CredentialKind} from '@repo/shared/constants/credential.js';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {SubtitleFileExtension} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {COMPARISON_METHOD_VERSION} from '@repo/subtitle-core/timing/compare-cue-timings.js';
import {config} from '../../src/config/index.js';
import {SubtitleFileOrigin} from '../../src/db/models/subtitle-file.js';
import {SubtitleReferenceComparison} from '../../src/db/models/subtitle-reference-comparison.js';
import {SubtitleSyncMap} from '../../src/db/models/subtitle-sync-map.js';
import {Subtitle} from '../../src/db/models/subtitle.js';
import {computeUrlCode} from '../../src/lib/stremio-row/url-code.js';
import {drainBackgroundQueues} from '../../src/lib/subtitle-background/background-queues.js';
import {SubtitleAliasSource} from '../../src/lib/subtitle-sources/subtitle-alias-source.js';
import {createSubtitleSourceRegistry} from '../../src/lib/subtitle-sources/subtitle-source-clients.js';
import {SourceUnavailableError} from '../../src/lib/subtitle-sources/subtitle-source-errors.js';
import {persistSearchHits} from '../../src/lib/subtitle-store/persist-search-hits.js';
import {storeSubtitleFile} from '../../src/lib/subtitle-store/store-subtitle-file.js';
import {SubtitleSyncVerdict} from '../../src/lib/subtitle-sync/subtitle-sync-enums.js';
import {redis} from '../../src/redis/index.js';
import {
  createStubVideoCatalog,
  requestAddonPath,
  toInstallParams,
  toInstallPath,
} from '../helpers/addon-requests.js';
import {getTestAppBaseUrl, setTestAppOptions} from '../helpers/app.js';
import {createSubtitleSyncMap, createUserConfig} from '../helpers/factories.js';
import {createFixtureSubtitleSourceClient} from '../helpers/fixture-subtitle-source.js';
import {makeSubtitleSourceHit} from '../helpers/subtitle-source-factories.js';
import {
  buildDialogueTrack,
  delayCues,
  toTrackSrt,
} from '../helpers/sync-tracks.js';
import {makeSwitchStatesOnly} from '../helpers/user-config-factories.js';

const MOVIE_ID = 'tt0133093';
const EPISODE_ID = 'tt0944947:1:3';
const VIDEO_HASH = '8e245d9679d31e12';
const MOVIE_RELEASE = 'The.Matrix.1999.1080p.BluRay.x264-AAA';
const EPISODE_RELEASE = 'Show.S01E03.1080p.WEB-AAA';
const STATE_WORD_PATTERN = /^(Synced|Syncing|Unsynced) · /;
const SYNC_LOCK_PREFIX = 'subtitle-sync-lock:';
const LIST_DEADLINE_TOLERANCE_MS = 750;
const LIST_DEADLINE_READ_RESERVE_MAX_MS = 500;
const OPENSUBTITLES_ACCOUNT = {
  subtitleSource: SubtitleSource.OPENSUBTITLES,
  credentialKind: CredentialKind.ACCOUNT,
  credentialSecret: {username: 'list-user', password: 'list-pass'},
};
const SYNC_URL_PATTERN =
  /\/subtitle-sync-files\/([^/]+)\/([\da-f]{64})\/([\da-f]{64})\.(srt|ass)$/;
const FILE_URL_PATTERN = /\/subtitle-files\/[^/]+\/([\da-f]{64})\.(?:srt|ass)$/;
const DELAY_STEP_MS = 1300;
const AI_TRANSLATION_SITE_FILE_ID = 'ai:tt0133093:en';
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

const opensubtitlesClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.OPENSUBTITLES,
  credentialKinds: [CredentialKind.ACCOUNT, CredentialKind.API_KEY],
  canDownloadWithoutCredential: vi.fn(() => false),
});

const yifyClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.YIFY,
});

const fixtureClients = [thesubtitledbClient, opensubtitlesClient, yifyClient];

setTestAppOptions({
  subtitleSourceRegistry: createSubtitleSourceRegistry(fixtureClients),
  videoCatalog: createStubVideoCatalog(),
});

beforeEach(() => {
  for (const client of fixtureClients) {
    client.searchSubtitles.mockReset().mockResolvedValue([]);
    client.downloadSubtitle
      .mockReset()
      .mockRejectedValue(
        new SourceUnavailableError({subtitleSource: client.subtitleSource}),
      );
  }
});

afterEach(() => {
  vi.restoreAllMocks();
});

let fileDelayIndex = 0;

function nextTrackSrt() {
  fileDelayIndex += 1;
  return toTrackSrt(delayCues(REFERENCE_CUES, fileDelayIndex * DELAY_STEP_MS));
}

async function createListUserConfig(values = {}) {
  const {userConfig} = await createUserConfig({
    subtitleSourceSwitchStates: makeSwitchStatesOnly(
      fixtureClients.map(({subtitleSource}) => subtitleSource),
    ),
    ...values,
  });
  return userConfig;
}

function makeHit(overrides = {}) {
  return makeSubtitleSourceHit({releaseNames: [MOVIE_RELEASE], ...overrides});
}

async function storeSubtitles(videoId, hitSpecs) {
  const searchHits = hitSpecs.map(({hit}) => hit);
  await persistSearchHits({videoId, searchHits});
  return Promise.all(
    hitSpecs.map(async ({hit, fileText = nextTrackSrt(), isStored = true}) => {
      const subtitle = await Subtitle.findOne({
        attributes: ['id', 'urlCode'],
        where: {urlCode: computeUrlCode({...hit, archiveEntryPath: ''})},
      });
      if (isStored) {
        await storeSubtitleFile({
          subtitleId: subtitle.id,
          fileBytes: strToU8(fileText),
          fileNameHint: 'subtitle.srt',
          fileOrigin: SubtitleFileOrigin.DIRECT,
          expectedLanguageCode: hit.languageCode,
          fallbackFrameRate: null,
        });
      }
      return subtitle;
    }),
  );
}

function compareWithReference(subtitles, reference, isSameTimeFamily) {
  return SubtitleReferenceComparison.bulkCreate(
    subtitles.map(subtitle => ({
      candidateSubtitleId: subtitle.id,
      referenceSubtitleId: reference.id,
      isSameTimeFamily,
      matchedCueShare: isSameTimeFamily ? 0.95 : 0.1,
      comparisonMethodVersion: COMPARISON_METHOD_VERSION,
      comparedAt: new Date(),
    })),
  );
}

async function storeSyncVideo({
  videoId = MOVIE_ID,
  releaseName = MOVIE_RELEASE,
  eligibleCount = 5,
  corroboratorCount = 1,
  machineTranslatedCount = 1,
  extraSpecs = [],
} = {}) {
  const makeVideoHit = overrides =>
    makeHit({releaseNames: [releaseName], ...overrides});
  const [reference, ...others] = await storeSubtitles(videoId, [
    {
      hit: makeVideoHit({hashMatchVideoHashes: [VIDEO_HASH]}),
      fileText: toTrackSrt(REFERENCE_CUES),
    },
    ...Array.from({length: corroboratorCount}, () => ({hit: makeVideoHit()})),
    ...Array.from({length: eligibleCount}, (_, eligibleIndex) => ({
      hit: makeVideoHit({siteDownloadCount: 1000 - eligibleIndex}),
    })),
    ...Array.from({length: machineTranslatedCount}, () => ({
      hit: makeVideoHit({isMachineTranslated: true}),
    })),
    ...extraSpecs,
  ]);
  const corroborators = others.slice(0, corroboratorCount);
  const eligibles = others.slice(
    corroboratorCount,
    corroboratorCount + eligibleCount,
  );
  const rest = others.slice(corroboratorCount + eligibleCount);
  const storedRest = rest.slice(0, machineTranslatedCount);
  await Promise.all([
    compareWithReference(corroborators, reference, true),
    compareWithReference([...eligibles, ...storedRest], reference, false),
  ]);
  return {reference, corroborators, eligibles, rest};
}

function toListPath({
  userConfig,
  videoType,
  videoId,
  videoHash,
  videoFilename,
}) {
  const videoPath = `${toInstallPath(toInstallParams(userConfig))}/subtitles/${videoType}/${videoId}`;
  const listExtra = new URLSearchParams({
    ...(videoHash && {videoHash}),
    ...(videoFilename && {filename: videoFilename}),
  }).toString();
  return listExtra ? `${videoPath}/${listExtra}.json` : `${videoPath}.json`;
}

async function getSubtitleList({
  userConfig,
  videoType = 'movie',
  videoId = MOVIE_ID,
  videoHash = VIDEO_HASH,
  videoFilename = null,
}) {
  const response = await requestAddonPath(
    toListPath({userConfig, videoType, videoId, videoHash, videoFilename}),
  );
  expect(response.statusCode).toBe(StatusCodes.OK);
  return response.json().subtitles;
}

function readSyncRow({url}) {
  const [, videoId, urlCode, referenceUrlCode] =
    url.match(SYNC_URL_PATTERN) ?? [];
  return urlCode ? {videoId, urlCode, referenceUrlCode} : null;
}

function listSyncRows(subtitles) {
  return subtitles.map(readSyncRow).filter(Boolean);
}

function listOriginalUrlCodes(subtitles) {
  return subtitles
    .map(({url}) => url.match(FILE_URL_PATTERN)?.[1])
    .filter(Boolean);
}

function readStateWord({label}) {
  return label.match(STATE_WORD_PATTERN)?.[1] ?? null;
}

function toDownload(fileText) {
  return {
    fileBytes: strToU8(fileText),
    fileNameHint: 'subtitle.srt',
    extractedEntryPath: null,
  };
}

async function measureSubtitleList(listOptions) {
  const startedAt = performance.now();
  const subtitles = await getSubtitleList(listOptions);
  return {subtitles, elapsedMs: performance.now() - startedAt};
}

function listSyncStateWords(subtitles) {
  return subtitles.filter(readSyncRow).map(readStateWord);
}

async function waitForSyncMaps(syncMapCount) {
  await vi.waitFor(
    async () => {
      expect(await SubtitleSyncMap.count()).toBe(syncMapCount);
    },
    {timeout: 20000, interval: 50},
  );
  await drainBackgroundQueues();
}

describe('the sync slots of the subtitle list', () => {
  it('puts the slots on top and keeps the originals in their own places under the cap', async () => {
    const userConfig = await createListUserConfig({
      subtitleLanguageLimit: 15,
      subtitleSyncLanguageLimit: 3,
    });
    const {reference, corroborators, eligibles} = await storeSyncVideo({
      corroboratorCount: 6,
      machineTranslatedCount: 4,
    });

    const subtitles = await getSubtitleList({userConfig});

    expect(subtitles).toHaveLength(15);
    expect(listSyncRows(subtitles.slice(0, 3))).toEqual(
      eligibles.slice(0, 3).map(({urlCode}) => ({
        videoId: MOVIE_ID,
        urlCode,
        referenceUrlCode: reference.urlCode,
      })),
    );
    expect(listSyncRows(subtitles.slice(3))).toEqual([]);
    const originalUrlCodes = listOriginalUrlCodes(subtitles.slice(3));
    expect(originalUrlCodes.slice(0, 7).toSorted()).toEqual(
      [reference, ...corroborators].map(({urlCode}) => urlCode).toSorted(),
    );
    expect(originalUrlCodes.slice(7)).toEqual(
      eligibles.map(({urlCode}) => urlCode),
    );
    const plainSubtitles = await getSubtitleList({
      userConfig: await createListUserConfig({isSubtitleSyncEnabled: false}),
    });
    expect(originalUrlCodes).toEqual(
      listOriginalUrlCodes(plainSubtitles).slice(0, 12),
    );
    for (const slotRow of subtitles.slice(0, 3)) {
      expect(readStateWord(slotRow)).toBe('Synced');
      expect(slotRow.id).toMatch(/^Synced · TheSubtitleDB · /);
      expect(slotRow.label).not.toMatch(/Exact|Close/);
    }
  });

  it('labels each slot by its map state and keeps its position through every state', async () => {
    const userConfig = await createListUserConfig();
    const {reference, eligibles} = await storeSyncVideo({eligibleCount: 3});

    const syncedSubtitles = await getSubtitleList({userConfig});
    await waitForSyncMaps(3);
    await SubtitleSyncMap.update(
      {syncVerdict: SubtitleSyncVerdict.UNSYNCED, timingMap: null},
      {where: {candidateSubtitleId: eligibles[1].id}},
    );
    const settledSubtitles = await getSubtitleList({userConfig});
    await SubtitleSyncMap.destroy({
      where: {candidateSubtitleId: eligibles[2].id},
    });
    const lockKey = `${SYNC_LOCK_PREFIX}v1:${eligibles[2].id}:${reference.id}`;
    await redis.set(lockKey, 'other-process', 'PX', 60000);
    onTestFinished(() => redis.del(lockKey));
    const resyncingSubtitles = await getSubtitleList({userConfig});

    const urlsOf = subtitles => subtitles.map(({url}) => url);
    expect(urlsOf(settledSubtitles)).toEqual(urlsOf(syncedSubtitles));
    expect(urlsOf(resyncingSubtitles)).toEqual(urlsOf(syncedSubtitles));
    expect(syncedSubtitles.slice(0, 3).map(readStateWord)).toEqual([
      'Synced',
      'Synced',
      'Synced',
    ]);
    expect(settledSubtitles.slice(0, 3).map(readStateWord)).toEqual([
      'Synced',
      'Unsynced',
      'Synced',
    ]);
    expect(resyncingSubtitles.slice(0, 3).map(readStateWord)).toEqual([
      'Synced',
      'Unsynced',
      'Syncing',
    ]);
    for (const slotRow of settledSubtitles.slice(0, 3)) {
      expect(slotRow.id.startsWith(`${readStateWord(slotRow)} · `)).toBe(true);
    }
    expect(listSyncRows(settledSubtitles)[0].referenceUrlCode).toBe(
      reference.urlCode,
    );
  });

  it('starts a job for every slot without a current map', async () => {
    const userConfig = await createListUserConfig();
    const {reference, eligibles} = await storeSyncVideo({eligibleCount: 3});
    await createSubtitleSyncMap(eligibles[0], reference);

    await getSubtitleList({userConfig});
    await waitForSyncMaps(3);

    const syncMaps = await SubtitleSyncMap.findAll({
      attributes: ['candidateSubtitleId', 'referenceSubtitleId', 'syncVerdict'],
      raw: true,
    });
    expect(syncMaps).toEqual(
      expect.arrayContaining(
        eligibles.map(({id}) => ({
          candidateSubtitleId: id,
          referenceSubtitleId: reference.id,
          syncVerdict: SubtitleSyncVerdict.SYNCED,
        })),
      ),
    );
  });

  it('answers by the list deadline with the first states when the state re-read hangs', async () => {
    const userConfig = await createListUserConfig();
    await storeSyncVideo({eligibleCount: 2, machineTranslatedCount: 0});
    const stateReadGate = Promise.withResolvers();
    onTestFinished(() => stateReadGate.resolve());
    const withScope = SubtitleSyncMap.withScope.bind(SubtitleSyncMap);
    let slotStateReadCount = 0;
    vi.spyOn(SubtitleSyncMap, 'withScope').mockImplementation(
      (...scopeArgs) => {
        const scopedModel = withScope(...scopeArgs);
        return {
          findAll: async findOptions => {
            if (findOptions.where[Op.or].length > 1) {
              slotStateReadCount += 1;
              if (slotStateReadCount > 1) {
                await stateReadGate.promise;
              }
            }
            return scopedModel.findAll(findOptions);
          },
        };
      },
    );

    const {subtitles, elapsedMs} = await measureSubtitleList({userConfig});
    stateReadGate.resolve();
    await drainBackgroundQueues();

    expect(slotStateReadCount).toBe(2);
    expect(listSyncStateWords(subtitles)).toEqual(['Syncing', 'Syncing']);
    expect(elapsedMs).toBeLessThan(
      config.subtitleListDeadline + LIST_DEADLINE_TOLERANCE_MS,
    );
    expect(await SubtitleSyncMap.count()).toBe(2);
  });

  it('answers a play whose slots all have maps at once, starting no sync job', async () => {
    const userConfig = await createListUserConfig();
    const {reference, eligibles} = await storeSyncVideo({
      eligibleCount: 3,
      machineTranslatedCount: 0,
    });
    await Promise.all(
      eligibles.map(eligible => createSubtitleSyncMap(eligible, reference)),
    );
    const redisSet = vi.spyOn(redis, 'set');

    const {subtitles, elapsedMs} = await measureSubtitleList({userConfig});

    expect(listSyncStateWords(subtitles)).toEqual([
      'Synced',
      'Synced',
      'Synced',
    ]);
    expect(
      redisSet.mock.calls.filter(([redisKey]) =>
        String(redisKey).startsWith(SYNC_LOCK_PREFIX),
      ),
    ).toEqual([]);
    expect(elapsedMs).toBeLessThan(config.subtitleListDeadline / 4);
  });

  it('syncs only the slots of the answer, and lists them synced', async () => {
    const userConfig = await createListUserConfig({
      subtitleSyncLanguageLimit: 2,
    });
    const {eligibles} = await storeSyncVideo({
      eligibleCount: 4,
      machineTranslatedCount: 0,
    });

    const subtitles = await getSubtitleList({userConfig});
    await drainBackgroundQueues();

    const slotEligibles = eligibles.slice(0, 2);
    expect(listSyncRows(subtitles).map(({urlCode}) => urlCode)).toEqual(
      slotEligibles.map(({urlCode}) => urlCode),
    );
    expect(listSyncStateWords(subtitles)).toEqual(['Synced', 'Synced']);
    const syncMaps = await SubtitleSyncMap.findAll({
      attributes: ['candidateSubtitleId'],
      raw: true,
    });
    expect(
      syncMaps.map(({candidateSubtitleId}) => candidateSubtitleId).toSorted(),
    ).toEqual(slotEligibles.map(({id}) => id).toSorted());
  });

  it('keeps answering the list when the sync it schedules fails, and schedules it again on the next request', async () => {
    const userConfig = await createListUserConfig();
    await storeSyncVideo({eligibleCount: 2, machineTranslatedCount: 0});
    const withScope = SubtitleSyncMap.withScope.bind(SubtitleSyncMap);
    const syncMapScope = vi
      .spyOn(SubtitleSyncMap, 'withScope')
      .mockImplementationOnce(withScope)
      .mockImplementation(() => {
        throw new Error('Sync maps are unreachable.');
      });

    const failedSubtitles = await getSubtitleList({userConfig});
    await drainBackgroundQueues();
    const failedSyncMapCount = await SubtitleSyncMap.count();
    syncMapScope.mockRestore();
    const laterSubtitles = await getSubtitleList({userConfig});
    await waitForSyncMaps(2);

    expect(failedSubtitles.slice(0, 2).map(readStateWord)).toEqual([
      'Syncing',
      'Syncing',
    ]);
    expect(failedSyncMapCount).toBe(0);
    expect(listSyncRows(laterSubtitles)).toEqual(listSyncRows(failedSubtitles));
  });

  it('gives the reference, its family and an AI translation row no slot, an uploaded machine translated row one, and lists no account-only row at all', async () => {
    thesubtitledbClient.canDownloadInBackground = vi.fn(
      ({siteFileId}) => !siteFileId.startsWith(AI_TRANSLATION_SITE_FILE_ID),
    );
    onTestFinished(() => {
      delete thesubtitledbClient.canDownloadInBackground;
    });
    const userConfig = await createListUserConfig();
    const {reference, corroborators, rest} = await storeSyncVideo({
      eligibleCount: 0,
      corroboratorCount: 2,
      machineTranslatedCount: 1,
      extraSpecs: [
        {
          hit: makeHit({
            siteFileId: AI_TRANSLATION_SITE_FILE_ID,
            isMachineTranslated: true,
          }),
        },
        {
          hit: makeHit({
            subtitleSource: SubtitleSource.OPENSUBTITLES,
            isQuotaCostly: true,
          }),
          isStored: false,
        },
      ],
    });
    const [uploadedMachineRow, translationRow, accountOnlyRow] = rest;

    const subtitles = await getSubtitleList({userConfig});
    await waitForSyncMaps(1);

    expect(listSyncRows(subtitles).map(({urlCode}) => urlCode)).toEqual([
      uploadedMachineRow.urlCode,
    ]);
    expect(listOriginalUrlCodes(subtitles).toSorted()).toEqual(
      [reference, ...corroborators, uploadedMachineRow, translationRow]
        .map(({urlCode}) => urlCode)
        .toSorted(),
    );
    expect(subtitles.map(({url}) => url).join('\n')).not.toContain(
      accountOnlyRow.urlCode,
    );
  });

  describe('a CD1 + CD2 candidate', () => {
    const makeMergedHit = () =>
      makeHit({
        subtitleSource: SubtitleSource.OPENSUBTITLES,
        siteFileId: '7002+7003',
        sitePartFileIds: ['7002', '7003'],
        isQuotaCostly: true,
        siteDownloadCount: 5000,
      });

    const createAccountUserConfig = (values = {}) =>
      createListUserConfig({
        ...values,
        credentials: [
          {
            subtitleSource: SubtitleSource.OPENSUBTITLES,
            credentialKind: CredentialKind.ACCOUNT,
            credentialSecret: {username: 'list-user', password: 'list-pass'},
          },
        ],
      });

    it('takes a sync slot and is never listed as an original row', async () => {
      const userConfig = await createAccountUserConfig();
      const {reference, eligibles, rest} = await storeSyncVideo({
        eligibleCount: 1,
        machineTranslatedCount: 0,
        extraSpecs: [{hit: makeMergedHit(), isStored: false}],
      });
      const [mergedSubtitle] = rest;

      const subtitles = await getSubtitleList({userConfig});
      await drainBackgroundQueues();

      expect(
        listSyncRows(subtitles)
          .map(({urlCode}) => urlCode)
          .toSorted(),
      ).toEqual([eligibles[0].urlCode, mergedSubtitle.urlCode].toSorted());
      expect(listSyncRows(subtitles)[0].referenceUrlCode).toBe(
        reference.urlCode,
      );
      expect(listOriginalUrlCodes(subtitles)).not.toContain(
        mergedSubtitle.urlCode,
      );
      expect(opensubtitlesClient.downloadSubtitle).not.toHaveBeenCalled();
    });

    it.each([
      ['the request knows no hash', {videoHash: null}, {}],
      ['sync is off', {}, {isSubtitleSyncEnabled: false}],
    ])(
      'is not listed at all when %s',
      async (_caseName, listOptions, userConfigValues) => {
        const userConfig = await createAccountUserConfig(userConfigValues);
        const {rest} = await storeSyncVideo({
          eligibleCount: 1,
          machineTranslatedCount: 0,
          extraSpecs: [{hit: makeMergedHit(), isStored: false}],
        });

        const subtitles = await getSubtitleList({userConfig, ...listOptions});

        expect(subtitles.map(({url}) => url).join('\n')).not.toContain(
          rest[0].urlCode,
        );
      },
    );
  });

  it('gives a slot to the rows of a hash match family the chosen reference disagrees with', async () => {
    const userConfig = await createListUserConfig();
    const [reference, otherHashMatch, otherFamily, ...corroborators] =
      await storeSubtitles(MOVIE_ID, [
        {
          hit: makeHit({hashMatchVideoHashes: [VIDEO_HASH]}),
          fileText: toTrackSrt(REFERENCE_CUES),
        },
        {hit: makeHit({hashMatchVideoHashes: [VIDEO_HASH]})},
        {hit: makeHit({siteDownloadCount: 10})},
        {hit: makeHit()},
        {hit: makeHit()},
      ]);
    await Promise.all([
      compareWithReference(corroborators, reference, true),
      compareWithReference(corroborators, otherHashMatch, false),
      compareWithReference([otherHashMatch, otherFamily], reference, false),
      compareWithReference([otherFamily], otherHashMatch, true),
    ]);

    const subtitles = await getSubtitleList({userConfig});

    const otherFamilyRow = subtitles.find(({url}) =>
      url.endsWith(`/subtitle-files/${MOVIE_ID}/${otherFamily.urlCode}.srt`),
    );
    expect(otherFamilyRow.label).toMatch(/^Exact · /);
    expect(
      listSyncRows(subtitles)
        .map(({urlCode}) => urlCode)
        .toSorted(),
    ).toEqual([otherHashMatch.urlCode, otherFamily.urlCode].toSorted());
    expect(
      new Set(
        listSyncRows(subtitles).map(({referenceUrlCode}) => referenceUrlCode),
      ),
    ).toEqual(new Set([reference.urlCode]));
  });

  it('times the slots against a reference in a language the user does not list', async () => {
    const userConfig = await createListUserConfig({languageCodes: ['tur']});
    const [reference, corroborator, candidate] = await storeSubtitles(
      MOVIE_ID,
      [
        {
          hit: makeHit({
            languageCode: 'eng',
            hashMatchVideoHashes: [VIDEO_HASH],
          }),
          fileText: ENGLISH_REFERENCE_SRT,
        },
        {hit: makeHit()},
        {hit: makeHit()},
      ],
    );
    await Promise.all([
      compareWithReference([corroborator], reference, true),
      compareWithReference([candidate], reference, false),
    ]);

    const subtitles = await getSubtitleList({userConfig});

    expect(listSyncRows(subtitles)).toEqual([
      {
        videoId: MOVIE_ID,
        urlCode: candidate.urlCode,
        referenceUrlCode: reference.urlCode,
      },
    ]);
    expect(subtitles.map(({lang}) => lang)).toEqual(['tur', 'tur', 'tur']);
    expect(listOriginalUrlCodes(subtitles)).not.toContain(reference.urlCode);
  });

  it('links an ASS slot to an ASS sync file while the user keeps ASS styling', async () => {
    const userConfig = await createListUserConfig({shouldKeepAssStyling: true});
    const {reference, eligibles} = await storeSyncVideo({
      eligibleCount: 1,
      machineTranslatedCount: 0,
    });
    await Subtitle.update(
      {fileExtension: SubtitleFileExtension.ASS},
      {where: {id: eligibles[0].id}},
    );

    const [slotRow] = await getSubtitleList({userConfig});

    expect(slotRow.url).toBe(
      `${getTestAppBaseUrl()}${toInstallPath(toInstallParams(userConfig))}/subtitle-sync-files/${MOVIE_ID}/${eligibles[0].urlCode}/${reference.urlCode}.ass`,
    );
  });

  it('shows every slot as Syncing and starts a job for each when its state cannot be read', async () => {
    const userConfig = await createListUserConfig();
    const {reference, eligibles} = await storeSyncVideo({
      eligibleCount: 2,
      machineTranslatedCount: 0,
    });
    await createSubtitleSyncMap(eligibles[0], reference);
    const syncMapScope = vi
      .spyOn(SubtitleSyncMap, 'withScope')
      .mockImplementation(() => {
        throw new Error('Sync maps are unreachable.');
      });
    const redisSet = vi.spyOn(redis, 'set');

    const subtitles = await getSubtitleList({userConfig});
    await drainBackgroundQueues();
    syncMapScope.mockRestore();

    expect(subtitles.slice(0, 2).map(readStateWord)).toEqual([
      'Syncing',
      'Syncing',
    ]);
    expect(listSyncRows(subtitles).map(({urlCode}) => urlCode)).toEqual(
      eligibles.map(({urlCode}) => urlCode),
    );
    expect(
      redisSet.mock.calls
        .map(([redisKey]) => String(redisKey))
        .filter(redisKey => redisKey.startsWith(SYNC_LOCK_PREFIX))
        .toSorted(),
    ).toEqual(
      eligibles
        .map(({id}) => `${SYNC_LOCK_PREFIX}v1:${id}:${reference.id}`)
        .toSorted(),
    );
  });

  it('holds a cap below the sync limit to slots alone', async () => {
    const userConfig = await createListUserConfig({
      subtitleLanguageLimit: 2,
      subtitleSyncLanguageLimit: 2,
    });
    const {eligibles} = await storeSyncVideo();

    const subtitles = await getSubtitleList({userConfig});

    expect(listSyncRows(subtitles).map(({urlCode}) => urlCode)).toEqual(
      eligibles.slice(0, 2).map(({urlCode}) => urlCode),
    );
    expect(listOriginalUrlCodes(subtitles)).toEqual([]);
  });

  it('links a season pack slot to the sync file of the requested episode', async () => {
    const userConfig = await createListUserConfig();
    const {reference, rest} = await storeSyncVideo({
      videoId: EPISODE_ID,
      releaseName: EPISODE_RELEASE,
      eligibleCount: 0,
      machineTranslatedCount: 0,
      extraSpecs: [
        {
          hit: makeHit({
            isSitePack: true,
            releaseNames: ['Show.S01.1080p.WEB-AAA'],
          }),
          isStored: false,
        },
      ],
    });

    const subtitles = await getSubtitleList({
      userConfig,
      videoType: 'series',
      videoId: EPISODE_ID,
    });

    expect(listSyncRows(subtitles)).toEqual([
      {
        videoId: EPISODE_ID,
        urlCode: rest[0].urlCode,
        referenceUrlCode: reference.urlCode,
      },
    ]);
    expect(readStateWord(subtitles[0])).toBe('Syncing');
    expect(subtitles[0].url).toBe(
      `${getTestAppBaseUrl()}${toInstallPath(toInstallParams(userConfig))}/subtitle-sync-files/${EPISODE_ID}/${rest[0].urlCode}/${reference.urlCode}.srt`,
    );
  });
});

describe('the subtitle list without sync slots', () => {
  async function listWithAndWithoutSync(listRequest = {}) {
    const [syncedConfig, plainConfig] = await Promise.all([
      createListUserConfig(),
      createListUserConfig({isSubtitleSyncEnabled: false}),
    ]);
    const [syncedSubtitles, plainSubtitles] = await Promise.all([
      getSubtitleList({userConfig: syncedConfig, ...listRequest}),
      getSubtitleList({userConfig: plainConfig, ...listRequest}),
    ]);
    const withoutConfigId = (subtitles, userConfig) =>
      subtitles.map(subtitle => ({
        ...subtitle,
        url: subtitle.url.replace(
          toInstallPath(toInstallParams(userConfig)),
          '/addon/user-config',
        ),
      }));
    return {
      syncedSubtitles: withoutConfigId(syncedSubtitles, syncedConfig),
      plainSubtitles: withoutConfigId(plainSubtitles, plainConfig),
    };
  }

  it('answers the plain list when sync is off', async () => {
    await storeSyncVideo();

    const {plainSubtitles} = await listWithAndWithoutSync();

    expect(plainSubtitles.length).toBeGreaterThan(0);
    expect(listSyncRows(plainSubtitles)).toEqual([]);
    expect(plainSubtitles.some(readStateWord)).toBe(false);
  });

  it('answers the plain list without a video hash', async () => {
    await storeSyncVideo();

    const {syncedSubtitles, plainSubtitles} = await listWithAndWithoutSync({
      videoHash: null,
    });

    expect(syncedSubtitles).toEqual(plainSubtitles);
  });

  it('answers the plain list when the hash has no reference', async () => {
    await storeSubtitles(MOVIE_ID, [{hit: makeHit()}, {hit: makeHit()}]);

    const {syncedSubtitles, plainSubtitles} = await listWithAndWithoutSync();

    expect(syncedSubtitles).toHaveLength(2);
    expect(syncedSubtitles).toEqual(plainSubtitles);
  });

  it('answers the plain list when no other candidate corroborates the hash match', async () => {
    await storeSyncVideo({corroboratorCount: 0});

    const {syncedSubtitles, plainSubtitles} = await listWithAndWithoutSync();

    expect(listSyncRows(syncedSubtitles)).toEqual([]);
    expect(syncedSubtitles).toEqual(plainSubtitles);
  });

  it('does not count a stored copy of the reference itself as corroboration', async () => {
    const [reference, copy, candidate] = await storeSubtitles(MOVIE_ID, [
      {
        hit: makeHit({hashMatchVideoHashes: [VIDEO_HASH]}),
        fileText: toTrackSrt(REFERENCE_CUES),
      },
      {hit: makeHit(), fileText: toTrackSrt(REFERENCE_CUES)},
      {hit: makeHit()},
    ]);
    await Promise.all([
      compareWithReference([copy], reference, true),
      compareWithReference([candidate], reference, false),
    ]);

    const {syncedSubtitles, plainSubtitles} = await listWithAndWithoutSync();

    expect(listSyncRows(syncedSubtitles)).toEqual([]);
    expect(syncedSubtitles).toEqual(plainSubtitles);
  });
});

describe('the sync reference of the subtitle list', () => {
  async function storeReferences(referenceSpecs) {
    const subtitles = await storeSubtitles(MOVIE_ID, [
      ...referenceSpecs.map(({fileText}) => ({
        hit: makeHit({hashMatchVideoHashes: [VIDEO_HASH]}),
        fileText,
      })),
      ...Array.from({length: 3}, () => ({hit: makeHit()})),
      {hit: makeHit({siteDownloadCount: 5000})},
    ]);
    const references = subtitles.slice(0, referenceSpecs.length);
    const corroborators = subtitles.slice(referenceSpecs.length, -1);
    const candidate = subtitles.at(-1);
    await Promise.all(
      references.flatMap((reference, referenceIndex) => [
        compareWithReference(
          corroborators.slice(
            0,
            referenceSpecs[referenceIndex].corroboratorCount,
          ),
          reference,
          true,
        ),
        compareWithReference([candidate], reference, false),
      ]),
    );
    return {references, candidate};
  }

  async function readReferenceUrlCode() {
    const userConfig = await createListUserConfig();
    const subtitles = await getSubtitleList({userConfig});
    return listSyncRows(subtitles)[0]?.referenceUrlCode;
  }

  it('picks the hash match with the most corroborating candidates', async () => {
    const {references} = await storeReferences([
      {corroboratorCount: 1, fileText: nextTrackSrt()},
      {corroboratorCount: 2, fileText: nextTrackSrt()},
    ]);

    expect(await readReferenceUrlCode()).toBe(references[1].urlCode);
  });

  it('picks the hash match with the most stored cues among equally corroborated ones', async () => {
    const {references} = await storeReferences([
      {
        corroboratorCount: 1,
        fileText: toTrackSrt(buildDialogueTrack({cueCount: 120})),
      },
      {corroboratorCount: 1, fileText: nextTrackSrt()},
    ]);

    expect(await readReferenceUrlCode()).toBe(references[1].urlCode);
  });

  it('picks the lowest url code among otherwise equal hash matches', async () => {
    const {references} = await storeReferences([
      {corroboratorCount: 1, fileText: nextTrackSrt()},
      {corroboratorCount: 1, fileText: nextTrackSrt()},
    ]);

    expect(await readReferenceUrlCode()).toBe(
      references.map(({urlCode}) => urlCode).toSorted()[0],
    );
  });
});

describe('the exact release-name reference of a hashless play', () => {
  const STREAM_FILENAME = `${MOVIE_RELEASE}.mkv`;
  const OTHER_RELEASE = 'The.Matrix.1999.720p.WEB-DL.x264-BBB';

  function getHashlessList(userConfig, videoFilename = STREAM_FILENAME) {
    return getSubtitleList({userConfig, videoHash: null, videoFilename});
  }

  it('times the slots against a stored exact-name match and skips its time family', async () => {
    const userConfig = await createListUserConfig();
    const [reference, familyMember, ...eligibles] = await storeSubtitles(
      MOVIE_ID,
      [
        {hit: makeHit(), fileText: toTrackSrt(REFERENCE_CUES)},
        {hit: makeHit({releaseNames: [OTHER_RELEASE]})},
        {hit: makeHit({releaseNames: [OTHER_RELEASE], siteDownloadCount: 900})},
        {hit: makeHit({releaseNames: [OTHER_RELEASE], siteDownloadCount: 800})},
      ],
    );
    await Promise.all([
      compareWithReference([familyMember], reference, true),
      compareWithReference(eligibles, reference, false),
    ]);

    const subtitles = await getHashlessList(userConfig);

    expect(listSyncRows(subtitles)).toEqual(
      eligibles.map(({urlCode}) => ({
        videoId: MOVIE_ID,
        urlCode,
        referenceUrlCode: reference.urlCode,
      })),
    );
    expect(listOriginalUrlCodes(subtitles)).toContain(familyMember.urlCode);
  });

  it('times the slots against an exact-name match in a language the user does not list', async () => {
    const userConfig = await createListUserConfig({languageCodes: ['tur']});
    const [reference, candidate] = await storeSubtitles(MOVIE_ID, [
      {hit: makeHit({languageCode: 'eng'}), fileText: ENGLISH_REFERENCE_SRT},
      {hit: makeHit({releaseNames: [OTHER_RELEASE]})},
    ]);

    const subtitles = await getHashlessList(userConfig);

    expect(listSyncRows(subtitles)).toEqual([
      {
        videoId: MOVIE_ID,
        urlCode: candidate.urlCode,
        referenceUrlCode: reference.urlCode,
      },
    ]);
    expect(subtitles.map(({lang}) => lang)).toEqual(['tur', 'tur']);
    expect(listOriginalUrlCodes(subtitles)).not.toContain(reference.urlCode);
  });

  it('skips the name reference time family when the hash match is not corroborated', async () => {
    const userConfig = await createListUserConfig();
    const [hashMatch, reference, familyMember, eligible] = await storeSubtitles(
      MOVIE_ID,
      [
        {
          hit: makeHit({
            releaseNames: ['The.Matrix.1999.1080p.BluRay.x264-CCC'],
            hashMatchVideoHashes: [VIDEO_HASH],
          }),
        },
        {hit: makeHit(), fileText: toTrackSrt(REFERENCE_CUES)},
        {hit: makeHit({releaseNames: [OTHER_RELEASE]})},
        {hit: makeHit({releaseNames: [OTHER_RELEASE]})},
      ],
    );
    await Promise.all([
      compareWithReference([familyMember], reference, true),
      compareWithReference([eligible, hashMatch], reference, false),
      compareWithReference([familyMember, eligible], hashMatch, false),
    ]);

    const subtitles = await getSubtitleList({
      userConfig,
      videoFilename: STREAM_FILENAME,
    });

    expect(
      listSyncRows(subtitles).map(({urlCode, referenceUrlCode}) => ({
        urlCode,
        referenceUrlCode,
      })),
    ).toEqual([
      {urlCode: hashMatch.urlCode, referenceUrlCode: reference.urlCode},
      {urlCode: eligible.urlCode, referenceUrlCode: reference.urlCode},
    ]);
  });

  function findOriginalRow(subtitles, {urlCode}) {
    return subtitles.find(({url}) =>
      url.endsWith(`/subtitle-files/${MOVIE_ID}/${urlCode}.srt`),
    );
  }

  it('keeps the hash reference family alone in the score and the slots when tier 1 wins', async () => {
    const userConfig = await createListUserConfig();
    const [hashReference, corroborator, nameReference, nameFamilyMember] =
      await storeSubtitles(MOVIE_ID, [
        {
          hit: makeHit({
            releaseNames: ['The.Matrix.1999.1080p.BluRay.x264-CCC'],
            hashMatchVideoHashes: [VIDEO_HASH],
          }),
          fileText: toTrackSrt(REFERENCE_CUES),
        },
        {hit: makeHit({releaseNames: [OTHER_RELEASE]})},
        {hit: makeHit()},
        {hit: makeHit({releaseNames: [OTHER_RELEASE]})},
      ]);
    await Promise.all([
      compareWithReference([corroborator], hashReference, true),
      compareWithReference(
        [nameReference, nameFamilyMember],
        hashReference,
        false,
      ),
      compareWithReference([nameFamilyMember], nameReference, true),
      compareWithReference([corroborator], nameReference, false),
    ]);

    const subtitles = await getSubtitleList({
      userConfig,
      videoFilename: STREAM_FILENAME,
    });

    const syncRows = listSyncRows(subtitles);
    expect(
      new Set(syncRows.map(({referenceUrlCode}) => referenceUrlCode)),
    ).toEqual(new Set([hashReference.urlCode]));
    expect(syncRows.map(({urlCode}) => urlCode).toSorted()).toEqual(
      [nameReference.urlCode, nameFamilyMember.urlCode].toSorted(),
    );
    expect(findOriginalRow(subtitles, corroborator).label).toMatch(/^Exact · /);
    expect(findOriginalRow(subtitles, nameFamilyMember).label).not.toMatch(
      /^Exact · /,
    );
  });

  it('keeps the labels of a hashless play while sync is off', async () => {
    const userConfig = await createListUserConfig({
      isSubtitleSyncEnabled: false,
    });
    const [reference, familyMember] = await storeSubtitles(MOVIE_ID, [
      {hit: makeHit(), fileText: toTrackSrt(REFERENCE_CUES)},
      {hit: makeHit({releaseNames: [OTHER_RELEASE]})},
    ]);
    await compareWithReference([familyMember], reference, true);

    const subtitles = await getHashlessList(userConfig);

    expect(listSyncRows(subtitles)).toEqual([]);
    expect(findOriginalRow(subtitles, familyMember).label).not.toMatch(
      /^Exact · /,
    );
  });

  it('answers the plain list for a hashless play without an exact-name match', async () => {
    await storeSubtitles(MOVIE_ID, [
      {hit: makeHit({releaseNames: [OTHER_RELEASE]})},
      {hit: makeHit({releaseNames: [OTHER_RELEASE]})},
    ]);
    const [syncedConfig, plainConfig] = await Promise.all([
      createListUserConfig(),
      createListUserConfig({isSubtitleSyncEnabled: false}),
    ]);

    const [syncedSubtitles, plainSubtitles] = await Promise.all([
      getHashlessList(syncedConfig),
      getHashlessList(plainConfig),
    ]);

    expect(syncedSubtitles).toHaveLength(2);
    expect(listSyncRows(syncedSubtitles)).toEqual([]);
    expect(syncedSubtitles.map(({label}) => label)).toEqual(
      plainSubtitles.map(({label}) => label),
    );
  });

  it('answers the plain list for a meaningless filename', async () => {
    const userConfig = await createListUserConfig();
    await storeSubtitles(MOVIE_ID, [
      {hit: makeHit({releaseNames: ['video.mp4']})},
      {hit: makeHit({releaseNames: [OTHER_RELEASE]})},
    ]);

    const subtitles = await getHashlessList(userConfig, 'video.mp4');

    expect(subtitles).toHaveLength(2);
    expect(listSyncRows(subtitles)).toEqual([]);
  });
});

describe('the unstored exact release-name reference of a first play', () => {
  const STREAM_FILENAME = `${MOVIE_RELEASE}.mkv`;
  const OTHER_RELEASE = 'The.Matrix.1999.720p.WEB-DL.x264-BBB';

  function searchFirstPlay(hitValues = {}) {
    const referenceHit = makeHit(hitValues);
    const otherHits = [
      makeHit({
        ...hitValues,
        releaseNames: [OTHER_RELEASE],
        siteDownloadCount: 900,
      }),
      makeHit({
        ...hitValues,
        releaseNames: [OTHER_RELEASE],
        siteDownloadCount: 800,
      }),
    ];
    thesubtitledbClient.searchSubtitles.mockResolvedValue([
      referenceHit,
      ...otherHits,
    ]);
    const toHitUrlCode = hit => computeUrlCode({...hit, archiveEntryPath: ''});
    return {
      referenceSiteFileId: referenceHit.siteFileId,
      referenceUrlCode: toHitUrlCode(referenceHit),
      otherUrlCodes: otherHits.map(toHitUrlCode),
    };
  }

  async function getFirstPlayList(userConfig) {
    const subtitles = await getSubtitleList({
      userConfig,
      videoHash: null,
      videoFilename: STREAM_FILENAME,
    });
    await drainBackgroundQueues();
    return subtitles;
  }

  it('times the slots of the first list against the exact-name match its search returns', async () => {
    const userConfig = await createListUserConfig();
    const {referenceUrlCode, otherUrlCodes} = searchFirstPlay();

    const subtitles = await getFirstPlayList(userConfig);

    expect(await Subtitle.count({where: {urlCode: referenceUrlCode}})).toBe(1);
    expect(listSyncRows(subtitles)).toEqual(
      otherUrlCodes.map(urlCode => ({
        videoId: MOVIE_ID,
        urlCode,
        referenceUrlCode,
      })),
    );
  });

  function answerDownloads({referenceSiteFileId, downloadReference}) {
    thesubtitledbClient.downloadSubtitle.mockImplementation(
      async subtitleRef =>
        subtitleRef.siteFileId === referenceSiteFileId
          ? downloadReference()
          : toDownload(nextTrackSrt()),
    );
  }

  function getFirstPlayListTimed(userConfig) {
    return measureSubtitleList({
      userConfig,
      videoHash: null,
      videoFilename: STREAM_FILENAME,
    });
  }

  it('answers the first list with the slots it syncs inside the list deadline', async () => {
    const userConfig = await createListUserConfig();
    const {referenceSiteFileId, referenceUrlCode, otherUrlCodes} =
      searchFirstPlay();
    answerDownloads({
      referenceSiteFileId,
      downloadReference: () => toDownload(toTrackSrt(REFERENCE_CUES)),
    });

    const {subtitles, elapsedMs} = await getFirstPlayListTimed(userConfig);

    expect(listSyncRows(subtitles)).toEqual(
      otherUrlCodes.map(urlCode => ({
        videoId: MOVIE_ID,
        urlCode,
        referenceUrlCode,
      })),
    );
    expect(listSyncStateWords(subtitles)).toEqual(['Synced', 'Synced']);
    expect(elapsedMs).toBeLessThan(config.subtitleListDeadline);
  });

  it('answers at the list deadline while the reference download hangs, then serves the map its job writes', async () => {
    const userConfig = await createListUserConfig();
    const {referenceSiteFileId} = searchFirstPlay();
    const referenceGate = Promise.withResolvers();
    onTestFinished(() => referenceGate.resolve());
    answerDownloads({
      referenceSiteFileId,
      downloadReference: async () => {
        await referenceGate.promise;
        return toDownload(toTrackSrt(REFERENCE_CUES));
      },
    });

    const {subtitles, elapsedMs} = await getFirstPlayListTimed(userConfig);
    referenceGate.resolve();
    await waitForSyncMaps(2);
    const syncFileResponse = await requestAddonPath(
      subtitles.find(readSyncRow).url.slice(getTestAppBaseUrl().length),
    );

    expect(listSyncStateWords(subtitles)).toEqual(['Syncing', 'Syncing']);
    expect(elapsedMs).toBeGreaterThanOrEqual(
      config.subtitleListDeadline - LIST_DEADLINE_READ_RESERVE_MAX_MS,
    );
    expect(elapsedMs).toBeLessThan(
      config.subtitleListDeadline + LIST_DEADLINE_TOLERANCE_MS,
    );
    expect(syncFileResponse.statusCode).toBe(StatusCodes.OK);
    expect(syncFileResponse.headers['cache-control']).toBe('no-cache');
  });

  it('compares the stored candidates with the reference its job stores, so a later list labels the family Exact', async () => {
    const userConfig = await createListUserConfig();
    const referenceHit = makeHit();
    const familyHit = makeHit({releaseNames: [OTHER_RELEASE]});
    const otherHit = makeHit({
      releaseNames: [OTHER_RELEASE],
      siteDownloadCount: 800,
    });
    const [familyMember] = await storeSubtitles(MOVIE_ID, [
      {
        hit: familyHit,
        fileText: toTrackSrt(
          REFERENCE_CUES.map(cue => ({...cue, text: `${cue.text}!`})),
        ),
      },
    ]);
    thesubtitledbClient.searchSubtitles.mockResolvedValue([
      referenceHit,
      familyHit,
      otherHit,
    ]);
    answerDownloads({
      referenceSiteFileId: referenceHit.siteFileId,
      downloadReference: () => toDownload(toTrackSrt(REFERENCE_CUES)),
    });

    const firstSubtitles = await getFirstPlayList(userConfig);
    const laterSubtitles = await getFirstPlayList(userConfig);

    expect(listSyncRows(firstSubtitles).map(({urlCode}) => urlCode)).toContain(
      familyMember.urlCode,
    );
    expect(listSyncRows(laterSubtitles).map(({urlCode}) => urlCode)).toEqual([
      computeUrlCode({...otherHit, archiveEntryPath: ''}),
    ]);
    const familyRow = laterSubtitles.find(({url}) =>
      url.endsWith(`/subtitle-files/${MOVIE_ID}/${familyMember.urlCode}.srt`),
    );
    expect(familyRow.label).toMatch(/^Exact · /);
  });

  it.each([
    ['chooses no', 'without a free path', [], 0],
    [
      'chooses an',
      'with an OpenSubtitles.com alias',
      [
        {
          aliasSource: SubtitleAliasSource.OPENSUBTITLES_V3,
          aliasSiteFileId: '123456',
        },
      ],
      2,
    ],
  ])(
    '%s unstored OpenSubtitles exact-name match %s, and spends no OpenSubtitles quota',
    async (_choice, _freePath, subtitleAliases, syncRowCount) => {
      const userConfig = await createListUserConfig({
        credentials: [OPENSUBTITLES_ACCOUNT],
        listImprovementSwitchStates: {[SubtitleSource.OPENSUBTITLES]: true},
      });
      const referenceHit = makeHit({
        subtitleSource: SubtitleSource.OPENSUBTITLES,
        isQuotaCostly: true,
        subtitleAliases,
      });
      thesubtitledbClient.searchSubtitles.mockResolvedValue([
        makeHit({releaseNames: [OTHER_RELEASE], siteDownloadCount: 900}),
        makeHit({releaseNames: [OTHER_RELEASE], siteDownloadCount: 800}),
      ]);
      opensubtitlesClient.searchSubtitles.mockResolvedValue([referenceHit]);

      const subtitles = await getFirstPlayList(userConfig);

      expect(listSyncRows(subtitles)).toHaveLength(syncRowCount);
      expect(
        new Set(
          listSyncRows(subtitles).map(({referenceUrlCode}) => referenceUrlCode),
        ),
      ).toEqual(
        new Set(
          syncRowCount === 0
            ? []
            : [computeUrlCode({...referenceHit, archiveEntryPath: ''})],
        ),
      );
      expect(opensubtitlesClient.downloadSubtitle).not.toHaveBeenCalled();
    },
  );

  it.each([
    ['never spends OpenSubtitles quota for a name reference', false],
    ['spends OpenSubtitles quota for a hash reference', true],
  ])('the slot job of a list %s', async (_caseName, isHashPlay) => {
    const userConfig = await createListUserConfig({
      credentials: [OPENSUBTITLES_ACCOUNT],
      listImprovementSwitchStates: {[SubtitleSource.OPENSUBTITLES]: true},
    });
    const opensubtitlesHit = makeHit({
      subtitleSource: SubtitleSource.OPENSUBTITLES,
      releaseNames: [OTHER_RELEASE],
      isQuotaCostly: true,
    });
    if (isHashPlay) {
      await storeSyncVideo({
        eligibleCount: 0,
        machineTranslatedCount: 0,
        extraSpecs: [{hit: opensubtitlesHit, isStored: false}],
      });
    } else {
      const referenceHit = makeHit();
      thesubtitledbClient.searchSubtitles.mockResolvedValue([referenceHit]);
      opensubtitlesClient.searchSubtitles.mockResolvedValue([opensubtitlesHit]);
      answerDownloads({
        referenceSiteFileId: referenceHit.siteFileId,
        downloadReference: () => toDownload(toTrackSrt(REFERENCE_CUES)),
      });
    }

    const subtitles = await getSubtitleList({
      userConfig,
      videoHash: isHashPlay ? VIDEO_HASH : null,
      videoFilename: STREAM_FILENAME,
    });
    await drainBackgroundQueues();

    expect(listSyncRows(subtitles).map(({urlCode}) => urlCode)).toEqual([
      computeUrlCode({...opensubtitlesHit, archiveEntryPath: ''}),
    ]);
    expect(opensubtitlesClient.downloadSubtitle.mock.calls.length > 0).toBe(
      isHashPlay,
    );
  });

  it('chooses no unstored exact-name match whose download the background refuses', async () => {
    const userConfig = await createListUserConfig({
      listImprovementSwitchStates: {[SubtitleSource.THESUBTITLEDB]: false},
    });
    searchFirstPlay();

    const subtitles = await getFirstPlayList(userConfig);

    expect(subtitles).toHaveLength(3);
    expect(listSyncRows(subtitles)).toEqual([]);
  });

  it('chooses no unstored exact-name match that costs no quota while its source switch is off', async () => {
    const userConfig = await createListUserConfig({
      listImprovementSwitchStates: {[SubtitleSource.THESUBTITLEDB]: false},
    });
    searchFirstPlay({isQuotaCostly: false});

    const subtitles = await getFirstPlayList(userConfig);

    expect(subtitles).toHaveLength(3);
    expect(listSyncRows(subtitles)).toEqual([]);
    expect(thesubtitledbClient.downloadSubtitle).not.toHaveBeenCalled();
  });

  it.each([
    ['chooses an', 'its source is on and available', {}, true, 2],
    [
      'chooses no',
      'the user turned its source off',
      {[SubtitleSource.YIFY]: false},
      true,
      0,
    ],
    ['chooses no', 'its source is unavailable', {}, false, 0],
  ])(
    '%s unstored linked exact-name match when %s',
    async (
      _choice,
      _caseName,
      switchStates,
      isSourceAvailable,
      syncRowCount,
    ) => {
      yifyClient.isAvailable.mockReturnValue(isSourceAvailable);
      onTestFinished(() => yifyClient.isAvailable.mockReturnValue(true));
      const userConfig = await createListUserConfig({
        subtitleSourceSwitchStates: {
          ...makeSwitchStatesOnly(
            fixtureClients.map(({subtitleSource}) => subtitleSource),
          ),
          ...switchStates,
        },
      });
      await storeSubtitles(MOVIE_ID, [
        {
          hit: makeHit({subtitleSource: SubtitleSource.YIFY}),
          isStored: false,
        },
      ]);
      thesubtitledbClient.searchSubtitles.mockResolvedValue([
        makeHit({releaseNames: [OTHER_RELEASE], siteDownloadCount: 900}),
        makeHit({releaseNames: [OTHER_RELEASE], siteDownloadCount: 800}),
      ]);

      const subtitles = await getFirstPlayList(userConfig);

      expect(listSyncRows(subtitles)).toHaveLength(syncRowCount);
    },
  );

  it('chooses no unstored exact-name match its source cannot download in the background', async () => {
    const userConfig = await createListUserConfig();
    const {referenceSiteFileId} = searchFirstPlay();
    thesubtitledbClient.canDownloadInBackground = vi.fn(
      ({siteFileId}) => siteFileId !== referenceSiteFileId,
    );
    onTestFinished(() => {
      delete thesubtitledbClient.canDownloadInBackground;
    });

    const subtitles = await getFirstPlayList(userConfig);

    expect(subtitles).toHaveLength(3);
    expect(listSyncRows(subtitles)).toEqual([]);
  });
});
