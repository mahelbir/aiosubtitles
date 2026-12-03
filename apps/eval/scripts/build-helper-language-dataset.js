import {copyFile, mkdir, readFile, readdir} from 'node:fs/promises';
import {isAbsolute, join} from 'node:path';
import {parseArgs} from 'node:util';
import {groupBy} from 'es-toolkit';
import {sha256} from 'melperjs/node';
import {
  MISSING_PATH_ERROR_CODE,
  readJsonFile,
  writeJsonFile,
} from '../src/json-file.js';
import {
  HELPER_LANGUAGE_CODE,
  HELPER_MANIFEST_FILE_NAME,
} from '../src/sync/helper-language-dataset.js';

const HELPER_DATASET_VERSION = 1;
const HELPER_SELECTION_RULE =
  'Only files the trial marked valid are kept. At most 10 files per case, never from OpenSubtitles: exact-name hits first; then, in rounds, hits of the same source family from another release group; then, in rounds, any hit. In every round the source with the fewest picks and a release name not yet picked comes first, and site packs come last.';
const SELECTION_RANK_DIGITS = 2;
const HELPER_FILE_EXTENSION = '.srt';
const PATH_OPTION_NAMES = ['trial-downloads', 'output'];

const parseBuilderArgs = argv => {
  const {values: builderOptions} = parseArgs({
    args: argv,
    options: {
      'trial-downloads': {type: 'string'},
      output: {type: 'string'},
    },
    strict: true,
    allowPositionals: false,
  });
  for (const optionName of PATH_OPTION_NAMES) {
    if (!isAbsolute(builderOptions[optionName] ?? '')) {
      throw new Error(`--${optionName} must be an absolute path.`);
    }
  }
  return {
    trialDownloadsPath: builderOptions['trial-downloads'],
    outputRoot: builderOptions.output,
  };
};

const isFolderEmpty = async folderPath => {
  try {
    return (await readdir(folderPath)).length === 0;
  } catch (error) {
    if (error.code === MISSING_PATH_ERROR_CODE) {
      return true;
    }
    throw error;
  }
};

const copyHelperFile = async ({outputRoot, trialDownload, selectionRank}) => {
  const {caseCode} = trialDownload;
  const rankCode = String(selectionRank).padStart(SELECTION_RANK_DIGITS, '0');
  const relativePath = `${caseCode}/${rankCode}${HELPER_FILE_EXTENSION}`;
  const helperFilePath = join(outputRoot, relativePath);
  await mkdir(join(outputRoot, caseCode), {recursive: true});
  await copyFile(trialDownload.filePath, helperFilePath);
  return {
    caseCode,
    helperFileId: `${caseCode}/h${rankCode}`,
    relativePath,
    subtitleSource: trialDownload.subtitleSource,
    releaseNames: trialDownload.releaseNames,
    isSitePack: trialDownload.isSitePack,
    sha256: sha256(await readFile(helperFilePath)),
    selectionRank,
  };
};

export const buildHelperLanguageDataset = async ({
  trialDownloadsPath,
  outputRoot,
}) => {
  if (!(await isFolderEmpty(outputRoot))) {
    throw new Error('--output must be an empty folder.');
  }
  const trialDownloads = await readJsonFile(trialDownloadsPath);
  const trialDownloadsByCase = groupBy(
    trialDownloads.filter(({isFileValid}) => isFileValid === true),
    ({caseCode}) => caseCode,
  );
  const manifestFiles = await Promise.all(
    Object.values(trialDownloadsByCase).flatMap(caseDownloads =>
      caseDownloads.map((trialDownload, index) =>
        copyHelperFile({outputRoot, trialDownload, selectionRank: index + 1}),
      ),
    ),
  );
  await writeJsonFile(join(outputRoot, HELPER_MANIFEST_FILE_NAME), {
    datasetVersion: HELPER_DATASET_VERSION,
    languageCode: HELPER_LANGUAGE_CODE,
    selectionRule: HELPER_SELECTION_RULE,
    files: manifestFiles,
  });
  return manifestFiles.length;
};

if (import.meta.main) {
  try {
    const helperFileCount = await buildHelperLanguageDataset(
      parseBuilderArgs(process.argv.slice(2)),
    );
    process.stdout.write(`Wrote ${helperFileCount} helper files.\n`);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  }
}
