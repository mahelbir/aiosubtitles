import {describe, expect, it} from 'vitest';
import {SubtitleFile} from '../../src/db/models/subtitle-file.js';
import {recordSubtitleFileUse} from '../../src/lib/subtitle-store/subtitle-file-use.js';
import {createSubtitle, createSubtitleFile} from '../helpers/factories.js';

const HOUR_MS = 3600000;

async function createFileUsedAt(fileLastUsedAt) {
  const subtitle = await createSubtitle();
  await createSubtitleFile(subtitle, {fileLastUsedAt});
  return subtitle;
}

async function readLastUse(subtitleId) {
  const {fileLastUsedAt} = await SubtitleFile.findByPk(subtitleId, {
    attributes: ['fileLastUsedAt'],
  });
  return fileLastUsedAt;
}

describe('recordSubtitleFileUse', () => {
  it('moves the last use of a file used more than a day ago to now', async () => {
    const subtitle = await createFileUsedAt(
      new Date(Date.now() - 25 * HOUR_MS),
    );
    const recordedAfter = Date.now();

    await recordSubtitleFileUse([subtitle.id]);

    expect((await readLastUse(subtitle.id)).getTime()).toBeGreaterThanOrEqual(
      recordedAfter,
    );
  });

  it('leaves the last use of a file used within the day as it is', async () => {
    const fileLastUsedAt = new Date(Date.now() - 23 * HOUR_MS);
    const subtitle = await createFileUsedAt(fileLastUsedAt);

    await recordSubtitleFileUse([subtitle.id]);

    expect(await readLastUse(subtitle.id)).toEqual(fileLastUsedAt);
  });

  it('dates a newly stored file as used at its fetch', async () => {
    const subtitle = await createSubtitle();
    const subtitleFile = await createSubtitleFile(subtitle);

    expect(await readLastUse(subtitle.id)).toEqual(subtitleFile.fileFetchedAt);
  });
});
