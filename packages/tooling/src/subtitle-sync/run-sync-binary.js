import {execFile} from 'node:child_process';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {promisify} from 'node:util';
import {sortBy} from 'es-toolkit';
import {dropBlankCueLines} from '@repo/subtitle-core/file-format/parse-subtitle.js';
import {renderSrtText} from '@repo/subtitle-core/file-format/render-subtitle.js';
import {IDENTITY_TIMING_MAP} from '@repo/subtitle-core/sync/timing-map.js';

const SYNC_FOLDER_PREFIX = 'aiosubtitles-subtitle-sync-';
const BINARY_OUTPUT_LIMIT_BYTES = 16 * 1024 * 1024;
const CUE_LABEL_PREFIX = 'Cue ';
const CUE_LABEL_PATTERN = /^Cue (\d+)$/;

const execFileAsync = promisify(execFile);

export const SUBTITLE_SYNC_BINARY_TIMEOUT_MS = 60_000;

export const toSyncCues = cues =>
  sortBy(
    cues
      .filter(({startMs, endMs}) => endMs > startMs)
      .map(cue => ({...cue, text: dropBlankCueLines(cue.text)})),
    ['startMs', 'endMs'],
  );

export const labelSyncCues = cues =>
  cues.map((cue, cueIndex) => ({
    ...cue,
    text: `${CUE_LABEL_PREFIX}${cueIndex}`,
  }));

export const readSyncCueLabel = ({text}) => {
  const labelMatch = CUE_LABEL_PATTERN.exec(text.trim());
  return labelMatch ? Number(labelMatch[1]) : null;
};

export const runSyncBinary = ({
  binaryPath,
  binaryArguments,
  signal,
  timeoutMs = SUBTITLE_SYNC_BINARY_TIMEOUT_MS,
}) =>
  execFileAsync(binaryPath, binaryArguments, {
    encoding: 'utf8',
    maxBuffer: BINARY_OUTPUT_LIMIT_BYTES,
    signal: AbortSignal.any([
      AbortSignal.timeout(timeoutMs),
      ...(signal ? [signal] : []),
    ]),
  });

export const runInSyncFolder = async (
  {candidateCues, referenceCues, signal},
  runEngine,
) => {
  signal?.throwIfAborted();
  if (candidateCues.length === 0 || referenceCues.length === 0) {
    return IDENTITY_TIMING_MAP;
  }
  const folderPath = await mkdtemp(join(tmpdir(), SYNC_FOLDER_PREFIX));
  try {
    const referencePath = join(folderPath, 'reference.srt');
    const candidatePath = join(folderPath, 'candidate.srt');
    await Promise.all([
      writeFile(referencePath, renderSrtText(labelSyncCues(referenceCues))),
      writeFile(candidatePath, renderSrtText(candidateCues)),
    ]);
    return await runEngine({folderPath, referencePath, candidatePath});
  } finally {
    await rm(folderPath, {recursive: true, force: true});
  }
};
