import {getSubtitleSyncEngine} from '@repo/tooling/subtitle-sync/subtitle-sync-engines.js';
import {SYNC_ENGINE_OPTIONS} from '../constants/sync-engine-options.js';

export const loadSyncEngine = commandOptions =>
  getSubtitleSyncEngine({
    engine: commandOptions.engine,
    binaryPaths: Object.fromEntries(
      SYNC_ENGINE_OPTIONS.filter(({binaryOption}) => binaryOption !== null).map(
        ({value, binaryOption}) => [value, commandOptions[binaryOption]],
      ),
    ),
  });
