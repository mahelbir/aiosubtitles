import {readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {median, minBy, sortBy} from 'es-toolkit';
import {parseSubtitleText} from '@repo/subtitle-core/file-format/parse-subtitle.js';
import {
  SUBTITLE_SYNC_RATES,
  toTimingMap,
} from '@repo/subtitle-core/sync/timing-map.js';
import {
  labelSyncCues,
  readSyncCueLabel,
  runInSyncFolder,
  runSyncBinary,
  toSyncCues,
} from './run-sync-binary.js';

const SHIFT_AGREEMENT_MS = 20;

const readMovedPairs = (outputText, candidateCues) => {
  const movedPairs = parseSubtitleText({text: outputText}).cues.flatMap(
    movedCue => {
      const cueIndex = readSyncCueLabel(movedCue);
      return cueIndex === null || cueIndex >= candidateCues.length
        ? []
        : [
            {
              cueIndex,
              startMs: candidateCues[cueIndex].startMs,
              movedStartMs: movedCue.startMs,
            },
          ];
    },
  );
  if (movedPairs.length === 0) {
    throw new Error('alass wrote no cue of its input.');
  }
  return sortBy(movedPairs, ['cueIndex']);
};

const toResiduals = (movedPairs, rate) =>
  movedPairs.map(({startMs, movedStartMs}) => movedStartMs - startMs * rate);

const toPieceGroups = residuals =>
  residuals.reduce((pieceGroups, residualMs, pairIndex) => {
    const lastGroup = pieceGroups.at(-1);
    if (
      lastGroup &&
      Math.abs(residualMs - residuals[pairIndex - 1]) <= SHIFT_AGREEMENT_MS
    ) {
      lastGroup.residuals.push(residualMs);
    } else {
      pieceGroups.push({fromIndex: pairIndex, residuals: [residualMs]});
    }
    return pieceGroups;
  }, []);

export const toMovedTimingMap = movedPairs => {
  const rate = minBy(
    SUBTITLE_SYNC_RATES,
    syncRate => toPieceGroups(toResiduals(movedPairs, syncRate)).length,
  );
  return toTimingMap({
    rate,
    pieces: toPieceGroups(toResiduals(movedPairs, rate)).map(
      ({fromIndex, residuals}) => ({
        startMs: movedPairs[fromIndex].startMs,
        shiftMs: median(residuals),
      }),
    ),
  });
};

export const createAlassEngine =
  ({binaryPath, splitPenalty = 7}) =>
  async ({candidateCues, referenceCues, signal}) => {
    const syncCandidateCues = toSyncCues(candidateCues);
    return runInSyncFolder(
      {
        candidateCues: labelSyncCues(syncCandidateCues),
        referenceCues: toSyncCues(referenceCues),
        signal,
      },
      async ({folderPath, referencePath, candidatePath}) => {
        const outputPath = join(folderPath, 'output.srt');
        await runSyncBinary({
          binaryPath,
          binaryArguments: [
            referencePath,
            candidatePath,
            outputPath,
            '--split-penalty',
            String(splitPenalty),
          ],
          signal,
        });
        return toMovedTimingMap(
          readMovedPairs(await readFile(outputPath, 'utf8'), syncCandidateCues),
        );
      },
    );
  };
