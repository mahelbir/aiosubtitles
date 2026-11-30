import {delay} from 'es-toolkit';
import {strToU8, zipSync} from 'fflate';
import {beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {StatusCodes} from 'http-status-codes';
import {
  CredentialKind,
  CredentialStatus,
} from '@repo/shared/constants/credential.js';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {SubtitleFileExtension} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {parseSubtitleText} from '@repo/subtitle-core/file-format/parse-subtitle.js';
import {
  renderSrtText,
  renderSubtitleFile,
} from '@repo/subtitle-core/file-format/render-subtitle.js';
import {
  applyTimingMap,
  applyTimingMapToAssText,
} from '@repo/subtitle-core/sync/timing-map.js';
import {config} from '../../src/config/index.js';
import {SubtitleFileOrigin} from '../../src/db/models/subtitle-file.js';
import {SubtitleSyncMap} from '../../src/db/models/subtitle-sync-map.js';
import {SubtitleVideoBinding} from '../../src/db/models/subtitle-video-binding.js';
import {Subtitle} from '../../src/db/models/subtitle.js';
import {uuidV4} from '../../src/lib/common.js';
import {hashPassword} from '../../src/lib/crypto.js';
import {computeUrlCode} from '../../src/lib/stremio-row/url-code.js';
import {
  drainBackgroundQueues,
  readBackgroundQueueSizes,
} from '../../src/lib/subtitle-background/background-queues.js';
import {createSubtitleSourceRegistry} from '../../src/lib/subtitle-sources/subtitle-source-clients.js';
import {SourceUnavailableError} from '../../src/lib/subtitle-sources/subtitle-source-errors.js';
import {
  expandArchive,
  storeExtractedEntry,
} from '../../src/lib/subtitle-store/pack-binding.js';
import {scheduleSubtitleSync} from '../../src/lib/subtitle-sync/run-subtitle-sync.js';
import {SubtitleSyncVerdict} from '../../src/lib/subtitle-sync/subtitle-sync-enums.js';
import {
  closeSubtitleSyncPool,
  openSubtitleSyncPool,
} from '../../src/lib/subtitle-sync/subtitle-sync-pool.js';
import {userConfigCache} from '../../src/lib/user-config-cache.js';
import {redis} from '../../src/redis/index.js';
import {
  UNKNOWN_INSTALL_CODE,
  asClientIp,
  createStubVideoCatalog,
  requestAddonPath,
  toInstallParams,
  toSyncFilePath,
} from '../helpers/addon-requests.js';
import {setTestAppOptions} from '../helpers/app.js';
import {
  createSubtitle,
  createSubtitleFile,
  createSubtitleSyncMap,
  createUserConfig,
} from '../helpers/factories.js';
import {createFixtureSubtitleSourceClient} from '../helpers/fixture-subtitle-source.js';
import {
  buildDialogueTrack,
  delayCues,
  toTrackSrt,
} from '../helpers/sync-tracks.js';

const MOVIE_ID = 'tt0133093';
const SERIES_ID = 'tt0944947';
const SRT_CONTENT_TYPE = 'application/x-subrip; charset=utf-8';
const ASS_CONTENT_TYPE = 'text/x-ssa; charset=utf-8';
const SYNCED_CACHE_CONTROL = 'no-cache';
const FAILURE_CACHE_CONTROL = 'no-store';
const NOTICE_TEXT = 'This subtitle could not be synced to your video.';
const NOTICE_END_MS = 4000;
const UNKNOWN_URL_CODE = 'f'.repeat(64);
const CONCURRENT_REQUEST_COUNT = 8;
const FILE_IP_MAX = 40;
const CANDIDATE_DELAY_MS = 2600;

const SHIFT_TIMING_MAP = {
  kind: TimingMapKind.SHIFT,
  rate: 1,
  pieces: [{startMs: 0, shiftMs: 2000}],
};

const REFERENCE_CUES = buildDialogueTrack();
const REFERENCE_SRT = toTrackSrt(REFERENCE_CUES);
const CANDIDATE_SRT = toTrackSrt(delayCues(REFERENCE_CUES, CANDIDATE_DELAY_MS));

const STYLED_ASS = [
  '[Script Info]',
  'ScriptType: v4.00+',
  '',
  '[V4+ Styles]',
  'Format: Name, Fontname, Fontsize, PrimaryColour, SecondaryColour, OutlineColour, BackColour, Bold, Italic, Underline, StrikeOut, ScaleX, ScaleY, Spacing, Angle, BorderStyle, Outline, Shadow, Alignment, MarginL, MarginR, MarginV, Encoding',
  'Style: Main,Arial,60,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,2,60,60,50,1',
  'Style: Signs,Arial,40,&H00FFFFFF,&H000000FF,&H00000000,&H80000000,0,0,0,0,100,100,0,0,1,3,1,8,60,60,50,1',
  '',
  '[Events]',
  'Format: Layer, Start, End, Style, Name, MarginL, MarginR, MarginV, Effect, Text',
  'Dialogue: 0,0:00:05.00,0:00:07.00,Main,,0,0,0,,Merhaba dünya.',
  'Dialogue: 0,0:00:09.00,0:00:11.00,Signs,,0,0,0,,{\\an8}Nasılsın bugün?',
  '',
].join('\n');

const yifyClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.YIFY,
  downloadSubtitle: vi.fn(),
});

const opensubtitlesClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.OPENSUBTITLES,
  credentialKinds: [CredentialKind.ACCOUNT, CredentialKind.API_KEY],
  canDownloadWithoutCredential: vi.fn(() => false),
  downloadSubtitle: vi.fn(),
  readQuota: vi.fn(async () => ({
    credentialStatus: CredentialStatus.VALID,
    quotaRemainingCount: 20,
    quotaAllowedCount: 20,
    quotaResetAt: null,
  })),
});

const fixtureClients = [yifyClient, opensubtitlesClient];

const subtitleSourceRegistry = createSubtitleSourceRegistry(fixtureClients);

setTestAppOptions({
  subtitleSourceRegistry,
  videoCatalog: createStubVideoCatalog(),
});

beforeEach(() => {
  for (const client of fixtureClients) {
    client.downloadSubtitle
      .mockReset()
      .mockRejectedValue(
        new SourceUnavailableError({subtitleSource: client.subtitleSource}),
      );
  }
});

function toDownload(fileText) {
  return {
    fileBytes: strToU8(fileText),
    fileNameHint: null,
    extractedEntryPath: null,
  };
}

function delayDownload(fileText, delayMs) {
  return () =>
    new Promise(resolve => {
      setTimeout(resolve, delayMs, toDownload(fileText));
    });
}

async function createStoredSubtitle({
  fileText,
  fileExtension = SubtitleFileExtension.SRT,
}) {
  const subtitle = await createSubtitle({
    subtitleSource: SubtitleSource.YIFY,
    fileExtension,
  });
  await createSubtitleFile(subtitle, {fileText});
  return subtitle;
}

async function createSyncPair({
  candidateText = CANDIDATE_SRT,
  isCandidateStored = true,
  isReferenceStored = true,
} = {}) {
  const [{userConfig}, candidateSubtitle, referenceSubtitle] =
    await Promise.all([
      createUserConfig(),
      isCandidateStored
        ? createStoredSubtitle({fileText: candidateText})
        : createSubtitle({subtitleSource: SubtitleSource.YIFY}),
      isReferenceStored
        ? createStoredSubtitle({fileText: REFERENCE_SRT})
        : createSubtitle({subtitleSource: SubtitleSource.YIFY}),
    ]);
  return {userConfig, candidateSubtitle, referenceSubtitle};
}

function requestSyncFile({
  userConfig,
  candidateSubtitle,
  referenceSubtitle,
  fileExtension,
  headers,
}) {
  return requestAddonPath(
    toSyncFilePath({
      ...toInstallParams(userConfig),
      videoId: MOVIE_ID,
      urlCode: candidateSubtitle.urlCode,
      referenceUrlCode: referenceSubtitle.urlCode,
      fileExtension,
    }),
    headers,
  );
}

function createPairSyncMap({candidateSubtitle, referenceSubtitle}, values) {
  return createSubtitleSyncMap(candidateSubtitle, referenceSubtitle, values);
}

function parseTrack(fileText) {
  return parseSubtitleText({text: fileText, fileNameHint: 'subtitle.srt'});
}

function readStoredSyncMap({candidateSubtitle, referenceSubtitle}) {
  return SubtitleSyncMap.findOne({
    attributes: ['syncVerdict', 'timingMap'],
    where: {
      candidateSubtitleId: candidateSubtitle.id,
      referenceSubtitleId: referenceSubtitle.id,
    },
    raw: true,
  });
}

function expectSyncedFile(response, {body, contentType = SRT_CONTENT_TYPE}) {
  expect(response.statusCode).toBe(StatusCodes.OK);
  expect(response.headers['content-type']).toBe(contentType);
  expect(response.headers['cache-control']).toBe(SYNCED_CACHE_CONTROL);
  expect(response.body).toBe(body);
}

function expectFailure(response, statusCode) {
  expect(response.statusCode).toBe(statusCode);
  expect(response.body).toBe('');
  expect(response.headers['cache-control']).toBe(FAILURE_CACHE_CONTROL);
}

