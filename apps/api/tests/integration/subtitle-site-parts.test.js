import {sortBy} from 'es-toolkit';
import {strToU8} from 'fflate';
import {StatusCodes} from 'http-status-codes';
import {beforeEach, describe, expect, it, vi} from 'vitest';
import {
  CredentialKind,
  CredentialStatus,
} from '@repo/shared/constants/credential.js';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {SUBTITLE_PART_GAP_MS} from '@repo/subtitle-core/file-format/join-subtitle-parts.js';
import {SubtitleFile} from '../../src/db/models/subtitle-file.js';
import {SubtitleSyncMap} from '../../src/db/models/subtitle-sync-map.js';
import {Subtitle} from '../../src/db/models/subtitle.js';
import {drainBackgroundQueues} from '../../src/lib/subtitle-background/background-queues.js';
import {SubtitleSourceBudgetScope} from '../../src/lib/subtitle-sources/subtitle-source-contract.js';
import {createSubtitleSourceRegistry} from '../../src/lib/subtitle-sources/subtitle-source-clients.js';
import {SourceUnavailableError} from '../../src/lib/subtitle-sources/subtitle-source-errors.js';
import {downloadSubtitleFile} from '../../src/lib/subtitle-store/download-subtitle-file.js';
import {persistSearchHits} from '../../src/lib/subtitle-store/persist-search-hits.js';
import {readSubtitleFile} from '../../src/lib/subtitle-store/read-subtitle-file.js';
import {readVideoCandidates} from '../../src/lib/subtitle-store/read-video-candidates.js';
import {scheduleSubtitleSync} from '../../src/lib/subtitle-sync/run-subtitle-sync.js';
import {SubtitleSyncVerdict} from '../../src/lib/subtitle-sync/subtitle-sync-enums.js';
import {userConfigCache} from '../../src/lib/user-config-cache.js';
import {
  createStubVideoCatalog,
  requestAddonPath,
  toFilePath,
  toInstallParams,
  toSyncFilePath,
} from '../helpers/addon-requests.js';
import {setTestAppOptions} from '../helpers/app.js';
import {
  createSubtitle,
  createSubtitleFile,
  createUserConfig,
} from '../helpers/factories.js';
import {createFixtureSubtitleSourceClient} from '../helpers/fixture-subtitle-source.js';
import {makeSubtitleSourceHit} from '../helpers/subtitle-source-factories.js';
import {
  buildDialogueTrack,
  delayCues,
  toTrackSrt,
} from '../helpers/sync-tracks.js';

const MOVIE_ID = 'tt0133093';
const VIDEO_CONTEXT = {videoId: MOVIE_ID};
const FIRST_PART_FILE_ID = '7002';
const SECOND_PART_FILE_ID = '7003';
const SITE_PART_FILE_IDS = [FIRST_PART_FILE_ID, SECOND_PART_FILE_ID];
const FIRST_PART_TAIL_MS = 3000;
const LONG_BUDGET_WINDOW_MS = 60000;
const SHORT_BUDGET_WINDOW_MS = 400;
const QUOTA_ALLOWED_COUNT = 20;

const firstPartCues = buildDialogueTrack({seed: 7, cueCount: 120});
const secondPartCues = buildDialogueTrack({seed: 11, cueCount: 120});
const secondPartStartMs = firstPartCues.at(-1).endMs + FIRST_PART_TAIL_MS;
const PART_SRTS = new Map([
  [FIRST_PART_FILE_ID, toTrackSrt(firstPartCues)],
  [SECOND_PART_FILE_ID, toTrackSrt(secondPartCues)],
]);
const REFERENCE_SRT = toTrackSrt([
  ...firstPartCues,
  ...delayCues(secondPartCues, secondPartStartMs),
]);

const opensubtitlesClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.OPENSUBTITLES,
  credentialKinds: [CredentialKind.ACCOUNT, CredentialKind.API_KEY],
  canDownloadWithoutCredential: vi.fn(() => false),
});

const sharedKeyClient = createFixtureSubtitleSourceClient({
  subtitleSource: SubtitleSource.THESUBTITLEDB,
  credentialKinds: [CredentialKind.API_KEY],
  canDownloadWithSharedCredential: true,
  downloadBudgets: [
    {
      budgetScope: SubtitleSourceBudgetScope.SUBTITLE_SOURCE,
      windowMs: LONG_BUDGET_WINDOW_MS,
      requestMax: 1,
    },
  ],
});

const subtitleSourceRegistry = createSubtitleSourceRegistry([
  opensubtitlesClient,
  sharedKeyClient,
]);

setTestAppOptions({
  subtitleSourceRegistry,
  videoCatalog: createStubVideoCatalog(),
});

