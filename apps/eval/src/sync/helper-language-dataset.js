import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {groupBy, sortBy} from 'es-toolkit';
import {sha256} from 'melperjs/node';
import {buildFileFacts} from '@repo/subtitle-core/file-format/file-facts.js';
import {selectDialogueCues} from '@repo/subtitle-core/sync/dialogue-cues.js';
import {readJsonFile} from '../json-file.js';

export const HELPER_MANIFEST_FILE_NAME = 'manifest.json';
export const HELPER_LANGUAGE_CODE = 'eng';
export const MISSING_PATH_ERROR_CODE = 'ENOENT';

export class HelperDatasetIntegrityError extends Error {
  constructor(helperFileId, problem) {
    super(`The helper file ${helperFileId} ${problem}.`);
    this.name = 'HelperDatasetIntegrityError';
  }
}

const readHelperFileBytes = async ({helperDatasetRoot, manifestFile}) => {
  try {
    return await readFile(join(helperDatasetRoot, manifestFile.relativePath));
  } catch (error) {
    if (error.code === MISSING_PATH_ERROR_CODE) {
      throw new HelperDatasetIntegrityError(
        manifestFile.helperFileId,
        'is missing',
      );
    }
    throw error;
  }
};

const readHelperFile = async ({
  helperDatasetRoot,
  manifestFile,
  languageCode,
}) => {
  const bytes = await readHelperFileBytes({helperDatasetRoot, manifestFile});
  if (sha256(bytes) !== manifestFile.sha256) {
    throw new HelperDatasetIntegrityError(
      manifestFile.helperFileId,
      'differs from its manifest entry',
    );
  }
  const {fileFacts, parsedSubtitle} = buildFileFacts({
    bytes,
    fileNameHint: null,
    expectedLanguageCode: languageCode,
    fallbackFrameRate: null,
  });
  const {cues} = parsedSubtitle;
  return {
    caseCode: manifestFile.caseCode,
    helperFile: {
      candidateId: manifestFile.helperFileId,
      languageCode,
      isHelperFile: true,
      releaseNames: manifestFile.releaseNames,
      selectionRank: manifestFile.selectionRank,
      contentKey: fileFacts.contentKey,
      cues,
      dialogueCueCount: selectDialogueCues(cues, {hasText: true}).length,
    },
  };
};

export const readHelperLanguageDataset = async ({helperDatasetRoot}) => {
  const manifest = await readJsonFile(
    join(helperDatasetRoot, HELPER_MANIFEST_FILE_NAME),
  );
  const caseHelperFiles = await Promise.all(
    manifest.files.map(manifestFile =>
      readHelperFile({
        helperDatasetRoot,
        manifestFile,
        languageCode: manifest.languageCode,
      }),
    ),
  );
  const caseHelperFilesByCase = groupBy(
    caseHelperFiles,
    ({caseCode}) => caseCode,
  );
  return new Map(
    Object.entries(caseHelperFilesByCase).map(([caseCode, caseFiles]) => [
      caseCode,
      sortBy(
        caseFiles.map(({helperFile}) => helperFile),
        ['selectionRank'],
      ),
    ]),
  );
};
