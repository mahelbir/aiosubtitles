import {join} from 'node:path';

export const EVAL_APP_ROOT = join(import.meta.dirname, '..');
export const METRICS_PATH = join(EVAL_APP_ROOT, 'metrics.md');
export const METRICS_LOCK_PATH = join(EVAL_APP_ROOT, 'metrics.lock');
export const SYNC_METRICS_PATH = join(EVAL_APP_ROOT, 'sync-metrics.md');
export const SYNC_METRICS_LOCK_PATH = join(EVAL_APP_ROOT, 'sync-metrics.lock');
export const SYNC_METRICS_V2_PATH = join(EVAL_APP_ROOT, 'sync-metrics-v2.md');
export const SYNC_METRICS_V2_LOCK_PATH = join(
  EVAL_APP_ROOT,
  'sync-metrics-v2.lock',
);
export const METRICS_LOCK_PAIRS = Object.freeze([
  {metricsPath: METRICS_PATH, lockPath: METRICS_LOCK_PATH},
  {metricsPath: SYNC_METRICS_PATH, lockPath: SYNC_METRICS_LOCK_PATH},
  {metricsPath: SYNC_METRICS_V2_PATH, lockPath: SYNC_METRICS_V2_LOCK_PATH},
]);
export const REPORTS_DIR = join(EVAL_APP_ROOT, 'reports');
export const SYNC_OUT_DIR = join(EVAL_APP_ROOT, '.out', 'sync');
export const CODENAMES_LOCAL_PATH = join(EVAL_APP_ROOT, 'codenames.local.json');
export const EVAL_SOURCE_TREE_PATH = 'apps/eval/src';
export const SUBTITLE_CORE_SOURCE_TREE_PATH = 'packages/subtitle-core/src';
export const SYNC_ENGINE_SOURCE_TREE_PATH = 'apps/eval/src/sync/engines';
