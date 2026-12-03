import {strToU8, zipSync} from 'fflate';
import {beforeEach, describe, expect, it, onTestFinished, vi} from 'vitest';
import {
  CredentialKind,
  CredentialStatus,
} from '@repo/shared/constants/credential.js';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {config} from '../../src/config/index.js';
import {SubtitleFile} from '../../src/db/models/subtitle-file.js';
import {SubtitleSyncMap} from '../../src/db/models/subtitle-sync-map.js';
import {SubtitleVideoBinding} from '../../src/db/models/subtitle-video-binding.js';
import {Subtitle} from '../../src/db/models/subtitle.js';
import {
  BACKGROUND_QUEUE_SIZE_MAX,
  drainBackgroundQueues,
  enqueueBackgroundJob,
  enqueueSubtitleSyncJob,
  readBackgroundQueueSizes,
} from '../../src/lib/subtitle-background/background-queues.js';
import {createSubtitleSourceRegistry} from '../../src/lib/subtitle-sources/subtitle-source-clients.js';
import {readSubtitleSyncPairs} from '../../src/lib/subtitle-sync/read-subtitle-sync-pairs.js';
import {
  SUBTITLE_SYNC_ENGINE_TIMEOUT_MS,
  scheduleSubtitleSync,
} from '../../src/lib/subtitle-sync/run-subtitle-sync.js';
import {
  SUBTITLE_SYNC_METHOD_VERSION,
  SubtitleSyncVerdict,
} from '../../src/lib/subtitle-sync/subtitle-sync-enums.js';
import {
  closeSubtitleSyncPool,
  openSubtitleSyncPool,
} from '../../src/lib/subtitle-sync/subtitle-sync-pool.js';
import {userConfigCache} from '../../src/lib/user-config-cache.js';
import {redis} from '../../src/redis/index.js';
import {createStubVideoCatalog} from '../helpers/addon-requests.js';
import {setTestAppOptions} from '../helpers/app.js';
import {
  createSubtitle,
  createSubtitleFile,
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
const VIDEO_CONTEXT = {videoId: MOVIE_ID};
const LOCK_PREFIX = 'subtitle-sync-lock:v1:';
const REFERENCE_SRT = toTrackSrt(buildDialogueTrack());
const CANDIDATE_SRT = toTrackSrt(delayCues(buildDialogueTrack(), -1800));
const UNRELATED_SRT = toTrackSrt(buildDialogueTrack({seed: 99, cueCount: 90}));
const SPREAD_TRACK_SHAPE = {cueCount: 4000, gapMs: [30000, 60000]};
const SPREAD_REFERENCE_SRT = toTrackSrt(
  buildDialogueTrack({seed: 7, ...SPREAD_TRACK_SHAPE}),
);
const SPREAD_CANDIDATE_SRT = toTrackSrt(
  buildDialogueTrack({seed: 99, ...SPREAD_TRACK_SHAPE}),
);
const TIMEOUT_NOT_REACHED_MESSAGE =
  'The engine finished before its timeout: make the spread tracks costlier so this test still reaches the timeout.';
const SYNC_QUEUE_NAME = 'subtitle-sync';

const yifyClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.YIFY,
  downloadSubtitle: vi.fn(),
});

const altyazidbClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.ALTYAZIDB,
  credentialKinds: [CredentialKind.API_KEY],
  canDownloadWithoutCredential: vi.fn(() => false),
  downloadSubtitle: vi.fn(),
});

const wyzieClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.WYZIE,
  credentialKinds: [CredentialKind.API_KEY],
  canDownloadWithoutCredential: vi.fn(() => false),
  downloadSubtitle: vi.fn(),
  readQuota: vi.fn(),
});

const fixtureClients = [yifyClient, altyazidbClient, wyzieClient];

const subtitleSourceRegistry = createSubtitleSourceRegistry(fixtureClients);

setTestAppOptions({
  subtitleSourceRegistry,
  videoCatalog: createStubVideoCatalog(),
});

beforeEach(() => {
  for (const client of fixtureClients) {
    client.downloadSubtitle.mockReset().mockResolvedValue({
      fileBytes: strToU8(REFERENCE_SRT),
      fileNameHint: null,
      extractedEntryPath: null,
    });
  }
  wyzieClient.readQuota.mockReset();
});

