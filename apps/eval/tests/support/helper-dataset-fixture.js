import {mkdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {sha256} from 'melperjs/node';
import {renderSrtText} from '@repo/subtitle-core/file-format/render-subtitle.js';
import {buildTruthPairs} from '../sync/helpers/sync-cues.js';

export const HELPER_FIXTURE_FILE_IDS = ['V90/h01', 'V90/h02'];
export const HELPER_FIXTURE_RELEASE_NAME =
  'Fixture.Show.S01E01.720p.HDTV-HELPER';
const EXACT_RELEASE_NAME = 'Fixture.Show.S01E01.1080p.WEB-FAKE';
const ENGLISH_WORDS = ['ship', 'harbour', 'storm', 'captain', 'sail', 'deck'];

export const toEnglishCues = (truthPairs, wordOffset) =>
  truthPairs.map(([startMs, endMs], index) => ({
    startMs,
    endMs,
    text: `${ENGLISH_WORDS[(index + wordOffset) % ENGLISH_WORDS.length]} ${index}`,
  }));

const HELPER_FILE_SPECS = [
  {
    helperFileId: 'V90/h01',
    relativePath: 'V90/01.srt',
    releaseNames: [EXACT_RELEASE_NAME],
    srtText: renderSrtText(toEnglishCues(buildTruthPairs(81), 0)),
    selectionRank: 1,
  },
  {
    helperFileId: 'V90/h02',
    relativePath: 'V90/02.srt',
    releaseNames: [HELPER_FIXTURE_RELEASE_NAME],
    srtText: renderSrtText(toEnglishCues(buildTruthPairs(80), 3)),
    selectionRank: 2,
  },
];

export const writeHelperDataset = async helperDatasetRoot => {
  await mkdir(join(helperDatasetRoot, 'V90'), {recursive: true});
  await Promise.all(
    HELPER_FILE_SPECS.map(({relativePath, srtText}) =>
      writeFile(join(helperDatasetRoot, relativePath), srtText, 'utf8'),
    ),
  );
  await writeFile(
    join(helperDatasetRoot, 'manifest.json'),
    JSON.stringify({
      datasetVersion: 1,
      languageCode: 'eng',
      selectionRule: 'fixture',
      files: HELPER_FILE_SPECS.map(({srtText, ...helperFileSpec}) => ({
        caseCode: 'V90',
        subtitleSource: 'subdl',
        isSitePack: false,
        sha256: sha256(Buffer.from(srtText, 'utf8')),
        ...helperFileSpec,
      })),
    }),
  );
};

export const readReportSection = (reportText, sectionTitle) =>
  reportText.split(`## ${sectionTitle}`)[1]?.split('\n## ')[0] ?? '';
