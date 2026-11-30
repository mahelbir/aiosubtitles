import {existsSync, mkdtempSync, readFileSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {afterEach, beforeEach, vi} from 'vitest';

const FIXTURE_FOLDER = fileURLToPath(
  new URL('../../fixtures/sync-engines/', import.meta.url),
);

export const FAKE_ALASS_PATH = join(FIXTURE_FOLDER, 'fake-alass.js');
export const FAKE_LAPSE_PATH = join(FIXTURE_FOLDER, 'fake-lapse.js');

export const cueTrackOf = ({cueCount = 20, firstStartMs = 2000} = {}) =>
  Array.from({length: cueCount}, (_, cueIndex) => ({
    startMs: firstStartMs + cueIndex * 3000,
    endMs: firstStartMs + cueIndex * 3000 + 1800,
    text: `Line ${cueIndex}`,
  }));

export const useFakeSyncBinary = () => {
  const recording = {folderPath: null};
  beforeEach(() => {
    recording.folderPath = mkdtempSync(join(tmpdir(), 'fake-sync-binary-'));
    vi.stubEnv(
      'SUBTITLE_SYNC_FIXTURE_RECORD_PATH',
      join(recording.folderPath, 'arguments.jsonl'),
    );
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    rmSync(recording.folderPath, {recursive: true, force: true});
  });
  const readRuns = () => {
    const recordPath = join(recording.folderPath, 'arguments.jsonl');
    return existsSync(recordPath)
      ? readFileSync(recordPath, 'utf8')
          .trim()
          .split('\n')
          .map(line => JSON.parse(line))
      : [];
  };
  return {
    readRuns,
    haveTemporaryFilesGone: () =>
      readRuns().every(runArguments => !existsSync(dirname(runArguments[0]))),
  };
};
