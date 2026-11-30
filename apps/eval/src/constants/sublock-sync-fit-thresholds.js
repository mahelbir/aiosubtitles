import {SUBTITLE_SYNC_FIT_THRESHOLDS} from '@repo/subtitle-core/sync/check-sync-fit.js';

export const SUBLOCK_SYNC_FIT_THRESHOLDS = {
  ...SUBTITLE_SYNC_FIT_THRESHOLDS,
  coverage: 0.84,
  meanGroupCost: 2.35,
  residualP90Ms: 500,
};
