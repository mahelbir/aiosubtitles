import {attempt} from 'es-toolkit';
import PQueue from 'p-queue';
import {config} from '../../config/index.js';
import {createLogger} from '../logger.js';
import {
  SHUTDOWN_DRAIN_WINDOW_MS,
  SHUTDOWN_SETTLE_WINDOW_MS,
  waitForAbort,
} from '../shutdown-deadline.js';

export const BACKGROUND_QUEUE_SIZE_MAX = 500;

const SUBTITLE_SYNC_VIEWER_PRIORITY = 1;

const SUBTITLE_SYNC_LIST_PRIORITY = 0;

const SUBTITLE_SYNC_QUEUE_NAME = 'subtitle-sync';

const logger = createLogger('subtitle-background');
const backgroundQueues = new Map();
const droppedJobCounts = new Map();
const waitingJobKeys = new Set();
const trackedJobs = new Set();
let subtitleSyncQueue = null;
let isStopped = false;
let jobController = new AbortController();

export async function enqueueSubtitleSyncJob({jobId, isViewerWaiting, runJob}) {
  if (isStopped) {
    return;
  }
  const syncQueue = readSubtitleSyncQueue();
  if (syncQueue.size >= BACKGROUND_QUEUE_SIZE_MAX) {
    countDroppedJob(SUBTITLE_SYNC_QUEUE_NAME);
    return;
  }
  const queuedController = jobController;
  try {
    await syncQueue.add(() => runJob({signal: queuedController.signal}), {
      id: jobId,
      priority: isViewerWaiting
        ? SUBTITLE_SYNC_VIEWER_PRIORITY
        : SUBTITLE_SYNC_LIST_PRIORITY,
    });
  } catch (error) {
    if (!queuedController.signal.aborted) {
      logger.warn({err: error}, 'Subtitle sync job failed.');
    }
  }
}

export function raiseSubtitleSyncPriority(jobId) {
  attempt(() =>
    subtitleSyncQueue?.setPriority(jobId, SUBTITLE_SYNC_VIEWER_PRIORITY),
  );
}

export function trackBackgroundJob(runJob) {
  if (isStopped) {
    return Promise.resolve();
  }
  const trackedJob = Promise.resolve(
    runJob({signal: jobController.signal}),
  ).finally(() => {
    trackedJobs.delete(trackedJob);
  });
  trackedJobs.add(trackedJob);
  return trackedJob;
}

export function enqueueBackgroundJob({subtitleSource, jobKey, runJob}) {
  const backgroundJob = addBackgroundJob({subtitleSource, jobKey, runJob});
  backgroundJob?.catch(error => {
    logBackgroundJobFailure(subtitleSource, error);
  });
  return backgroundJob !== null;
}

export async function runBackgroundJob({subtitleSource, runJob}) {
  const backgroundJob = addBackgroundJob({subtitleSource, runJob});
  if (!backgroundJob) {
    return null;
  }
  try {
    return await backgroundJob;
  } catch (error) {
    logBackgroundJobFailure(subtitleSource, error);
    return null;
  }
}

function addBackgroundJob({subtitleSource, jobKey, runJob}) {
  if (isStopped || (jobKey && waitingJobKeys.has(jobKey))) {
    return null;
  }
  const backgroundQueue = readBackgroundQueue(subtitleSource);
  if (backgroundQueue.size >= BACKGROUND_QUEUE_SIZE_MAX) {
    countDroppedJob(subtitleSource);
    return null;
  }
  if (jobKey) {
    waitingJobKeys.add(jobKey);
  }
  return backgroundQueue.add(() => {
    waitingJobKeys.delete(jobKey);
    return runJob({signal: jobController.signal});
  });
}

function logBackgroundJobFailure(subtitleSource, error) {
  logger.warn(
    {subtitleSource, errorName: error?.name},
    'Background job failed.',
  );
}

export function readBackgroundQueueSizes() {
  return [
    ...backgroundQueues,
    ...(subtitleSyncQueue
      ? [[SUBTITLE_SYNC_QUEUE_NAME, subtitleSyncQueue]]
      : []),
  ].map(([queueName, backgroundQueue]) => ({
    queueName,
    waitingJobCount: backgroundQueue.size,
    runningJobCount: backgroundQueue.pending,
    droppedJobCount: droppedJobCounts.get(queueName) ?? 0,
  }));
}

export function stopBackgroundWork({signal}) {
  isStopped = true;
  const stoppedController = jobController;
  waitForAbort(signal).then(() => stoppedController.abort());
}

export async function drainBackgroundQueues({signal} = {}) {
  const isDrained = signal
    ? await Promise.race([
        waitForIdleQueues().then(() => true),
        waitForAbort(signal).then(() => false),
      ])
    : await waitWithin(waitForIdleQueues(), SHUTDOWN_DRAIN_WINDOW_MS);
  if (isDrained) {
    return;
  }
  abortBackgroundJobs();
  if (signal) {
    await waitWithin(waitForIdleQueues(), SHUTDOWN_SETTLE_WINDOW_MS);
  }
}

async function waitWithin(work, windowMs) {
  let windowTimer;
  const isDone = await Promise.race([
    work.then(() => true),
    new Promise(resolve => {
      windowTimer = setTimeout(resolve, windowMs, false);
    }),
  ]);
  clearTimeout(windowTimer);
  return isDone;
}

function abortBackgroundJobs() {
  for (const backgroundQueue of listQueues()) {
    backgroundQueue.clear();
  }
  waitingJobKeys.clear();
  jobController.abort();
  if (!isStopped) {
    jobController = new AbortController();
  }
  logger.warn('Background work stopped at the shutdown window.');
}

function readBackgroundQueue(subtitleSource) {
  if (!backgroundQueues.has(subtitleSource)) {
    backgroundQueues.set(subtitleSource, new PQueue({concurrency: 1}));
  }
  return backgroundQueues.get(subtitleSource);
}

function countDroppedJob(queueName) {
  const droppedJobCount = (droppedJobCounts.get(queueName) ?? 0) + 1;
  droppedJobCounts.set(queueName, droppedJobCount);
  logger.debug(
    {queueName, droppedJobCount},
    'Background job dropped at the queue cap.',
  );
}

function readSubtitleSyncQueue() {
  subtitleSyncQueue ??= new PQueue({
    concurrency: config.subtitleSyncConcurrency,
  });
  return subtitleSyncQueue;
}

function listQueues() {
  return subtitleSyncQueue
    ? [...backgroundQueues.values(), subtitleSyncQueue]
    : [...backgroundQueues.values()];
}

async function waitForIdleQueues() {
  while (hasQueuedWork()) {
    await Promise.all([
      ...listQueues().map(backgroundQueue => backgroundQueue.onIdle()),
      Promise.allSettled(trackedJobs),
    ]);
  }
}

function hasQueuedWork() {
  return (
    trackedJobs.size > 0 ||
    listQueues().some(
      backgroundQueue =>
        backgroundQueue.size > 0 || backgroundQueue.pending > 0,
    )
  );
}
