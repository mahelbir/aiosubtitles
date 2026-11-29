import {join} from 'node:path';
import {Enum} from 'enum-plus';
import {z} from 'zod';
import {
  SUBTITLE_SYNC_RATES,
  toTimingMap,
} from '@repo/subtitle-core/sync/timing-map.js';
import {runInSyncFolder, runSyncBinary, toSyncCues} from './run-sync-binary.js';

export const LapseMode = Enum({
  AUTO: {value: 'auto'},
  OLS: {value: 'ols'},
  NOSPLIT: {value: 'nosplit'},
  SPLIT: {value: 'split'},
});

const LAPSE_UNSURE_EXIT_CODE = 3;
const PRINTED_RATIO_TOLERANCE = 1e-5;

const getLapseReportSchema = cueCount =>
  z
    .object({
      cues: z.literal(cueCount),
      ratio: z.number().positive(),
      splits: z.array(z.int().positive().lt(cueCount)),
      offsets: z.array(z.int()).min(1),
    })
    .refine(({splits, offsets}) => offsets.length === splits.length + 1, {
      message: 'Every part needs one offset',
    });

const readLapseStdout = async runLapse => {
  try {
    return (await runLapse()).stdout;
  } catch (error) {
    if (error.code === LAPSE_UNSURE_EXIT_CODE) {
      return error.stdout;
    }
    throw error;
  }
};

const toSyncRate = ratio =>
  SUBTITLE_SYNC_RATES.find(
    syncRate => Math.abs(syncRate - ratio) <= PRINTED_RATIO_TOLERANCE,
  ) ?? ratio;

const toLapseTimingMap = (stdout, candidateCues) => {
  const {ratio, splits, offsets} = getLapseReportSchema(
    candidateCues.length,
  ).parse(JSON.parse(stdout.trim().split('\n').at(-1)));
  const [firstShiftMs, ...splitShifts] = offsets;
  return toTimingMap({
    rate: toSyncRate(ratio),
    pieces: [
      {startMs: 0, shiftMs: firstShiftMs},
      ...splits.map((cueIndex, splitIndex) => ({
        startMs: candidateCues[cueIndex].startMs,
        shiftMs: splitShifts[splitIndex],
      })),
    ],
  });
};

export const createLapseEngine =
  ({binaryPath, mode = LapseMode.AUTO}) =>
  async ({candidateCues, referenceCues, signal}) => {
    const syncCandidateCues = toSyncCues(candidateCues).filter(
      ({text}) => text.trim() !== '',
    );
    return runInSyncFolder(
      {
        candidateCues: syncCandidateCues,
        referenceCues: toSyncCues(referenceCues),
        signal,
      },
      async ({folderPath, referencePath, candidatePath}) => {
        const stdout = await readLapseStdout(() =>
          runSyncBinary({
            binaryPath,
            binaryArguments: [
              referencePath,
              candidatePath,
              mode,
              '--output',
              join(folderPath, 'output.srt'),
              '--no-backup',
              '--no-sidecar',
              '--no-cache',
              '--quiet',
              '--json',
            ],
            signal,
          }),
        );
        return toLapseTimingMap(stdout, syncCandidateCues);
      },
    );
  };
