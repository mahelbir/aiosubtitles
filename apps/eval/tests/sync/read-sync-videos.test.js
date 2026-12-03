import {rm} from 'node:fs/promises';
import {afterAll, beforeAll, describe, expect, it} from 'vitest';
import {readSyncVideos} from '../../src/sync/read-sync-videos.js';
import {copySyncAtlasFixture} from '../support/sync-atlas-fixture.js';

let atlasRoot;
let syncVideos;

beforeAll(async () => {
  atlasRoot = await copySyncAtlasFixture();
  syncVideos = await readSyncVideos({atlasRoot});
});

afterAll(async () => {
  await rm(atlasRoot, {recursive: true, force: true});
});

describe('readSyncVideos', () => {
  it('keeps the stream file name of each video', () => {
    const video = syncVideos.find(({videoCode}) => videoCode === 'V90');
    expect(video.videoFilename).toBe('Fixture.Show.S01E01.1080p.WEB-FAKE.mkv');
  });

  it('gives each candidate its stored language and a content key', () => {
    const syncCandidates = syncVideos.flatMap(({candidates}) => candidates);
    expect(syncCandidates.length).toBeGreaterThan(0);
    for (const syncCandidate of syncCandidates) {
      expect(syncCandidate.languageCode).toBe('tur');
      expect(syncCandidate.contentKey).toEqual(expect.any(String));
    }
    expect(
      new Set(syncCandidates.map(({contentKey}) => contentKey)).size,
    ).toBeGreaterThan(1);
  });
});