async function createStoredSubtitle(fileText) {
  const subtitle = await createSubtitle({subtitleSource: SubtitleSource.YIFY});
  await createSubtitleFile(subtitle, {fileText});
  return subtitle;
}

async function readCachedUserConfig(userConfigValues) {
  const {userConfig} = await createUserConfig(userConfigValues);
  return userConfigCache.get(userConfig.id);
}

function schedule({candidateSubtitle, referenceSubtitle, ...options}) {
  return scheduleSubtitleSync({
    candidateSubtitleId: candidateSubtitle.id,
    referenceSubtitleId: referenceSubtitle.id,
    videoContext: VIDEO_CONTEXT,
    subtitleSourceRegistry,
    isViewerWaiting: true,
    ...options,
  });
}

async function readSyncMapRows() {
  const syncMaps = await SubtitleSyncMap.findAll({
    attributes: [
      'candidateSubtitleId',
      'referenceSubtitleId',
      'syncMethodVersion',
      'syncVerdict',
      'syncCoverage',
      'syncResidualP90Ms',
      'syncedAt',
    ],
  });
  return syncMaps.map(syncMap => syncMap.get({plain: true}));
}

function createGate() {
  let openGate;
  const gate = new Promise(resolve => {
    openGate = resolve;
  });
  return {gate, openGate};
}

function toLockKey({candidateSubtitle, referenceSubtitle}) {
  return `${LOCK_PREFIX}${candidateSubtitle.id}:${referenceSubtitle.id}`;
}

