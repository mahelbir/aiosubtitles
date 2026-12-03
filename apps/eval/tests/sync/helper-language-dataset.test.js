import {createHash} from 'node:crypto';
import {
  appendFile,
  cp,
  mkdtemp,
  readFile,
  rm,
  writeFile,
} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, describe, expect, it} from 'vitest';
import {
  HelperDatasetIntegrityError,
  readHelperLanguageDataset,
} from '../../src/sync/helper-language-dataset.js';

const FIXTURE_ROOT = join(
  import.meta.dirname,
  '..',
  'fixtures',
  'helper-language-mini',
);

const copiedDatasetRoots = [];

afterEach(async () => {
  await Promise.all(
    copiedDatasetRoots
      .splice(0)
      .map(copiedDatasetRoot =>
        rm(copiedDatasetRoot, {recursive: true, force: true}),
      ),
  );
});

const copyFixture = async () => {
  const helperDatasetRoot = await mkdtemp(join(tmpdir(), 'eval-helper-'));
  copiedDatasetRoots.push(helperDatasetRoot);
  await cp(FIXTURE_ROOT, helperDatasetRoot, {recursive: true});
  return helperDatasetRoot;
};

const readFixtureFilePath = async (helperDatasetRoot, helperFileId) => {
  const manifest = JSON.parse(
    await readFile(join(helperDatasetRoot, 'manifest.json'), 'utf8'),
  );
  const {relativePath} = manifest.files.find(
    helperFile => helperFile.helperFileId === helperFileId,
  );
  return join(helperDatasetRoot, relativePath);
};

const copyFixtureWithChangedFile = async helperFileId => {
  const helperDatasetRoot = await copyFixture();
  await appendFile(
    await readFixtureFilePath(helperDatasetRoot, helperFileId),
    '\n',
  );
  return helperDatasetRoot;
};

const copyFixtureWithMissingFile = async helperFileId => {
  const helperDatasetRoot = await copyFixture();
  await rm(await readFixtureFilePath(helperDatasetRoot, helperFileId));
  return helperDatasetRoot;
};

describe('readHelperLanguageDataset', () => {
  it('reads every file of a case in selection order with cues and a content key', async () => {
    const {helperFilesByCase} = await readHelperLanguageDataset({
      helperDatasetRoot: FIXTURE_ROOT,
    });
    const helperFiles = helperFilesByCase.get('V90');
    expect(helperFiles.map(({candidateId}) => candidateId)).toEqual([
      'V90/h01',
      'V90/h02',
    ]);
    expect(helperFiles[0]).toMatchObject({
      languageCode: 'eng',
      isHelperFile: true,
      releaseNames: ['Fixture.Show.S01E01.1080p.WEB-HELPER'],
      selectionRank: 1,
      dialogueCueCount: 5,
    });
    expect(helperFiles[0].cues.length).toBeGreaterThan(0);
    expect(helperFiles[0].contentKey).toEqual(expect.any(String));
    expect(helperFiles[0].contentKey).not.toBe(helperFiles[1].contentKey);
  });

  it('gives the SHA-256 of the manifest bytes it read', async () => {
    const manifestBytes = await readFile(join(FIXTURE_ROOT, 'manifest.json'));
    const {manifestSha256} = await readHelperLanguageDataset({
      helperDatasetRoot: FIXTURE_ROOT,
    });
    expect(manifestSha256).toBe(
      createHash('sha256').update(manifestBytes).digest('hex'),
    );
  });

  it("takes each helper file's language from the manifest", async () => {
    const helperDatasetRoot = await copyFixture();
    const manifestPath = join(helperDatasetRoot, 'manifest.json');
    const manifest = JSON.parse(await readFile(manifestPath, 'utf8'));
    await writeFile(
      manifestPath,
      JSON.stringify({...manifest, languageCode: 'fre'}),
    );
    const {helperFilesByCase} = await readHelperLanguageDataset({
      helperDatasetRoot,
    });
    expect(
      helperFilesByCase.get('V90').map(({languageCode}) => languageCode),
    ).toEqual(['fre', 'fre']);
  });

  it('refuses a file whose bytes differ from the manifest', async () => {
    const helperDatasetRoot = await copyFixtureWithChangedFile('V90/h02');
    await expect(
      readHelperLanguageDataset({helperDatasetRoot}),
    ).rejects.toThrow(HelperDatasetIntegrityError);
  });

  it('refuses a missing file and names only its helper file id', async () => {
    const helperDatasetRoot = await copyFixtureWithMissingFile('V90/h01');
    const readError = await readHelperLanguageDataset({
      helperDatasetRoot,
    }).catch(error => error);
    expect(readError).toBeInstanceOf(HelperDatasetIntegrityError);
    expect(readError.message).toContain('V90/h01');
    expect(readError.message).not.toContain(helperDatasetRoot);
    expect(readError.message).not.toContain('01.srt');
    expect(readError.message).not.toContain('Fixture.Show');
  });
});
