import {alignCuesEngine} from '@repo/subtitle-core/sync/align-cues.js';
import {SyncEngineName} from '../constants/sync-engine-name.js';

const TOOLING_ENGINES_MODULE =
  '@repo/tooling/subtitle-sync/subtitle-sync-engines.js';

export const loadSyncEngine = async commandOptions => {
  const engineName = commandOptions.engine;
  if (engineName === SyncEngineName.OWN_SPLIT) {
    return alignCuesEngine;
  }
  const {getSubtitleSyncEngine} = await import(TOOLING_ENGINES_MODULE);
  return getSubtitleSyncEngine({
    engine: engineName,
    binaryPaths: {
      [SyncEngineName.ALASS]: commandOptions['alass-binary'],
      [SyncEngineName.LAPSE]: commandOptions['lapse-binary'],
    },
  });
};