function expectUnsyncedNotice(response) {
  expect(response.statusCode).toBe(StatusCodes.OK);
  expect(response.headers['content-type']).toBe(SRT_CONTENT_TYPE);
  expect(response.headers['cache-control']).toBe(FAILURE_CACHE_CONTROL);
  expect(response.body).toBe(toNoticedSrt(CANDIDATE_SRT));
}

function toNoticedSrt(fileText) {
  return renderSrtText([
    {startMs: 0, endMs: NOTICE_END_MS, text: NOTICE_TEXT},
    ...parseTrack(fileText).cues,
  ]);
}

describe('a sync file with a stored timing map', () => {
  it('serves the candidate re-timed by a synced map, revalidated on every use', async () => {
    const pair = await createSyncPair();
    await createPairSyncMap(pair, {timingMap: SHIFT_TIMING_MAP});

    const response = await requestSyncFile({
      ...pair,
      headers: {origin: 'https://web.stremio.com'},
    });

    expectSyncedFile(response, {
      body: renderSrtText(
        applyTimingMap(parseTrack(CANDIDATE_SRT).cues, SHIFT_TIMING_MAP),
      ),
    });
    expect(response.headers['access-control-allow-origin']).toBe('*');
  });

  it('serves the original timing with a notice in the first 4 s for an unsynced map', async () => {
    const pair = await createSyncPair();
    await createPairSyncMap(pair, {
      syncVerdict: SubtitleSyncVerdict.UNSYNCED,
      timingMap: null,
    });

    const response = await requestSyncFile(pair);

    expectSyncedFile(response, {body: toNoticedSrt(CANDIDATE_SRT)});
  });

  it('re-times a styled ASS file in place', async () => {
    const pair = await createSyncPair();
    const candidateSubtitle = await createStoredSubtitle({
      fileText: STYLED_ASS,
      fileExtension: SubtitleFileExtension.ASS,
    });
    await createSubtitleSyncMap(candidateSubtitle, pair.referenceSubtitle, {
      timingMap: SHIFT_TIMING_MAP,
    });

    const response = await requestSyncFile({
      ...pair,
      candidateSubtitle,
      fileExtension: SubtitleFileExtension.ASS,
    });

    expectSyncedFile(response, {
      body: applyTimingMapToAssText(STYLED_ASS, SHIFT_TIMING_MAP),
      contentType: ASS_CONTENT_TYPE,
    });
  });

  it('adds the notice to a styled ASS file as one event in its first style', async () => {
    const pair = await createSyncPair();
    const candidateSubtitle = await createStoredSubtitle({
      fileText: STYLED_ASS,
      fileExtension: SubtitleFileExtension.ASS,
    });
    await createSubtitleSyncMap(candidateSubtitle, pair.referenceSubtitle, {
      syncVerdict: SubtitleSyncVerdict.UNSYNCED,
      timingMap: null,
    });

    const response = await requestSyncFile({
      ...pair,
      candidateSubtitle,
      fileExtension: SubtitleFileExtension.ASS,
    });

    expectSyncedFile(response, {
      body: STYLED_ASS.replace(
        'Effect, Text\n',
        `Effect, Text\nDialogue: 0,0:00:00.00,0:00:04.00,Main,,0,0,0,,${NOTICE_TEXT}\n`,
      ),
      contentType: ASS_CONTENT_TYPE,
    });
  });
});

