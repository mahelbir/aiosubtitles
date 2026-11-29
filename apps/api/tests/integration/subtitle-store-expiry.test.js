import {describe, expect, it, onTestFinished, vi} from 'vitest';
import {SubtitleFile} from '../../src/db/models/subtitle-file.js';
import {SubtitleReferenceComparison} from '../../src/db/models/subtitle-reference-comparison.js';
import {SubtitleSyncMap} from '../../src/db/models/subtitle-sync-map.js';
import {SubtitleVideoCandidate} from '../../src/db/models/subtitle-video-candidate.js';
import {Subtitle} from '../../src/db/models/subtitle.js';
import {expireSubtitleStore} from '../../src/lib/subtitle-store/expire-subtitle-store.js';
import {
  createReferenceComparison,
  createSubtitle,
  createSubtitleFile,
  createSubtitleFiles,
  createSubtitleLinks,
  createSubtitleSyncMap,
  createSubtitles,
  createVideoCandidate,
} from '../helpers/factories.js';
import {countSubtitleDependents} from '../helpers/subtitle-dependents.js';

const DAY_MS = 86400000;
const NOW = new Date('2026-11-29T12:00:00.000Z');
const STORE_TTL = 30 * 86400;
const UNCAPPED_STORE_SIZE = Number.MAX_SAFE_INTEGER;
const BATCH_OVERFLOW_COUNT = 1001;

const daysAgo = dayCount => new Date(NOW.getTime() - dayCount * DAY_MS);

function expire(options = {}) {
  return expireSubtitleStore({
    now: NOW,
    subtitleCandidateStoreTtl: STORE_TTL,
    subtitleFileStoreTtl: STORE_TTL,
    subtitleFileStoreSizeMax: UNCAPPED_STORE_SIZE,
    ...options,
  });
}

async function readCandidateVideoIds() {
  const candidates = await SubtitleVideoCandidate.findAll({
    attributes: ['videoId'],
    raw: true,
  });
  return candidates.map(({videoId}) => videoId).toSorted();
}

async function readFileSubtitleIds() {
  const subtitleFiles = await SubtitleFile.findAll({
    attributes: ['subtitleId'],
    raw: true,
  });
  return subtitleFiles.map(({subtitleId}) => subtitleId).toSorted();
}

async function readComparisonPairs() {
  const comparisons = await SubtitleReferenceComparison.findAll({
    attributes: ['candidateSubtitleId', 'referenceSubtitleId'],
    raw: true,
  });
  return comparisons.map(
    ({candidateSubtitleId, referenceSubtitleId}) =>
      `${candidateSubtitleId}>${referenceSubtitleId}`,
  );
}

async function readSyncMapPairs() {
  const syncMaps = await SubtitleSyncMap.findAll({
    attributes: ['candidateSubtitleId', 'referenceSubtitleId'],
    raw: true,
  });
  return syncMaps.map(
    ({candidateSubtitleId, referenceSubtitleId}) =>
      `${candidateSubtitleId}>${referenceSubtitleId}`,
  );
}

async function readSubtitleIds() {
  const subtitles = await Subtitle.findAll({attributes: ['id'], raw: true});
  return subtitles.map(({id}) => id).toSorted();
}

async function createUsedFiles(lastUseDayCounts) {
  return Promise.all(
    lastUseDayCounts.map(async dayCount => {
      const subtitle = await createSubtitle();
      const subtitleFile = await createSubtitleFile(subtitle, {
        fileLastUsedAt: daysAgo(dayCount),
      });
      return {subtitle, storedBytes: subtitleFile.fileContent.length};
    }),
  );
}

function touchAfterFirstBatchRead(model, touch) {
  const readBatch = model.findAll.bind(model);
  const findAllSpy = vi
    .spyOn(model, 'findAll')
    .mockImplementationOnce(async options => {
      const batchRows = await readBatch(options);
      await touch();
      return batchRows;
    });
  onTestFinished(() => findAllSpy.mockRestore());
}

async function createPack({siteFileId, entryPaths, packValues = {}}) {
  const packSubtitle = await createSubtitle({
    siteFileId,
    isSitePack: true,
    ...packValues,
  });
  const innerSubtitles = await Promise.all(
    entryPaths.map(archiveEntryPath =>
      createSubtitle({
        siteFileId,
        archiveEntryPath,
        siteMetadataUpdatedAt: daysAgo(40),
      }),
    ),
  );
  return {packSubtitle, innerSubtitles};
}

