import {Enum} from 'enum-plus';
import {alignCuesEngine} from '@repo/subtitle-core/sync/align-cues.js';
import {createAlassEngine} from './run-alass.js';
import {createLapseEngine} from './run-lapse.js';

export const SubtitleSyncEngine = Enum({
  OWN_SPLIT: {value: 'own-split'},
  ALASS: {value: 'alass'},
  LAPSE: {value: 'lapse'},
});

const BINARY_ENGINE_FACTORIES = new Map([
  [SubtitleSyncEngine.ALASS, createAlassEngine],
  [SubtitleSyncEngine.LAPSE, createLapseEngine],
]);

export const getSubtitleSyncEngine = ({engine, binaryPaths = {}}) => {
  if (engine === SubtitleSyncEngine.OWN_SPLIT) {
    return alignCuesEngine;
  }
  const createEngine = BINARY_ENGINE_FACTORIES.get(engine);
  if (!createEngine) {
    throw new Error(`Unknown subtitle sync engine: ${engine}.`);
  }
  const binaryPath = binaryPaths[engine];
  if (!binaryPath) {
    throw new Error(`The ${engine} sync engine needs a binary path.`);
  }
  return createEngine({binaryPath});
};
