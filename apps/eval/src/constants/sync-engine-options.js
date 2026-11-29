import {SubtitleSyncEngine} from '@repo/tooling/subtitle-sync/subtitle-sync-engines.js';

const BINARY_OPTION_BY_ENGINE = new Map([
  [SubtitleSyncEngine.ALASS, 'alass-binary'],
  [SubtitleSyncEngine.LAPSE, 'lapse-binary'],
]);

export const SYNC_ENGINE_OPTIONS = SubtitleSyncEngine.toList({
  extra: syncEngine => ({
    binaryOption: BINARY_OPTION_BY_ENGINE.get(syncEngine.value) ?? null,
  }),
});