describe('scheduleSubtitleSync', () => {
  it('writes a synced map with its fit facts for a shifted copy of the reference', async () => {
    const [userConfig, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        readCachedUserConfig(),
        createStoredSubtitle(CANDIDATE_SRT),
        createStoredSubtitle(REFERENCE_SRT),
      ]);

    await schedule({candidateSubtitle, referenceSubtitle, userConfig});

    expect(await readSyncMapRows()).toEqual([
      {
        candidateSubtitleId: candidateSubtitle.id,
        referenceSubtitleId: referenceSubtitle.id,
        syncMethodVersion: SUBTITLE_SYNC_METHOD_VERSION,
        syncVerdict: SubtitleSyncVerdict.SYNCED,
        syncCoverage: expect.any(Number),
        syncResidualP90Ms: expect.any(Number),
        syncedAt: expect.any(Date),
      },
    ]);
    expect(
      await redis.exists(toLockKey({candidateSubtitle, referenceSubtitle})),
    ).toBe(0);
  });

  it('writes an unsynced map for a candidate that does not fit the reference', async () => {
    const [userConfig, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        readCachedUserConfig(),
        createStoredSubtitle(UNRELATED_SRT),
        createStoredSubtitle(REFERENCE_SRT),
      ]);

    await schedule({candidateSubtitle, referenceSubtitle, userConfig});

    const [syncMap] = await readSyncMapRows();
    expect(syncMap.syncVerdict).toBe(SubtitleSyncVerdict.UNSYNCED);
  });

  it('writes no map when the worker pool is closed', async () => {
    const [userConfig, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        readCachedUserConfig(),
        createStoredSubtitle(CANDIDATE_SRT),
        createStoredSubtitle(REFERENCE_SRT),
      ]);
    await closeSubtitleSyncPool();
    onTestFinished(() =>
      openSubtitleSyncPool({threadCount: config.subtitleSyncConcurrency}),
    );

    await schedule({candidateSubtitle, referenceSubtitle, userConfig});

    expect(await SubtitleSyncMap.count()).toBe(0);
  });

  it('writes an unsynced map without fit facts for cues it cannot parse', async () => {
    const [userConfig, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        readCachedUserConfig(),
        createStoredSubtitle(CANDIDATE_SRT),
        createStoredSubtitle(REFERENCE_SRT),
      ]);
    await SubtitleFile.update(
      {fileContent: Buffer.from('not zstd bytes')},
      {where: {subtitleId: referenceSubtitle.id}},
    );

    await schedule({candidateSubtitle, referenceSubtitle, userConfig});

    expect(await readSyncMapRows()).toEqual([
      expect.objectContaining({
        syncVerdict: SubtitleSyncVerdict.UNSYNCED,
        syncCoverage: null,
        syncResidualP90Ms: null,
      }),
    ]);
  });

  it(
    'writes an unsynced map when the engine outlasts its timeout',
    async () => {
      const [userConfig, candidateSubtitle, referenceSubtitle] =
        await Promise.all([
          readCachedUserConfig(),
          createStoredSubtitle(SPREAD_CANDIDATE_SRT),
          createStoredSubtitle(SPREAD_REFERENCE_SRT),
        ]);
      const startedAtMs = Date.now();

      await schedule({candidateSubtitle, referenceSubtitle, userConfig});

      const elapsedMs = Date.now() - startedAtMs;
      const [syncMap] = await readSyncMapRows();
      expect(syncMap.syncCoverage, TIMEOUT_NOT_REACHED_MESSAGE).toBeNull();
      expect(elapsedMs, TIMEOUT_NOT_REACHED_MESSAGE).toBeGreaterThanOrEqual(
        SUBTITLE_SYNC_ENGINE_TIMEOUT_MS,
      );
      expect(syncMap.syncVerdict).toBe(SubtitleSyncVerdict.UNSYNCED);
    },
    SUBTITLE_SYNC_ENGINE_TIMEOUT_MS * 4,
  );

  it.each([
    [
      'a quota-costly file from a source without a list improvement switch',
      {isQuotaCostly: true},
      () => true,
    ],
    ['a file the source keeps out of the background', {}, () => false],
  ])(
    'downloads nothing in a list-started job for %s',
    async (_caseName, subtitleValues, canDownloadInBackground) => {
      yifyClient.canDownloadInBackground = vi.fn(canDownloadInBackground);
      onTestFinished(() => {
        delete yifyClient.canDownloadInBackground;
      });
      const [userConfig, candidateSubtitle, referenceSubtitle] =
        await Promise.all([
          readCachedUserConfig(),
          createStoredSubtitle(CANDIDATE_SRT),
          createSubtitle({
            subtitleSource: SubtitleSource.YIFY,
            ...subtitleValues,
          }),
        ]);
      const pair = {candidateSubtitle, referenceSubtitle, userConfig};

      await schedule({...pair, isViewerWaiting: false});
      const listDownloadCount = yifyClient.downloadSubtitle.mock.calls.length;
      await schedule(pair);

      expect(listDownloadCount).toBe(0);
      expect(yifyClient.downloadSubtitle).toHaveBeenCalledTimes(1);
      expect(await SubtitleSyncMap.count()).toBe(1);
    },
  );

  it('counts and drops a sync job past the queue cap', async () => {
    const {gate, openGate} = createGate();
    const readDroppedCount = () =>
      readBackgroundQueueSizes().find(
        ({queueName}) => queueName === SYNC_QUEUE_NAME,
      )?.droppedJobCount ?? 0;
    const droppedCountBefore = readDroppedCount();
    let runCount = 0;
    const gatedJob = async () => {
      await gate;
      runCount += 1;
    };
    try {
      for (
        let jobIndex = 0;
        jobIndex < config.subtitleSyncConcurrency + BACKGROUND_QUEUE_SIZE_MAX;
        jobIndex += 1
      ) {
        void enqueueSubtitleSyncJob({
          jobId: `job-${jobIndex}`,
          isViewerWaiting: false,
          runJob: gatedJob,
        });
      }
      await enqueueSubtitleSyncJob({
        jobId: 'dropped-job',
        isViewerWaiting: false,
        runJob: gatedJob,
      });

      expect(readDroppedCount()).toBe(droppedCountBefore + 1);
    } finally {
      openGate();
    }
    await drainBackgroundQueues();
    expect(runCount).toBe(
      config.subtitleSyncConcurrency + BACKGROUND_QUEUE_SIZE_MAX,
    );
  });

  it('downloads a missing reference and shares one job between concurrent callers', async () => {
    const [userConfig, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        readCachedUserConfig(),
        createStoredSubtitle(CANDIDATE_SRT),
        createSubtitle({subtitleSource: SubtitleSource.YIFY}),
      ]);
    const pair = {candidateSubtitle, referenceSubtitle, userConfig};

    const syncJobs = [
      schedule(pair),
      schedule({...pair, isViewerWaiting: false}),
    ];

    expect(syncJobs[0]).toBe(syncJobs[1]);
    await Promise.all(syncJobs);
    expect(yifyClient.downloadSubtitle).toHaveBeenCalledTimes(1);
    expect(
      await SubtitleFile.count({where: {subtitleId: referenceSubtitle.id}}),
    ).toBe(1);
    expect(await SubtitleSyncMap.count()).toBe(1);
  });

  it('downloads for a list-started job without waiting behind the serial queue of the source', async () => {
    const {gate, openGate} = createGate();
    onTestFinished(openGate);
    const [userConfig, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        readCachedUserConfig(),
        createStoredSubtitle(CANDIDATE_SRT),
        createSubtitle({subtitleSource: SubtitleSource.YIFY}),
      ]);
    enqueueBackgroundJob({
      subtitleSource: SubtitleSource.YIFY,
      runJob: () => gate,
    });

    await schedule({
      candidateSubtitle,
      referenceSubtitle,
      userConfig,
      isViewerWaiting: false,
    });

    expect(yifyClient.downloadSubtitle).toHaveBeenCalledTimes(1);
    expect(await SubtitleSyncMap.count()).toBe(1);
  });

  it('refuses a list-started download past the background quota share of the user key', async () => {
    const [userConfig, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        readCachedUserConfig({
          credentials: [
            {
              subtitleSource: SubtitleSource.WYZIE,
              credentialKind: CredentialKind.API_KEY,
              credentialSecret: {apiKey: 'wyzie-key'},
            },
          ],
        }),
        createStoredSubtitle(CANDIDATE_SRT),
        createSubtitle({subtitleSource: SubtitleSource.WYZIE}),
      ]);
    const pair = {
      candidateSubtitle,
      referenceSubtitle,
      userConfig,
      isViewerWaiting: false,
    };
    wyzieClient.readQuota.mockResolvedValue({
      credentialStatus: CredentialStatus.VALID,
      quotaRemainingCount: 100,
      quotaAllowedCount: 1000,
      quotaResetAt: null,
    });

    await schedule(pair);
    const spentCallCount = wyzieClient.downloadSubtitle.mock.calls.length;
    wyzieClient.readQuota.mockResolvedValue({
      credentialStatus: CredentialStatus.VALID,
      quotaRemainingCount: 1000,
      quotaAllowedCount: 1000,
      quotaResetAt: null,
    });
    await schedule(pair);

    expect(spentCallCount).toBe(0);
    expect(wyzieClient.downloadSubtitle).toHaveBeenCalledTimes(1);
    expect(await SubtitleSyncMap.count()).toBe(1);
  });

  it('leaves a pair another process holds the lock on, and keeps that lock', async () => {
    const [userConfig, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        readCachedUserConfig(),
        createStoredSubtitle(CANDIDATE_SRT),
        createStoredSubtitle(REFERENCE_SRT),
      ]);
    const lockKey = toLockKey({candidateSubtitle, referenceSubtitle});
    await redis.set(lockKey, 'other-process', 'PX', 60000);

    await schedule({candidateSubtitle, referenceSubtitle, userConfig});

    expect(await SubtitleSyncMap.count()).toBe(0);
    expect(await redis.get(lockKey)).toBe('other-process');
  });

  it('holds the pair lock with an expiry while the job runs', async () => {
    const [userConfig, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        readCachedUserConfig(),
        createStoredSubtitle(CANDIDATE_SRT),
        createSubtitle({subtitleSource: SubtitleSource.YIFY}),
      ]);
    const lockKey = toLockKey({candidateSubtitle, referenceSubtitle});
    let lockTtlMs = null;
    yifyClient.downloadSubtitle.mockImplementation(async () => {
      lockTtlMs = await redis.pttl(lockKey);
      return {
        fileBytes: strToU8(REFERENCE_SRT),
        fileNameHint: null,
        extractedEntryPath: null,
      };
    });

    await schedule({candidateSubtitle, referenceSubtitle, userConfig});

    expect(lockTtlMs).toBeGreaterThan(SUBTITLE_SYNC_ENGINE_TIMEOUT_MS);
    expect(lockTtlMs).toBeLessThanOrEqual(
      SUBTITLE_SYNC_ENGINE_TIMEOUT_MS + config.requestTimeout,
    );
    expect(await redis.exists(lockKey)).toBe(0);
  });

  it('spends a user key for a list-started job only while the list improvement switch is on', async () => {
    const credentials = [
      {
        subtitleSource: SubtitleSource.ALTYAZIDB,
        credentialKind: CredentialKind.API_KEY,
        credentialSecret: {apiKey: 'altyazidb-key'},
      },
    ];
    const [switchedOffConfig, switchedOnConfig, candidateSubtitle] =
      await Promise.all([
        readCachedUserConfig({
          credentials,
          listImprovementSwitchStates: {[SubtitleSource.ALTYAZIDB]: false},
        }),
        readCachedUserConfig({credentials}),
        createStoredSubtitle(CANDIDATE_SRT),
      ]);
    const referenceSubtitle = await createSubtitle({
      subtitleSource: SubtitleSource.ALTYAZIDB,
    });
    const pair = {candidateSubtitle, referenceSubtitle, isViewerWaiting: false};

    await schedule({...pair, userConfig: switchedOffConfig});
    const switchedOffCallCount =
      altyazidbClient.downloadSubtitle.mock.calls.length;
    await schedule({...pair, userConfig: switchedOnConfig});

    expect(switchedOffCallCount).toBe(0);
    expect(altyazidbClient.downloadSubtitle).toHaveBeenCalledTimes(1);
    expect(await SubtitleSyncMap.count()).toBe(1);
  });

  it('binds an unbound season pack in a list-started job and keys its map on the entry', async () => {
    const episodeContext = {
      videoId: `${SERIES_ID}:1:1`,
      catalogSeason: 1,
      catalogEpisode: 1,
    };
    const [userConfig, packSubtitle, plainSubtitle, referenceSubtitle] =
      await Promise.all([
        readCachedUserConfig(),
        createSubtitle({
          subtitleSource: SubtitleSource.YIFY,
          siteFileId: 'season-pack-1',
          isSitePack: true,
        }),
        createStoredSubtitle(CANDIDATE_SRT),
        createStoredSubtitle(REFERENCE_SRT),
      ]);
    yifyClient.downloadSubtitle.mockResolvedValue({
      fileBytes: zipSync({
        'Show.S01E01.720p.WEB.srt': strToU8(CANDIDATE_SRT),
        'Show.S01E02.720p.WEB.srt': strToU8(UNRELATED_SRT),
      }),
      fileNameHint: 'Show.S01.zip',
      extractedEntryPath: null,
    });
    const candidates = [packSubtitle, plainSubtitle].map(subtitle => ({
      subtitleId: subtitle.id,
      isSitePack: subtitle.isSitePack,
      subtitleSource: subtitle.subtitleSource,
      siteFileId: subtitle.siteFileId,
    }));
    const readPairs = () =>
      readSubtitleSyncPairs({
        candidates,
        referenceSubtitleId: referenceSubtitle.id,
        videoId: episodeContext.videoId,
      });
    const unboundPairs = await readPairs();

    await scheduleSubtitleSync({
      candidateSubtitleId: packSubtitle.id,
      referenceSubtitleId: referenceSubtitle.id,
      userConfig,
      isViewerWaiting: false,
      videoContext: episodeContext,
      subtitleSourceRegistry,
    });

    const innerSubtitle = await Subtitle.withScope('download').findOne({
      where: {
        subtitleSource: SubtitleSource.YIFY,
        siteFileId: 'season-pack-1',
        archiveEntryPath: 'Show.S01E01.720p.WEB.srt',
      },
    });
    expect([...unboundPairs]).toEqual([
      [packSubtitle.id, null],
      [
        plainSubtitle.id,
        {
          candidateSubtitleId: plainSubtitle.id,
          referenceSubtitleId: referenceSubtitle.id,
        },
      ],
    ]);
    expect((await readPairs()).get(packSubtitle.id)).toEqual({
      candidateSubtitleId: innerSubtitle.id,
      referenceSubtitleId: referenceSubtitle.id,
    });
    expect(await readSyncMapRows()).toEqual([
      expect.objectContaining({
        candidateSubtitleId: innerSubtitle.id,
        referenceSubtitleId: referenceSubtitle.id,
        syncVerdict: SubtitleSyncVerdict.SYNCED,
      }),
    ]);
  });

  it.each([
    [
      'a stored entry without downloading',
      {isEntryStored: true, expectedDownloadCount: 0},
    ],
    [
      'an entry with no stored file by downloading it',
      {isEntryStored: false, expectedDownloadCount: 1},
    ],
  ])(
    'syncs an already bound pack from %s',
    async (_caseName, {isEntryStored, expectedDownloadCount}) => {
      const episodeContext = {
        videoId: `${SERIES_ID}:1:1`,
        catalogSeason: 1,
        catalogEpisode: 1,
      };
      const [userConfig, packSubtitle, referenceSubtitle] = await Promise.all([
        readCachedUserConfig(),
        createSubtitle({
          subtitleSource: SubtitleSource.YIFY,
          siteFileId: 'bound-pack',
          isSitePack: true,
        }),
        createStoredSubtitle(REFERENCE_SRT),
      ]);
      const innerSubtitle = await createSubtitle({
        subtitleSource: SubtitleSource.YIFY,
        siteFileId: 'bound-pack',
        archiveEntryPath: 'S01E01',
      });
      if (isEntryStored) {
        await createSubtitleFile(innerSubtitle, {fileText: CANDIDATE_SRT});
      }
      await SubtitleVideoBinding.create({
        subtitleId: packSubtitle.id,
        videoId: episodeContext.videoId,
        boundArchiveEntryPath: 'S01E01',
        boundAt: new Date(),
      });
      yifyClient.downloadSubtitle.mockResolvedValue({
        fileBytes: strToU8(CANDIDATE_SRT),
        fileNameHint: 'S01E01.srt',
        extractedEntryPath: 'S01E01',
      });

      await scheduleSubtitleSync({
        candidateSubtitleId: packSubtitle.id,
        referenceSubtitleId: referenceSubtitle.id,
        userConfig,
        isViewerWaiting: false,
        videoContext: episodeContext,
        subtitleSourceRegistry,
      });

      expect(yifyClient.downloadSubtitle).toHaveBeenCalledTimes(
        expectedDownloadCount,
      );
      expect(await readSyncMapRows()).toEqual([
        expect.objectContaining({
          candidateSubtitleId: innerSubtitle.id,
          referenceSubtitleId: referenceSubtitle.id,
          syncVerdict: SubtitleSyncVerdict.SYNCED,
        }),
      ]);
    },
  );

  it('writes nothing in a list-started job for a pack without the episode', async () => {
    const [userConfig, packSubtitle, referenceSubtitle] = await Promise.all([
      readCachedUserConfig(),
      createSubtitle({
        subtitleSource: SubtitleSource.YIFY,
        siteFileId: 'season-pack-2',
        isSitePack: true,
      }),
      createStoredSubtitle(REFERENCE_SRT),
    ]);
    yifyClient.downloadSubtitle.mockResolvedValue({
      fileBytes: zipSync({'Show.S01E01.720p.WEB.srt': strToU8(CANDIDATE_SRT)}),
      fileNameHint: 'Show.S01.zip',
      extractedEntryPath: null,
    });

    await scheduleSubtitleSync({
      candidateSubtitleId: packSubtitle.id,
      referenceSubtitleId: referenceSubtitle.id,
      userConfig,
      isViewerWaiting: false,
      videoContext: {
        videoId: `${SERIES_ID}:1:5`,
        catalogSeason: 1,
        catalogEpisode: 5,
      },
      subtitleSourceRegistry,
    });

    expect(await SubtitleSyncMap.count()).toBe(0);
  });

  it('writes nothing when a file of the pair cannot be stored', async () => {
    const [userConfig, candidateSubtitle, referenceSubtitle] =
      await Promise.all([
        readCachedUserConfig(),
        createStoredSubtitle(CANDIDATE_SRT),
        createSubtitle({subtitleSource: SubtitleSource.YIFY}),
      ]);
    yifyClient.downloadSubtitle.mockRejectedValue(new Error('Site down.'));

    await schedule({candidateSubtitle, referenceSubtitle, userConfig});

    expect(await SubtitleSyncMap.count()).toBe(0);
  });
});