describe('a sync file without a timing map', () => {
  it('holds the request until the sync job writes its map, then serves it', async () => {
    const pair = await createSyncPair();

    const response = await requestSyncFile(pair);

    const storedMap = await readStoredSyncMap(pair);
    expect(storedMap.syncVerdict).toBe(SubtitleSyncVerdict.SYNCED);
    expect(storedMap.timingMap.pieces[0].shiftMs).toBeCloseTo(
      -CANDIDATE_DELAY_MS,
      -2,
    );
    expectSyncedFile(response, {
      body: renderSrtText(
        applyTimingMap(parseTrack(CANDIDATE_SRT).cues, storedMap.timingMap),
      ),
    });
  });

  it('answers 409 when the job outlasts the hold, and stores the map later', async () => {
    const pair = await createSyncPair({isReferenceStored: false});
    yifyClient.downloadSubtitle.mockImplementation(
      delayDownload(REFERENCE_SRT, config.subtitleSyncHoldDeadline + 1000),
    );

    const response = await requestSyncFile(pair);

    expectFailure(response, StatusCodes.CONFLICT);
    await drainBackgroundQueues();
    expect((await readStoredSyncMap(pair)).syncVerdict).toBe(
      SubtitleSyncVerdict.SYNCED,
    );
  });

  it('runs one job for concurrent requests of one pair and serves each the same file', async () => {
    const pair = await createSyncPair({isReferenceStored: false});
    yifyClient.downloadSubtitle.mockImplementation(
      delayDownload(REFERENCE_SRT, 300),
    );

    const responses = await Promise.all(
      Array.from({length: CONCURRENT_REQUEST_COUNT}, (_, requestIndex) =>
        requestSyncFile({...pair, headers: asClientIp(requestIndex)}),
      ),
    );

    expect(yifyClient.downloadSubtitle).toHaveBeenCalledTimes(1);
    expect(await SubtitleSyncMap.count()).toBe(1);
    expect(new Set(responses.map(response => response.statusCode))).toEqual(
      new Set([StatusCodes.OK]),
    );
    expect(new Set(responses.map(response => response.body)).size).toBe(1);
  });

  it('serves the notice uncached and stores no verdict while the worker pool is closed, then syncs a later request', async () => {
    const pair = await createSyncPair();
    await closeSubtitleSyncPool();
    onTestFinished(() =>
      openSubtitleSyncPool({threadCount: config.subtitleSyncConcurrency}),
    );

    const closedPoolResponse = await requestSyncFile(pair);
    const storedMapCount = await SubtitleSyncMap.count();
    openSubtitleSyncPool({threadCount: config.subtitleSyncConcurrency});
    const laterResponse = await requestSyncFile(pair);

    expectUnsyncedNotice(closedPoolResponse);
    expect(storedMapCount).toBe(0);
    expect(laterResponse.statusCode).toBe(StatusCodes.OK);
    expect(laterResponse.headers['cache-control']).toBe(SYNCED_CACHE_CONTROL);
    expect((await readStoredSyncMap(pair)).syncVerdict).toBe(
      SubtitleSyncVerdict.SYNCED,
    );
  });

  it('serves the notice uncached and stores no verdict when the reference download fails', async () => {
    const pair = await createSyncPair({isReferenceStored: false});

    const response = await requestSyncFile(pair);

    expectUnsyncedNotice(response);
    expect(yifyClient.downloadSubtitle).toHaveBeenCalled();
    expect(await SubtitleSyncMap.count()).toBe(0);
  });

  it('serves the map another process writes while it holds the pair lock', async () => {
    const pair = await createSyncPair();
    const lockKey = `subtitle-sync-lock:v1:${pair.candidateSubtitle.id}:${pair.referenceSubtitle.id}`;
    await redis.set(lockKey, 'other-process', 'PX', 60000);
    setTimeout(async () => {
      await createPairSyncMap(pair, {timingMap: SHIFT_TIMING_MAP});
      await redis.del(lockKey);
    }, 600);

    const response = await requestSyncFile(pair);

    expectSyncedFile(response, {
      body: renderSrtText(
        applyTimingMap(parseTrack(CANDIDATE_SRT).cues, SHIFT_TIMING_MAP),
      ),
    });
  });

  it('starts a viewer job when the list job it joined settles without a map', async () => {
    const pair = await createSyncPair({isReferenceStored: false});
    yifyClient.downloadSubtitle
      .mockImplementationOnce(
        () =>
          new Promise((resolve, reject) => {
            setTimeout(
              reject,
              400,
              new SourceUnavailableError({
                subtitleSource: SubtitleSource.YIFY,
              }),
            );
          }),
      )
      .mockResolvedValue(toDownload(REFERENCE_SRT));
    const listSync = scheduleSubtitleSync({
      candidateSubtitleId: pair.candidateSubtitle.id,
      referenceSubtitleId: pair.referenceSubtitle.id,
      userConfig: await userConfigCache.get(pair.userConfig.id),
      isViewerWaiting: false,
      videoContext: {videoId: MOVIE_ID},
      subtitleSourceRegistry,
    });

    const response = await requestSyncFile(pair);
    await listSync;

    expect(response.statusCode).toBe(StatusCodes.OK);
    expect(yifyClient.downloadSubtitle).toHaveBeenCalledTimes(2);
    expect((await readStoredSyncMap(pair)).syncVerdict).toBe(
      SubtitleSyncVerdict.SYNCED,
    );
  });

  it('serves a held viewer of a stored pair while list jobs of other pairs wait on slow downloads', async () => {
    const [pair, ...listPairs] = await Promise.all([
      createSyncPair(),
      ...Array.from({length: config.subtitleSyncConcurrency + 1}, () =>
        createSyncPair({isReferenceStored: false}),
      ),
    ]);
    let openDownloads;
    const downloadGate = new Promise(resolve => {
      openDownloads = resolve;
    });
    yifyClient.downloadSubtitle.mockImplementation(async () => {
      await downloadGate;
      return toDownload(REFERENCE_SRT);
    });
    const listUserConfigs = await Promise.all(
      listPairs.map(listPair => userConfigCache.get(listPair.userConfig.id)),
    );
    const listSyncs = listPairs.map((listPair, pairIndex) =>
      scheduleSubtitleSync({
        candidateSubtitleId: listPair.candidateSubtitle.id,
        referenceSubtitleId: listPair.referenceSubtitle.id,
        userConfig: listUserConfigs[pairIndex],
        isViewerWaiting: false,
        videoContext: {videoId: MOVIE_ID},
        subtitleSourceRegistry,
      }),
    );

    const response = await requestSyncFile(pair);
    openDownloads();
    await Promise.all(listSyncs);

    expect(response.statusCode).toBe(StatusCodes.OK);
    expect(response.headers['cache-control']).toBe(SYNCED_CACHE_CONTROL);
    expect((await readStoredSyncMap(pair)).syncVerdict).toBe(
      SubtitleSyncVerdict.SYNCED,
    );
  });

  it('serves a held viewer whose candidate the route stored while the list job still queues its own download of it', async () => {
    const [pair, blockingPair] = await Promise.all([
      createSyncPair({isCandidateStored: false}),
      createSyncPair({isReferenceStored: false}),
    ]);
    let openDownloads;
    const downloadGate = new Promise(resolve => {
      openDownloads = resolve;
    });
    yifyClient.downloadSubtitle
      .mockImplementationOnce(async () => {
        await downloadGate;
        return toDownload(REFERENCE_SRT);
      })
      .mockResolvedValue(toDownload(CANDIDATE_SRT));
    const scheduleListSync = async listPair =>
      scheduleSubtitleSync({
        candidateSubtitleId: listPair.candidateSubtitle.id,
        referenceSubtitleId: listPair.referenceSubtitle.id,
        userConfig: await userConfigCache.get(listPair.userConfig.id),
        isViewerWaiting: false,
        videoContext: {videoId: MOVIE_ID},
        subtitleSourceRegistry,
      });
    const blockingSync = scheduleListSync(blockingPair);
    await vi.waitFor(() => {
      expect(yifyClient.downloadSubtitle).toHaveBeenCalledTimes(1);
    });
    const listSync = scheduleListSync(pair);
    await vi.waitFor(() => {
      expect(
        readBackgroundQueueSizes().find(
          ({queueName}) => queueName === SubtitleSource.YIFY,
        ).waitingJobCount,
      ).toBe(1);
    });

    const response = await requestSyncFile(pair);
    openDownloads();
    await Promise.all([blockingSync, listSync]);
    await drainBackgroundQueues();

    expect(response.statusCode).toBe(StatusCodes.OK);
    expect(response.headers['cache-control']).toBe(SYNCED_CACHE_CONTROL);
    expect((await readStoredSyncMap(pair)).syncVerdict).toBe(
      SubtitleSyncVerdict.SYNCED,
    );
    expect(yifyClient.downloadSubtitle).toHaveBeenCalledTimes(2);
  });

  it('downloads a missing reference on the viewer path for a held viewer while the list job still queues it', async () => {
    const [pair, blockingPair] = await Promise.all([
      createSyncPair({isReferenceStored: false}),
      createSyncPair({isReferenceStored: false}),
    ]);
    let openDownloads;
    const downloadGate = new Promise(resolve => {
      openDownloads = resolve;
    });
    yifyClient.downloadSubtitle
      .mockImplementationOnce(async () => {
        await downloadGate;
        return toDownload(REFERENCE_SRT);
      })
      .mockResolvedValue(toDownload(REFERENCE_SRT));
    const scheduleListSync = async listPair =>
      scheduleSubtitleSync({
        candidateSubtitleId: listPair.candidateSubtitle.id,
        referenceSubtitleId: listPair.referenceSubtitle.id,
        userConfig: await userConfigCache.get(listPair.userConfig.id),
        isViewerWaiting: false,
        videoContext: {videoId: MOVIE_ID},
        subtitleSourceRegistry,
      });
    const blockingSync = scheduleListSync(blockingPair);
    await vi.waitFor(() => {
      expect(yifyClient.downloadSubtitle).toHaveBeenCalledTimes(1);
    });
    const listSync = scheduleListSync(pair);
    await vi.waitFor(() => {
      expect(
        readBackgroundQueueSizes().find(
          ({queueName}) => queueName === SubtitleSource.YIFY,
        ).waitingJobCount,
      ).toBe(1);
    });

    const response = await requestSyncFile(pair);
    openDownloads();
    await Promise.all([blockingSync, listSync]);
    await drainBackgroundQueues();

    const storedMap = await readStoredSyncMap(pair);
    expect(storedMap.syncVerdict).toBe(SubtitleSyncVerdict.SYNCED);
    expectSyncedFile(response, {
      body: renderSrtText(
        applyTimingMap(parseTrack(CANDIDATE_SRT).cues, storedMap.timingMap),
      ),
    });
    expect(yifyClient.downloadSubtitle).toHaveBeenCalledTimes(2);
  });

  it('downloads on the viewer path a file the background gate refuses once a viewer joins the list job before its download', async () => {
    const [{userConfig}, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        createUserConfig(),
        createStoredSubtitle({fileText: CANDIDATE_SRT}),
        createSubtitle({
          subtitleSource: SubtitleSource.YIFY,
          isQuotaCostly: true,
        }),
      ]);
    yifyClient.downloadSubtitle.mockResolvedValue(toDownload(REFERENCE_SRT));
    const cachedUserConfig = await userConfigCache.get(userConfig.id);
    const syncOptions = {
      candidateSubtitleId: candidateSubtitle.id,
      referenceSubtitleId: referenceSubtitle.id,
      userConfig: cachedUserConfig,
      videoContext: {videoId: MOVIE_ID},
      subtitleSourceRegistry,
    };

    const listSync = scheduleSubtitleSync({
      ...syncOptions,
      isViewerWaiting: false,
    });
    const viewerSync = scheduleSubtitleSync({
      ...syncOptions,
      isViewerWaiting: true,
    });
    await Promise.all([listSync, viewerSync]);

    expect(viewerSync).toBe(listSync);
    expect(yifyClient.downloadSubtitle).toHaveBeenCalledTimes(1);
    expect(
      (await readStoredSyncMap({candidateSubtitle, referenceSubtitle}))
        .syncVerdict,
    ).toBe(SubtitleSyncVerdict.SYNCED);
  });

  it('keeps each held request to its own deadline while they share one job', async () => {
    const pair = await createSyncPair({isReferenceStored: false});
    const lateStartMs = config.subtitleSyncHoldDeadline - 200;
    yifyClient.downloadSubtitle.mockImplementation(
      delayDownload(REFERENCE_SRT, config.subtitleSyncHoldDeadline + 600),
    );

    const [earlyResponse, lateResponse] = await Promise.all([
      requestSyncFile(pair),
      delay(lateStartMs).then(() =>
        requestSyncFile({...pair, headers: asClientIp(1)}),
      ),
    ]);

    expectFailure(earlyResponse, StatusCodes.CONFLICT);
    expect(lateResponse.statusCode).toBe(StatusCodes.OK);
    expect(yifyClient.downloadSubtitle).toHaveBeenCalledTimes(1);
  });
});