beforeEach(() => {
  opensubtitlesClient.downloadBudgets = [];
  delete opensubtitlesClient.readQuota;
  for (const client of [opensubtitlesClient, sharedKeyClient]) {
    client.downloadSubtitle
      .mockReset()
      .mockImplementation(async ({siteFileId}) => ({
        fileBytes: strToU8(PART_SRTS.get(siteFileId)),
        fileNameHint: `part-${siteFileId}.srt`,
        extractedEntryPath: null,
      }));
  }
});

function setCredentialBudget(windowMs) {
  opensubtitlesClient.downloadBudgets = [
    {
      budgetScope: SubtitleSourceBudgetScope.CREDENTIAL,
      windowMs,
      requestMax: 1,
    },
  ];
}

async function createAccountUserConfig(values = {}) {
  const {userConfig} = await createUserConfig({
    ...values,
    credentials: [
      {
        subtitleSource: SubtitleSource.OPENSUBTITLES,
        credentialKind: CredentialKind.ACCOUNT,
        credentialSecret: {username: 'part-user', password: 'part-pass'},
      },
    ],
  });
  return userConfig;
}

async function readAccountUserConfig(values = {}) {
  const userConfig = await createAccountUserConfig(values);
  return userConfigCache.get(userConfig.id);
}

function createMergedSubtitle() {
  return createSubtitle({
    subtitleSource: SubtitleSource.OPENSUBTITLES,
    siteFileId: SITE_PART_FILE_IDS.join('+'),
    sitePartFileIds: SITE_PART_FILE_IDS,
    isQuotaCostly: true,
  });
}

async function createSyncPair() {
  const [candidateSubtitle, referenceSubtitle] = await Promise.all([
    createMergedSubtitle(),
    createSubtitle({subtitleSource: SubtitleSource.YIFY}),
  ]);
  await createSubtitleFile(referenceSubtitle, {fileText: REFERENCE_SRT});
  return {candidateSubtitle, referenceSubtitle};
}

function syncPair({candidateSubtitle, referenceSubtitle, ...options}) {
  return scheduleSubtitleSync({
    candidateSubtitleId: candidateSubtitle.id,
    referenceSubtitleId: referenceSubtitle.id,
    videoContext: VIDEO_CONTEXT,
    subtitleSourceRegistry,
    isViewerWaiting: true,
    ...options,
  });
}

function listDownloadedFileIds() {
  return opensubtitlesClient.downloadSubtitle.mock.calls.map(
    ([{siteFileId}]) => siteFileId,
  );
}

async function countStoredFiles(subtitle) {
  return SubtitleFile.count({where: {subtitleId: subtitle.id}});
}

describe('a CD1 + CD2 search hit', () => {
  it('is stored as one candidate carrying both part file ids', async () => {
    await persistSearchHits({
      videoId: MOVIE_ID,
      searchHits: [
        makeSubtitleSourceHit({
          subtitleSource: SubtitleSource.OPENSUBTITLES,
          siteFileId: SITE_PART_FILE_IDS.join('+'),
          sitePartFileIds: SITE_PART_FILE_IDS,
        }),
        makeSubtitleSourceHit({siteFileId: FIRST_PART_FILE_ID}),
      ],
    });

    const candidates = await readVideoCandidates({
      videoId: MOVIE_ID,
      videoContext: {...VIDEO_CONTEXT, videoHash: null, videoRelease: null},
    });

    expect(
      sortBy(candidates, ['siteFileId']).map(
        ({siteFileId, sitePartFileIds}) => [siteFileId, sitePartFileIds],
      ),
    ).toEqual([
      [FIRST_PART_FILE_ID, []],
      ['7002+7003', SITE_PART_FILE_IDS],
    ]);
  });
});

