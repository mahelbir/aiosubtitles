import {mkdir, readFile, writeFile} from 'node:fs/promises';
import {dirname} from 'node:path';
import {renderSrtText} from '@repo/subtitle-core/file-format/render-subtitle.js';
import {atlasPaths} from '../../src/corpus/atlas-paths.js';
import {
  buildTruthPairs,
  shiftCues,
  toSpokenCues,
} from '../sync/helpers/sync-cues.js';
import {changeLocalJson, copyAtlasFixture} from './atlas-fixture.js';

export const SYNC_FIXTURE_SHIFT_MS = 2000;

const FITS_RAW_SHA256 = 'a1'.repeat(32);
const SHIFTED_RAW_SHA256 = 'a3'.repeat(32);
const SHIFTED_CANDIDATE_ID = 'V90/c3';
const TIER_TWO_RELEASE_NAME = 'Fixture.Show.S01E01.1080p.WEB-OTHER';

export const SYNC_FIXTURE_PRIVATE_FRAGMENTS = [
  TIER_TWO_RELEASE_NAME,
  'V90/c',
  'V92/c',
  FITS_RAW_SHA256,
  SHIFTED_RAW_SHA256,
  '1111111111111111',
  '2222222222222222',
  '://',
  'auth=',
];

const writeBlob = async (atlasRoot, sha256, text) => {
  const blobPath = atlasPaths.frozenBlob(atlasRoot, sha256);
  await mkdir(dirname(blobPath), {recursive: true});
  await writeFile(blobPath, text, 'utf8');
};

export const copySyncAtlasFixture = async () => {
  const atlasRoot = await copyAtlasFixture();
  const truthPairs = buildTruthPairs(80);
  const truthCues = toSpokenCues(truthPairs);
  const casePath = atlasPaths.caseJson(atlasRoot, 'V90');
  const caseJson = JSON.parse(await readFile(casePath, 'utf8'));
  caseJson.truth.cues = truthPairs;
  caseJson.candidates = caseJson.candidates.map(candidate =>
    candidate.id === SHIFTED_CANDIDATE_ID
      ? {...candidate, expectedClass: 'constant'}
      : candidate,
  );
  await Promise.all([
    changeLocalJson(atlasRoot, 'V90', localJson => {
      Object.assign(localJson.candidates[SHIFTED_CANDIDATE_ID], {
        rowId: `[TheSubtitleDB] ✓ Ücretsiz | ${TIER_TWO_RELEASE_NAME}`,
        timeFamily: 'f1',
      });
    }),
    writeFile(casePath, JSON.stringify(caseJson)),
    writeBlob(atlasRoot, FITS_RAW_SHA256, renderSrtText(truthCues)),
    writeBlob(
      atlasRoot,
      SHIFTED_RAW_SHA256,
      renderSrtText(shiftCues(truthCues, SYNC_FIXTURE_SHIFT_MS)),
    ),
  ]);
  return atlasRoot;
};
