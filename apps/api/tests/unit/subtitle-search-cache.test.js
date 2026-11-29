import {beforeEach, describe, expect, it, vi} from 'vitest';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {
  SUBTITLE_SEARCH_FAILURE_TTL,
  readSearchCacheEntries,
  toSearchCacheParts,
  writeSearchCacheEntries,
} from '../../src/lib/subtitle-search/subtitle-search-cache.js';
import {createFixtureSubtitleSourceClient} from '../helpers/fixture-subtitle-source.js';

const {mockedConfig, mockedPipeline, mockedRedis} = vi.hoisted(() => {
  const pipeline = {set: vi.fn(), exec: vi.fn(async () => [])};
  return {
    mockedConfig: {subtitleSearchCacheTtl: 0},
    mockedPipeline: pipeline,
    mockedRedis: {
      defineCommand: vi.fn(),
      mget: vi.fn(),
      pipeline: vi.fn(() => pipeline),
    },
  };
});

vi.mock('../../src/config/index.js', () => ({config: mockedConfig}));
vi.mock('../../src/redis/index.js', () => ({redis: mockedRedis}));

const VIDEO_HASH = '0123456789abcdef';
const NOW_MS = Date.UTC(2026, 10, 29, 12, 0, 0);
const SEARCH_CACHE_PARTS = 'thesubtitledb:tt0133093:eng';

beforeEach(() => {
  mockedPipeline.set.mockClear();
});

describe('a search cache window of zero', () => {
  it('reads a stored entry as missing', async () => {
    mockedRedis.mget.mockResolvedValueOnce([
      JSON.stringify({searchFetchedAt: NOW_MS}),
    ]);

    expect(await readSearchCacheEntries([SEARCH_CACHE_PARTS], NOW_MS)).toEqual([
      null,
    ]);
  });

  it('writes no entry', async () => {
    await writeSearchCacheEntries([SEARCH_CACHE_PARTS], NOW_MS);

    expect(mockedPipeline.set).not.toHaveBeenCalled();
  });

  it('still writes a failed search, for the failure window', async () => {
    await writeSearchCacheEntries([SEARCH_CACHE_PARTS], NOW_MS, {
      isSearchFailed: true,
    });

    expect(mockedPipeline.set.mock.calls).toEqual([
      [
        `subtitle-search-cache:v1:${SEARCH_CACHE_PARTS}`,
        JSON.stringify({searchFetchedAt: NOW_MS, isSearchFailed: true}),
        'EX',
        SUBTITLE_SEARCH_FAILURE_TTL,
      ],
    ]);
  });

  it('still reads a failed search as held back within the failure window', async () => {
    const failedEntry = {searchFetchedAt: NOW_MS, isSearchFailed: true};
    mockedRedis.mget.mockResolvedValueOnce([JSON.stringify(failedEntry)]);

    expect(
      await readSearchCacheEntries([SEARCH_CACHE_PARTS], NOW_MS + 1000),
    ).toEqual([failedEntry]);
  });
});

describe('toSearchCacheParts', () => {
  it('leaves the video hash out for a hash-blind source', () => {
    expect(
      toSearchCacheParts({
        client: createFixtureSubtitleSourceClient(),
        subtitleSource: SubtitleSource.THESUBTITLEDB,
        videoId: 'tt0944947:1:2',
        languageCode: 'tur',
        videoHash: VIDEO_HASH,
      }),
    ).toBe('thesubtitledb:tt0944947:1:2:tur');
  });

  it('adds the video hash for a hash-sensitive source', () => {
    expect(
      toSearchCacheParts({
        client: createFixtureSubtitleSourceClient({
          isSearchHashSensitive: true,
        }),
        subtitleSource: SubtitleSource.THESUBTITLEDB,
        videoId: 'tt0944947:1:2',
        languageCode: 'tur',
        videoHash: VIDEO_HASH,
      }),
    ).toBe(`thesubtitledb:tt0944947:1:2:tur:${VIDEO_HASH}`);
  });

  it('leaves a missing video hash out for a hash-sensitive source', () => {
    expect(
      toSearchCacheParts({
        client: createFixtureSubtitleSourceClient({
          isSearchHashSensitive: true,
        }),
        subtitleSource: SubtitleSource.THESUBTITLEDB,
        videoId: 'tt0133093',
        languageCode: 'eng',
        videoHash: null,
      }),
    ).toBe('thesubtitledb:tt0133093:eng');
  });
});