describe('the sync job of a CD1 + CD2 candidate', () => {
  it('downloads both parts with the user account, stores them joined and syncs the pair', async () => {
    const userConfig = await readAccountUserConfig();
    const pair = await createSyncPair();

    await syncPair({...pair, userConfig});

    expect(listDownloadedFileIds()).toEqual(SITE_PART_FILE_IDS);
    for (const [, credential] of opensubtitlesClient.downloadSubtitle.mock
      .calls) {
      expect(credential.credentialKind).toBe(CredentialKind.ACCOUNT);
    }
    const {parsedSubtitle} = await readSubtitleFile(pair.candidateSubtitle.id);
    expect(parsedSubtitle.cues).toHaveLength(
      firstPartCues.length + secondPartCues.length,
    );
    expect(parsedSubtitle.cues[firstPartCues.length].startMs).toBe(
      firstPartCues.at(-1).endMs + SUBTITLE_PART_GAP_MS,
    );
    const [syncMap] = await SubtitleSyncMap.findAll({
      attributes: ['candidateSubtitleId', 'syncVerdict'],
      raw: true,
    });
    expect(syncMap).toEqual({
      candidateSubtitleId: pair.candidateSubtitle.id,
      syncVerdict: SubtitleSyncVerdict.SYNCED,
    });
  });

  it('spends nothing when a long budget window has room for one part only', async () => {
    setCredentialBudget(LONG_BUDGET_WINDOW_MS);
    const userConfig = await readAccountUserConfig();
    const pair = await createSyncPair();

    await syncPair({...pair, userConfig});

    expect(listDownloadedFileIds()).toEqual([]);
    expect(await countStoredFiles(pair.candidateSubtitle)).toBe(0);
    expect(await SubtitleSyncMap.count()).toBe(0);
  });

  it.each([
    ['spends nothing while the background share allows one download', 11, []],
    [
      'downloads both parts while the background share allows two',
      12,
      SITE_PART_FILE_IDS,
    ],
  ])('%s', async (_caseName, quotaRemainingCount, downloadedFileIds) => {
    opensubtitlesClient.readQuota = vi.fn(async () => ({
      credentialStatus: CredentialStatus.VALID,
      quotaRemainingCount,
      quotaAllowedCount: QUOTA_ALLOWED_COUNT,
      quotaResetAt: null,
    }));
    const userConfig = await readAccountUserConfig({
      listImprovementSwitchStates: {[SubtitleSource.OPENSUBTITLES]: true},
    });
    const pair = await createSyncPair();

    await syncPair({
      ...pair,
      userConfig,
      isViewerWaiting: false,
      isHashReference: true,
    });
    await drainBackgroundQueues();

    expect(listDownloadedFileIds()).toEqual(downloadedFileIds);
    expect(await countStoredFiles(pair.candidateSubtitle)).toBe(
      downloadedFileIds.length === 0 ? 0 : 1,
    );
  });

  it('checks every part up front and asks the spend check again before each part', async () => {
    const userConfig = await readAccountUserConfig({
      listImprovementSwitchStates: {[SubtitleSource.OPENSUBTITLES]: true},
    });
    const candidateSubtitle = await createMergedSubtitle();
    const canSpendCredential = vi.fn(async () => true);

    await downloadSubtitleFile({
      subtitle: await Subtitle.withScope('withStoredFile').findByPk(
        candidateSubtitle.id,
      ),
      videoContext: VIDEO_CONTEXT,
      cachedUserConfig: userConfig,
      isBackground: true,
      subtitleSourceRegistry,
      canSpendCredential,
    });

    expect(canSpendCredential.mock.calls).toEqual([
      [{callCount: SITE_PART_FILE_IDS.length}],
      [],
      [],
    ]);
    expect(listDownloadedFileIds()).toEqual(SITE_PART_FILE_IDS);
  });

  it('leaves the budget of a server path call to its shared key pool when it checks the parts', async () => {
    const userConfig = await userConfigCache.get(
      (await createUserConfig()).userConfig.id,
    );
    const candidateSubtitle = await createSubtitle({
      subtitleSource: sharedKeyClient.subtitleSource,
      siteFileId: SITE_PART_FILE_IDS.join('+'),
      sitePartFileIds: SITE_PART_FILE_IDS,
    });

    const subtitleDownload = await downloadSubtitleFile({
      subtitle: await Subtitle.withScope('withStoredFile').findByPk(
        candidateSubtitle.id,
      ),
      videoContext: VIDEO_CONTEXT,
      cachedUserConfig: userConfig,
      isBackground: false,
      subtitleSourceRegistry,
    });

    expect(subtitleDownload.subtitleMessage).toBeUndefined();
    expect(
      sharedKeyClient.downloadSubtitle.mock.calls.map(
        ([{siteFileId}, credential]) => [siteFileId, credential],
      ),
    ).toEqual(SITE_PART_FILE_IDS.map(siteFileId => [siteFileId, null]));
    expect(await countStoredFiles(candidateSubtitle)).toBe(1);
  });

  it('waits out a short credential window between the parts', async () => {
    setCredentialBudget(SHORT_BUDGET_WINDOW_MS);
    const userConfig = await readAccountUserConfig();
    const pair = await createSyncPair();

    await syncPair({...pair, userConfig});

    expect(listDownloadedFileIds()).toEqual(SITE_PART_FILE_IDS);
    expect(await countStoredFiles(pair.candidateSubtitle)).toBe(1);
  });

  it('stores no joined file and no map when one part fails to download', async () => {
    opensubtitlesClient.downloadSubtitle.mockImplementation(
      async ({siteFileId}) => {
        if (siteFileId === SECOND_PART_FILE_ID) {
          throw new SourceUnavailableError({
            subtitleSource: SubtitleSource.OPENSUBTITLES,
          });
        }
        return {
          fileBytes: strToU8(PART_SRTS.get(siteFileId)),
          fileNameHint: null,
          extractedEntryPath: null,
        };
      },
    );
    const userConfig = await readAccountUserConfig();
    const pair = await createSyncPair();

    await syncPair({...pair, userConfig});

    expect(listDownloadedFileIds()).toEqual(SITE_PART_FILE_IDS);
    expect(await countStoredFiles(pair.candidateSubtitle)).toBe(0);
    expect(await SubtitleSyncMap.count()).toBe(0);
  });

  it('stores no joined file when a part has no cue', async () => {
    opensubtitlesClient.downloadSubtitle.mockImplementation(
      async ({siteFileId}) => ({
        fileBytes: strToU8(
          siteFileId === SECOND_PART_FILE_ID ? '' : PART_SRTS.get(siteFileId),
        ),
        fileNameHint: null,
        extractedEntryPath: null,
      }),
    );
    const userConfig = await readAccountUserConfig();
    const pair = await createSyncPair();

    await syncPair({...pair, userConfig});

    expect(await countStoredFiles(pair.candidateSubtitle)).toBe(0);
    expect(await SubtitleSyncMap.count()).toBe(0);
  });

  it('downloads no part for a list-started job while the list improvement switch is off', async () => {
    const userConfig = await readAccountUserConfig();
    const pair = await createSyncPair();

    await syncPair({...pair, userConfig, isViewerWaiting: false});
    await drainBackgroundQueues();

    expect(listDownloadedFileIds()).toEqual([]);
    expect(await SubtitleSyncMap.count()).toBe(0);
  });

  it('downloads both parts for a list-started job of a hash reference once the list improvement switch is on', async () => {
    const userConfig = await readAccountUserConfig({
      listImprovementSwitchStates: {[SubtitleSource.OPENSUBTITLES]: true},
    });
    const pair = await createSyncPair();

    await syncPair({
      ...pair,
      userConfig,
      isViewerWaiting: false,
      isHashReference: true,
    });
    await drainBackgroundQueues();

    expect(listDownloadedFileIds()).toEqual(SITE_PART_FILE_IDS);
    expect(await SubtitleSyncMap.count()).toBe(1);
  });

  it('downloads no part for a list-started job of a name reference', async () => {
    const userConfig = await readAccountUserConfig({
      listImprovementSwitchStates: {[SubtitleSource.OPENSUBTITLES]: true},
    });
    const pair = await createSyncPair();

    await syncPair({
      ...pair,
      userConfig,
      isViewerWaiting: false,
      isHashReference: false,
    });
    await drainBackgroundQueues();

    expect(listDownloadedFileIds()).toEqual([]);
    expect(await SubtitleSyncMap.count()).toBe(0);
  });
});