describe('a sync file for a season pack', () => {
  const PACK_SITE_FILE_ID = 'season-pack-1';
  const FIRST_ENTRY_PATH = 'Show.S01E01.720p.WEB.srt';

  async function createPackPair() {
    const [{userConfig}, packSubtitle, referenceSubtitle] = await Promise.all([
      createUserConfig(),
      createSubtitle({
        subtitleSource: SubtitleSource.YIFY,
        siteFileId: PACK_SITE_FILE_ID,
        isSitePack: true,
      }),
      createStoredSubtitle({fileText: REFERENCE_SRT}),
    ]);
    yifyClient.downloadSubtitle.mockResolvedValue({
      fileBytes: zipSync({
        [FIRST_ENTRY_PATH]: strToU8(CANDIDATE_SRT),
        'Show.S01E02.720p.WEB.srt': strToU8(REFERENCE_SRT),
      }),
      fileNameHint: 'Show.S01.zip',
      extractedEntryPath: null,
    });
    return {userConfig, candidateSubtitle: packSubtitle, referenceSubtitle};
  }

  function requestEpisodeSyncFile(pair, episodeNumber) {
    return requestAddonPath(
      toSyncFilePath({
        ...toInstallParams(pair.userConfig),
        videoId: `${SERIES_ID}:1:${episodeNumber}`,
        urlCode: pair.candidateSubtitle.urlCode,
        referenceUrlCode: pair.referenceSubtitle.urlCode,
      }),
    );
  }

  it('syncs the episode entry and keys its map on the inner subtitle', async () => {
    const pair = await createPackPair();

    const response = await requestEpisodeSyncFile(pair, 1);

    const innerSubtitle = await Subtitle.withScope('download').findOne({
      where: {
        urlCode: computeUrlCode({
          subtitleSource: SubtitleSource.YIFY,
          siteFileId: PACK_SITE_FILE_ID,
          archiveEntryPath: FIRST_ENTRY_PATH,
        }),
      },
    });
    const storedMap = await readStoredSyncMap({
      candidateSubtitle: innerSubtitle,
      referenceSubtitle: pair.referenceSubtitle,
    });
    expect(storedMap.syncVerdict).toBe(SubtitleSyncVerdict.SYNCED);
    expectSyncedFile(response, {
      body: renderSrtText(
        applyTimingMap(parseTrack(CANDIDATE_SRT).cues, storedMap.timingMap),
      ),
    });
    expect(await SubtitleSyncMap.count()).toBe(1);
  });

  it.each([
    [SubtitleFileExtension.ASS, SubtitleFileExtension.SRT, SRT_CONTENT_TYPE],
    [SubtitleFileExtension.SRT, SubtitleFileExtension.ASS, ASS_CONTENT_TYPE],
  ])(
    'serves an unbound pack whose %s entry is named by a %s url in the named format',
    async (entryExtension, fileExtension, contentType) => {
      const pair = await createPackPair();
      const entryText = renderSubtitleFile({
        parsedSubtitle: parseTrack(CANDIDATE_SRT),
        fileExtension: entryExtension,
      });
      yifyClient.downloadSubtitle.mockResolvedValue({
        fileBytes: zipSync({
          [`Show.S01E01.720p.WEB.${entryExtension}`]: strToU8(entryText),
        }),
        fileNameHint: 'Show.S01.zip',
        extractedEntryPath: null,
      });

      const response = await requestAddonPath(
        toSyncFilePath({
          ...toInstallParams(pair.userConfig),
          videoId: `${SERIES_ID}:1:1`,
          urlCode: pair.candidateSubtitle.urlCode,
          referenceUrlCode: pair.referenceSubtitle.urlCode,
          fileExtension,
        }),
      );

      expect(response.statusCode).toBe(StatusCodes.OK);
      expect(response.headers['content-type']).toBe(contentType);
      expect(
        parseSubtitleText({
          text: response.body,
          fileNameHint: `subtitle.${fileExtension}`,
        }).cues.length,
      ).toBe(REFERENCE_CUES.length);
    },
  );

  it('answers 404 for an episode the pack does not hold', async () => {
    const pair = await createPackPair();

    const response = await requestEpisodeSyncFile(pair, 5);

    expectFailure(response, StatusCodes.NOT_FOUND);
    expect(await SubtitleSyncMap.count()).toBe(0);
  });

  it('serves an already bound pack entry without downloading it again', async () => {
    const pair = await createPackPair();
    await expandArchive({
      packSubtitle: pair.candidateSubtitle,
      fileBytes: (await yifyClient.downloadSubtitle()).fileBytes,
      fileOrigin: SubtitleFileOrigin.DIRECT,
    });
    await SubtitleVideoBinding.create({
      subtitleId: pair.candidateSubtitle.id,
      videoId: `${SERIES_ID}:1:1`,
      boundArchiveEntryPath: FIRST_ENTRY_PATH,
      boundAt: new Date(),
    });
    yifyClient.downloadSubtitle.mockClear();

    const response = await requestEpisodeSyncFile(pair, 1);

    expect(response.statusCode).toBe(StatusCodes.OK);
    expect(yifyClient.downloadSubtitle).not.toHaveBeenCalled();
    expect(await SubtitleSyncMap.count()).toBe(1);
  });

  it('keeps 424 when the download of an episode-cut pack fails', async () => {
    const pair = await createPackPair();
    await storeExtractedEntry({
      packSubtitle: pair.candidateSubtitle,
      videoId: `${SERIES_ID}:1:1`,
      archiveEntryPath: 'S01E01',
      fileBytes: strToU8(CANDIDATE_SRT),
      fileNameHint: 'S01E01.srt',
      fileOrigin: SubtitleFileOrigin.DIRECT,
    });
    yifyClient.downloadSubtitle.mockRejectedValue(
      new SourceUnavailableError({subtitleSource: SubtitleSource.YIFY}),
    );

    const response = await requestEpisodeSyncFile(pair, 2);

    expectFailure(response, StatusCodes.FAILED_DEPENDENCY);
    expect(yifyClient.downloadSubtitle).toHaveBeenCalled();
  });

  it('answers 404 for a pack named as the reference', async () => {
    const pair = await createPackPair();

    const response = await requestSyncFile({
      ...pair,
      candidateSubtitle: pair.referenceSubtitle,
      referenceSubtitle: pair.candidateSubtitle,
    });

    expectFailure(response, StatusCodes.NOT_FOUND);
  });
});