describe('the subtitle store expiry', () => {
  it('deletes a candidate no search has seen for the candidate TTL and keeps a newer one', async () => {
    const subtitle = await createSubtitle();
    await createVideoCandidate(subtitle, {
      videoId: 'tt0000031',
      candidateLastSeenAt: daysAgo(31),
    });
    await createVideoCandidate(subtitle, {
      videoId: 'tt0000029',
      candidateLastSeenAt: daysAgo(29),
    });

    await expire();

    expect(await readCandidateVideoIds()).toEqual(['tt0000029']);
  });

  it('deletes every expired candidate, past one batch', async () => {
    const subtitle = await createSubtitle();
    await SubtitleVideoCandidate.bulkCreate(
      Array.from({length: BATCH_OVERFLOW_COUNT}, (_, index) => ({
        videoId: `tt${String(index).padStart(7, '0')}`,
        subtitleId: subtitle.id,
        candidateFirstSeenAt: daysAgo(40),
        candidateLastSeenAt: daysAgo(31),
      })),
    );

    await expire();

    expect(await SubtitleVideoCandidate.count()).toBe(0);
  });

  it('keeps a candidate a search sees again after its batch was picked', async () => {
    const subtitle = await createSubtitle();
    await createVideoCandidate(subtitle, {
      videoId: 'tt0000031',
      candidateLastSeenAt: daysAgo(31),
    });
    touchAfterFirstBatchRead(SubtitleVideoCandidate, () =>
      SubtitleVideoCandidate.update(
        {candidateLastSeenAt: NOW},
        {where: {subtitleId: subtitle.id}},
      ),
    );

    await expire();

    expect(await readCandidateVideoIds()).toEqual(['tt0000031']);
  });

  it('deletes a file unused for the file TTL with every comparison drawn from it', async () => {
    const [{subtitle: unusedSubtitle}, {subtitle: usedSubtitle}] =
      await createUsedFiles([31, 29]);
    const referenceSubtitle = await createSubtitle();
    await Promise.all([
      createReferenceComparison(unusedSubtitle, usedSubtitle),
      createReferenceComparison(usedSubtitle, unusedSubtitle),
      createReferenceComparison(usedSubtitle, referenceSubtitle),
    ]);

    await expire();

    expect(await readFileSubtitleIds()).toEqual([usedSubtitle.id]);
    expect(await readComparisonPairs()).toEqual([
      `${usedSubtitle.id}>${referenceSubtitle.id}`,
    ]);
  });

  it('deletes a file unused for the file TTL with every sync map drawn from it', async () => {
    const [{subtitle: unusedSubtitle}, {subtitle: usedSubtitle}] =
      await createUsedFiles([31, 29]);
    const referenceSubtitle = await createSubtitle();
    await Promise.all([
      createSubtitleSyncMap(unusedSubtitle, usedSubtitle),
      createSubtitleSyncMap(usedSubtitle, unusedSubtitle),
      createSubtitleSyncMap(usedSubtitle, referenceSubtitle),
    ]);

    await expire();

    expect(await readFileSubtitleIds()).toEqual([usedSubtitle.id]);
    expect(await readSyncMapPairs()).toEqual([
      `${usedSubtitle.id}>${referenceSubtitle.id}`,
    ]);
  });

  it('deletes the sync maps of a file trimmed for the size cap', async () => {
    const [oldest, middle, newest] = await createUsedFiles([3, 2, 1]);
    await createSubtitleSyncMap(newest.subtitle, oldest.subtitle);

    await expire({
      subtitleFileStoreSizeMax: middle.storedBytes + newest.storedBytes,
    });

    expect(await readSyncMapPairs()).toEqual([]);
  });

  it('deletes every expired file, past one batch', async () => {
    const subtitles = await createSubtitles(BATCH_OVERFLOW_COUNT);
    await createSubtitleFiles(subtitles, {fileLastUsedAt: daysAgo(31)});

    await expire();

    expect(await SubtitleFile.count()).toBe(0);
  });

  it('keeps a file used after its batch was picked', async () => {
    const [{subtitle}] = await createUsedFiles([31]);
    touchAfterFirstBatchRead(SubtitleFile, () =>
      SubtitleFile.update(
        {fileLastUsedAt: NOW},
        {where: {subtitleId: subtitle.id}},
      ),
    );

    await expire();

    expect(await readFileSubtitleIds()).toEqual([subtitle.id]);
  });

  it('deletes the least recently used files until the store fits its size cap', async () => {
    const [oldest, middle, newest] = await createUsedFiles([3, 2, 1]);
    await createReferenceComparison(oldest.subtitle, newest.subtitle);

    await expire({
      subtitleFileStoreSizeMax: middle.storedBytes + newest.storedBytes,
    });

    expect(await readFileSubtitleIds()).toEqual(
      [middle.subtitle.id, newest.subtitle.id].toSorted(),
    );
    expect(await readComparisonPairs()).toEqual([]);
  });

  it('keeps deleting past one file while the store is still over its size cap', async () => {
    const [, middle, newest] = await createUsedFiles([3, 2, 1]);

    await expire({
      subtitleFileStoreSizeMax: middle.storedBytes + newest.storedBytes - 1,
    });

    expect(await readFileSubtitleIds()).toEqual([newest.subtitle.id]);
  });

  it('keeps trimming past one batch while the store is over its size cap', async () => {
    const subtitles = await createSubtitles(BATCH_OVERFLOW_COUNT);
    await createSubtitleFiles(subtitles, {fileLastUsedAt: daysAgo(1)});

    await expire({subtitleFileStoreSizeMax: 1});

    expect(await SubtitleFile.count()).toBe(0);
  });

  it('trims only down to the size cap when two passes run at once', async () => {
    const usedFiles = await createUsedFiles([6, 5, 4, 3, 2, 1]);
    const keptFiles = usedFiles.slice(3);
    const subtitleFileStoreSizeMax = keptFiles.reduce(
      (storeBytes, {storedBytes}) => storeBytes + storedBytes,
      0,
    );

    await Promise.all([
      expire({subtitleFileStoreSizeMax}),
      expire({subtitleFileStoreSizeMax}),
    ]);

    expect(await readFileSubtitleIds()).toEqual(
      keptFiles.map(({subtitle}) => subtitle.id).toSorted(),
    );
  });

  it('deletes a subtitle left with no candidate and no file once its metadata outlives the candidate TTL, with its links', async () => {
    const subtitle = await createSubtitle({siteMetadataUpdatedAt: daysAgo(31)});
    await createSubtitleLinks(subtitle);

    await expire();

    expect(await readSubtitleIds()).toEqual([]);
    expect(await countSubtitleDependents(subtitle.id)).toMatchObject({
      aliasCount: 0,
      hashMatchCount: 0,
      bindingCount: 0,
    });
  });

  it('deletes every orphan subtitle, past one batch', async () => {
    await createSubtitles(BATCH_OVERFLOW_COUNT, {
      siteMetadataUpdatedAt: daysAgo(31),
    });

    await expire();

    expect(await Subtitle.count()).toBe(0);
  });

  it('deletes a subtitle whose last candidate and file expire in the same pass', async () => {
    const subtitle = await createSubtitle({siteMetadataUpdatedAt: daysAgo(31)});
    await createVideoCandidate(subtitle, {candidateLastSeenAt: daysAgo(31)});
    await createSubtitleFile(subtitle, {fileLastUsedAt: daysAgo(31)});

    await expire();

    expect(await readSubtitleIds()).toEqual([]);
  });

  it('keeps a subtitle that still has a candidate, a file, or metadata newer than the candidate TTL', async () => {
    const [withCandidate, withFile, recentlySeen] = await Promise.all([
      createSubtitle({siteMetadataUpdatedAt: daysAgo(31)}),
      createSubtitle({siteMetadataUpdatedAt: daysAgo(31)}),
      createSubtitle({siteMetadataUpdatedAt: daysAgo(29)}),
    ]);
    await Promise.all([
      createVideoCandidate(withCandidate, {candidateLastSeenAt: daysAgo(1)}),
      createSubtitleFile(withFile, {fileLastUsedAt: daysAgo(1)}),
    ]);

    await expire();

    expect(await readSubtitleIds()).toEqual(
      [withCandidate.id, withFile.id, recentlySeen.id].toSorted(),
    );
  });

  it('keeps a subtitle a search refreshes after its batch was picked', async () => {
    const subtitle = await createSubtitle({siteMetadataUpdatedAt: daysAgo(31)});
    touchAfterFirstBatchRead(Subtitle, () =>
      Subtitle.update({siteMetadataUpdatedAt: NOW}, {where: {id: subtitle.id}}),
    );

    await expire();

    expect(await readSubtitleIds()).toEqual([subtitle.id]);
  });

  it('keeps the entries of a pack whose row still lives, with or without a file', async () => {
    const {packSubtitle, innerSubtitles} = await createPack({
      siteFileId: 'living-pack',
      entryPaths: ['Show.S01E01.srt', 'Show.S01E02.srt'],
    });
    await createVideoCandidate(packSubtitle);

    await expire();

    expect(await readSubtitleIds()).toEqual(
      [packSubtitle.id, ...innerSubtitles.map(({id}) => id)].toSorted(),
    );
  });

  it('deletes the entries left without a file once their pack row is gone', async () => {
    await createPack({
      siteFileId: 'gone-pack',
      entryPaths: ['Show.S01E01.srt', 'Show.S01E02.srt'],
      packValues: {siteMetadataUpdatedAt: daysAgo(31)},
    });

    await expire();

    expect(await readSubtitleIds()).toEqual([]);
  });

  it('stops before its first batch once its signal aborts', async () => {
    const subtitle = await createSubtitle();
    await createVideoCandidate(subtitle, {candidateLastSeenAt: daysAgo(31)});

    await expect(expire({signal: AbortSignal.abort()})).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(await SubtitleVideoCandidate.count()).toBe(1);
  });
});