describe('the original file route', () => {
  it('serves no CD1 + CD2 candidate, which only sync rows serve', async () => {
    const userConfig = await createAccountUserConfig();
    const candidateSubtitle = await createMergedSubtitle();

    const response = await requestAddonPath(
      toFilePath({
        ...toInstallParams(userConfig),
        videoId: MOVIE_ID,
        urlCode: candidateSubtitle.urlCode,
      }),
    );

    expect(response.statusCode).toBe(StatusCodes.NOT_FOUND);
    expect(listDownloadedFileIds()).toEqual([]);
  });
});

describe('the sync file route', () => {
  it('serves a CD1 + CD2 candidate synced against its reference', async () => {
    const userConfig = await createAccountUserConfig();
    const pair = await createSyncPair();

    const response = await requestAddonPath(
      toSyncFilePath({
        ...toInstallParams(userConfig),
        videoId: MOVIE_ID,
        urlCode: pair.candidateSubtitle.urlCode,
        referenceUrlCode: pair.referenceSubtitle.urlCode,
      }),
    );

    expect(response.statusCode).toBe(StatusCodes.OK);
    expect(listDownloadedFileIds()).toEqual(SITE_PART_FILE_IDS);
  });

  it('takes no CD1 + CD2 candidate as a reference', async () => {
    const userConfig = await createAccountUserConfig();
    const [candidateSubtitle, mergedSubtitle] = await Promise.all([
      createSubtitle({subtitleSource: SubtitleSource.YIFY}),
      createMergedSubtitle(),
    ]);

    const response = await requestAddonPath(
      toSyncFilePath({
        ...toInstallParams(userConfig),
        videoId: MOVIE_ID,
        urlCode: candidateSubtitle.urlCode,
        referenceUrlCode: mergedSubtitle.urlCode,
      }),
    );

    expect(response.statusCode).toBe(StatusCodes.NOT_FOUND);
  });
});
