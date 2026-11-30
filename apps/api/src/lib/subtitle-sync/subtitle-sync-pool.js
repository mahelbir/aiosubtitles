import {Piscina} from 'piscina';

const SUBTITLE_SYNC_WORKER_URL = new URL(
  './subtitle-sync-worker.js',
  import.meta.url,
);

const SUBTITLE_SYNC_TASK_NAME = 'alignSubtitleSync';

const SUBTITLE_SYNC_THREAD_IDLE_MS = 60000;

let subtitleSyncPool = null;

export function openSubtitleSyncPool({threadCount}) {
  subtitleSyncPool ??= new Piscina({
    filename: SUBTITLE_SYNC_WORKER_URL.href,
    name: SUBTITLE_SYNC_TASK_NAME,
    minThreads: 0,
    maxThreads: threadCount,
    idleTimeout: SUBTITLE_SYNC_THREAD_IDLE_MS,
  });
}

export async function closeSubtitleSyncPool() {
  const closingPool = subtitleSyncPool;
  subtitleSyncPool = null;
  await closingPool?.destroy();
}

export function runSubtitleSyncTask(syncTask, {signal}) {
  if (!subtitleSyncPool) {
    return Promise.reject(new Error('The subtitle sync pool is closed.'));
  }
  return subtitleSyncPool.run(syncTask, {signal});
}