describe('a sync file that cannot be served', () => {
  it.each([
    ['candidate', {urlCode: UNKNOWN_URL_CODE}],
    ['reference', {referenceUrlCode: UNKNOWN_URL_CODE}],
  ])('answers 404 for an unknown %s url code', async (_codeName, codes) => {
    const pair = await createSyncPair();

    const response = await requestAddonPath(
      toSyncFilePath({
        ...toInstallParams(pair.userConfig),
        videoId: MOVIE_ID,
        urlCode: pair.candidateSubtitle.urlCode,
        referenceUrlCode: pair.referenceSubtitle.urlCode,
        ...codes,
      }),
    );

    expectFailure(response, StatusCodes.NOT_FOUND);
  });

  it('answers 404 for a pair naming one subtitle twice', async () => {
    const pair = await createSyncPair();

    const response = await requestSyncFile({
      ...pair,
      referenceSubtitle: pair.candidateSubtitle,
    });

    expectFailure(response, StatusCodes.NOT_FOUND);
    expect(await SubtitleSyncMap.count()).toBe(0);
  });

  it('answers 424 when the candidate download fails', async () => {
    const [{userConfig}, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        createUserConfig(),
        createSubtitle({subtitleSource: SubtitleSource.YIFY}),
        createStoredSubtitle({fileText: REFERENCE_SRT}),
      ]);

    const response = await requestSyncFile({
      userConfig,
      candidateSubtitle,
      referenceSubtitle,
    });

    expectFailure(response, StatusCodes.FAILED_DEPENDENCY);
    expect(await SubtitleSyncMap.count()).toBe(0);
  });

  it('answers 410 for a deleted configuration whose candidate needs a credential', async () => {
    const [{userConfig}, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        createUserConfig(),
        createSubtitle({subtitleSource: SubtitleSource.OPENSUBTITLES}),
        createStoredSubtitle({fileText: REFERENCE_SRT}),
      ]);
    await userConfig.destroy();

    const response = await requestSyncFile({
      userConfig,
      candidateSubtitle,
      referenceSubtitle,
    });

    expectFailure(response, StatusCodes.GONE);
    expect(opensubtitlesClient.downloadSubtitle).not.toHaveBeenCalled();
  });

  it('never spends the account through an old install code once the password changes', async () => {
    const [{userConfig}, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        createUserConfig({
          credentials: [
            {
              subtitleSource: SubtitleSource.OPENSUBTITLES,
              credentialKind: CredentialKind.ACCOUNT,
              credentialSecret: {
                username: 'account-user',
                password: 'account-user-password',
              },
            },
          ],
        }),
        createSubtitle({subtitleSource: SubtitleSource.OPENSUBTITLES}),
        createStoredSubtitle({fileText: REFERENCE_SRT}),
      ]);
    const oldInstallParams = toInstallParams(userConfig);
    await userConfig.update({passwordHash: hashPassword('a-new-password')});

    const response = await requestAddonPath(
      toSyncFilePath({
        ...oldInstallParams,
        videoId: MOVIE_ID,
        urlCode: candidateSubtitle.urlCode,
        referenceUrlCode: referenceSubtitle.urlCode,
      }),
    );

    expectFailure(response, StatusCodes.GONE);
    expect(opensubtitlesClient.downloadSubtitle).not.toHaveBeenCalled();
  });

  it('answers 429 with Retry-After once one address spends its window', async () => {
    const addonPath = toSyncFilePath({
      userConfigId: uuidV4(),
      installCode: UNKNOWN_INSTALL_CODE,
      videoId: MOVIE_ID,
      urlCode: UNKNOWN_URL_CODE,
      referenceUrlCode: UNKNOWN_URL_CODE,
    });

    const responses = [];
    for (let requestIndex = 0; requestIndex <= FILE_IP_MAX; requestIndex += 1) {
      responses.push(await requestAddonPath(addonPath, asClientIp(0)));
    }

    expect(
      new Set(responses.slice(0, -1).map(response => response.statusCode)),
    ).toEqual(new Set([StatusCodes.NOT_FOUND]));
    expectFailure(responses.at(-1), StatusCodes.TOO_MANY_REQUESTS);
    expect(Number(responses.at(-1).headers['retry-after'])).toBeGreaterThan(0);
  });

  it.each([
    ['candidate', {urlCode: 'not-a-url-code'}],
    ['reference', {referenceUrlCode: 'not-a-url-code'}],
  ])(
    'answers 404 through the fallback for a %s code of the wrong shape',
    async (_codeName, codes) => {
      const pair = await createSyncPair();

      const response = await requestAddonPath(
        toSyncFilePath({
          ...toInstallParams(pair.userConfig),
          videoId: MOVIE_ID,
          urlCode: pair.candidateSubtitle.urlCode,
          referenceUrlCode: pair.referenceSubtitle.urlCode,
          ...codes,
        }),
      );

      expectFailure(response, StatusCodes.NOT_FOUND);
    },
  );
});
