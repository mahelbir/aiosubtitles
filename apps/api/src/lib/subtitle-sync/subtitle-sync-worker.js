import {alignCuesEngine} from '@repo/subtitle-core/sync/align-cues.js';
import {
  SUBTITLE_SYNC_FIT_THRESHOLDS,
  checkSyncFit,
} from '@repo/subtitle-core/sync/check-sync-fit.js';
import {applyTimingMap} from '@repo/subtitle-core/sync/timing-map.js';

export async function alignSubtitleSync({
  candidateCues,
  referenceCues,
  hasReferenceText,
}) {
  try {
    const timingMap = await alignCuesEngine({
      candidateCues,
      referenceCues,
      hasReferenceText,
    });
    const {isSynced, coverage, residualP90Ms} = checkSyncFit({
      correctedCues: applyTimingMap(candidateCues, timingMap),
      referenceCues,
      hasReferenceText,
      thresholds: SUBTITLE_SYNC_FIT_THRESHOLDS,
    });
    return {
      isEngineFailed: false,
      timingMap,
      isSynced,
      coverage,
      residualP90Ms,
    };
  } catch (error) {
    return {isEngineFailed: true, engineErrorName: error?.name ?? null};
  }
}
