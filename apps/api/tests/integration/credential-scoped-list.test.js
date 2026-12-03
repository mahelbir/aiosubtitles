import {strToU8} from 'fflate';
import {afterEach, describe, expect, it, vi} from 'vitest';
import {StatusCodes} from 'http-status-codes';
import {CredentialKind} from '@repo/shared/constants/credential.js';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {SubtitleFileOrigin} from '../../src/db/models/subtitle-file.js';
import {SubtitleVideoCandidate} from '../../src/db/models/subtitle-video-candidate.js';
import {Subtitle} from '../../src/db/models/subtitle.js';
import {computeUrlCode} from '../../src/lib/stremio-row/url-code.js';
import {drainBackgroundQueues} from '../../src/lib/subtitle-background/background-queues.js';
import {drainPendingSearches} from '../../src/lib/subtitle-search/search-subtitle-source.js';
import {createSubtitleSourceRegistry} from '../../src/lib/subtitle-sources/subtitle-source-clients.js';
import {persistSearchHits} from '../../src/lib/subtitle-store/persist-search-hits.js';
import {storeSubtitleFile} from '../../src/lib/subtitle-store/store-subtitle-file.js';
import {
  createStubVideoCatalog,
  requestAddonPath,
  toInstallParams,
  toInstallPath,
  toListPath,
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

const COMMUNITY = SubtitleSource.STREMIO_COMMUNITY_SUBTITLES;
const MOVIE_ID = 'tt0133093';
const URL_CODE_PATTERN = /\/([\da-f]{64})\.(?:srt|ass)$/;
const SYNC_URL_PATTERN =
  /\/subtitle-sync-files\/[^/]+\/([\da-f]{64})\/([\da-f]{64})\.(?:srt|ass)$/;

const communityClient = createFixtureSubtitleSourceClient({
  subtitleSource: COMMUNITY,
  credentialKinds: [CredentialKind.ACCESS_TOKEN],
  isSearchCredentialScoped: true,
  canSearchWithoutCredential: vi.fn(() => false),
  canDownloadWithoutCredential: vi.fn(() => false),
});

setTestAppOptions({
  subtitleSourceRegistry: createSubtitleSourceRegistry([communityClient]),
  videoCatalog: createStubVideoCatalog(),
});

afterEach(async () => {
  await drainPendingSearches();
  await drainBackgroundQueues();
});

function createTokenUserConfig(accessToken) {
  return createUserConfig({
    subtitleSourceSwitchStates: makeSwitchStatesOnly([COMMUNITY]),
    credentials: [
      {
        subtitleSource: COMMUNITY,
        credentialKind: CredentialKind.ACCESS_TOKEN,
        credentialSecret: {accessToken},
      },
    ],
  });
}

function makeCommunityHit(siteFileId) {
  return makeSubtitleSourceHit({
    subtitleSource: COMMUNITY,
    siteFileId,
    isQuotaCostly: true,
    releaseNames: ['The.Matrix.1999.1080p.BluRay.x264-AAA'],
  });
}

async function listUrlCodes(userConfig) {
  const response = await requestAddonPath(
    toListPath({...toInstallParams(userConfig), videoId: MOVIE_ID}),
  );
  expect(response.statusCode).toBe(StatusCodes.OK);
  return response
    .json()
    .subtitles.map(({url}) => url.match(URL_CODE_PATTERN)?.[1]);
}

function toUrlCode(searchHit) {
  return computeUrlCode({...searchHit, archiveEntryPath: ''});
}

describe('a credential-scoped source in the list', () => {
  it('lists each user only the hits of their own token', async () => {
    const firstHit = makeCommunityHit('first-user-hit');
    const secondHit = makeCommunityHit('second-user-hit');
    communityClient.searchSubtitles
      .mockReset()
      .mockResolvedValueOnce([firstHit])
      .mockResolvedValueOnce([secondHit]);
    const {userConfig: firstUser} = await createTokenUserConfig('token-one');
    const {userConfig: secondUser} = await createTokenUserConfig('token-two');

    const firstUrlCodes = await listUrlCodes(firstUser);
    const secondUrlCodes = await listUrlCodes(secondUser);

    expect(firstUrlCodes).toEqual([toUrlCode(firstHit)]);
    expect(secondUrlCodes).toEqual([toUrlCode(secondHit)]);
    expect(await Subtitle.count({where: {subtitleSource: COMMUNITY}})).toBe(2);
    expect(await SubtitleVideoCandidate.count()).toBe(0);
  });

  it('never takes a scoped hit the video does not link as an exact-name sync reference', async () => {
    const streamRelease = 'The.Matrix.1999.1080p.BluRay.x264-AAA';
    const scopedHit = makeCommunityHit('scoped-name-match');
    const linkedHit = {
      ...makeCommunityHit('linked-other-name'),
      releaseNames: ['The.Matrix.1999.720p.WEB-DL.x264-BBB'],
    };
    communityClient.searchSubtitles.mockReset().mockResolvedValue([scopedHit]);
    await Promise.all([
      persistSearchHits({
        videoId: MOVIE_ID,
        searchHits: [scopedHit],
        isCandidateLinked: false,
      }),
      persistSearchHits({videoId: MOVIE_ID, searchHits: [linkedHit]}),
    ]);
    const referenceCues = buildDialogueTrack();
    const [scopedSubtitle, linkedSubtitle] = await Promise.all(
      [
        [scopedHit, referenceCues],
        [linkedHit, delayCues(referenceCues, 1300)],
      ].map(async ([searchHit, fileCues]) => {
        const subtitle = await Subtitle.findOne({
          where: {urlCode: toUrlCode(searchHit)},
        });
        await storeSubtitleFile({
          subtitleId: subtitle.id,
          fileBytes: strToU8(toTrackSrt(fileCues)),
          fileNameHint: 'subtitle.srt',
          fileOrigin: SubtitleFileOrigin.DIRECT,
          expectedLanguageCode: searchHit.languageCode,
          fallbackFrameRate: null,
        });
        return subtitle;
      }),
    );
    const {userConfig} = await createTokenUserConfig('token-one');
    const listSyncUrlCodes = async () => {
      const response = await requestAddonPath(
        `${toInstallPath(toInstallParams(userConfig))}/subtitles/movie/${MOVIE_ID}/${new URLSearchParams({filename: `${streamRelease}.mkv`})}.json`,
      );
      expect(response.statusCode).toBe(StatusCodes.OK);
      return response
        .json()
        .subtitles.map(({url}) => url.match(SYNC_URL_PATTERN))
        .filter(Boolean)
        .map(([, urlCode, referenceUrlCode]) => ({urlCode, referenceUrlCode}));
    };

    const scopedSyncRows = await listSyncUrlCodes();
    await persistSearchHits({videoId: MOVIE_ID, searchHits: [scopedHit]});
    const linkedSyncRows = await listSyncUrlCodes();

    expect(scopedSyncRows).toEqual([]);
    expect(linkedSyncRows).toEqual([
      {
        urlCode: linkedSubtitle.urlCode,
        referenceUrlCode: scopedSubtitle.urlCode,
      },
    ]);
  });
});
