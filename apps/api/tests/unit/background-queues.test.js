import {describe, expect, it, vi} from 'vitest';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {
  drainBackgroundQueues,
  enqueueBackgroundJob,
  stopBackgroundWork,
  trackBackgroundJob,
} from '../../src/lib/subtitle-background/background-queues.js';

const logger = vi.hoisted(() => ({
  debug: vi.fn(),
  warn: vi.fn(),
}));

vi.mock('../../src/lib/logger.js', () => ({createLogger: () => logger}));

describe('background queues', () => {
  it('runs a queued job on the queue of its source with a live signal', async () => {
    const jobSignals = [];

    const isQueued = enqueueBackgroundJob({
      subtitleSource: SubtitleSource.YIFY,
      runJob: async ({signal}) => {
        jobSignals.push(signal.aborted);
      },
    });
    await drainBackgroundQueues();

    expect(isQueued).toBe(true);
    expect(jobSignals).toEqual([false]);
  });

  it('logs a queued job that fails without failing the queue', async () => {
    logger.warn.mockClear();

    enqueueBackgroundJob({
      subtitleSource: SubtitleSource.YIFY,
      runJob: async () => {
        throw new Error('The download failed.');
      },
    });
    await drainBackgroundQueues();

    expect(logger.warn).toHaveBeenCalledWith(
      {subtitleSource: SubtitleSource.YIFY, errorName: 'Error'},
      'Background job failed.',
    );
  });

  it('waits for a tracked job when the queues drain', async () => {
    let finishJob;
    let isJobDone = false;
    void trackBackgroundJob(
      () =>
        new Promise(resolve => {
          finishJob = () => {
            isJobDone = true;
            resolve();
          };
        }),
    );
    setTimeout(() => finishJob(), 50);

    await drainBackgroundQueues();

    expect(isJobDone).toBe(true);
  });

  it('logs no failure for a queued job the shutdown window clears', async () => {
    let hasClearedJobRun = false;
    enqueueBackgroundJob({
      subtitleSource: SubtitleSource.YIFY,
      runJob: ({signal}) =>
        new Promise(resolve => {
          signal.addEventListener('abort', () => resolve(null), {once: true});
        }),
    });
    enqueueBackgroundJob({
      subtitleSource: SubtitleSource.YIFY,
      runJob: async () => {
        hasClearedJobRun = true;
      },
    });
    logger.warn.mockClear();

    await drainBackgroundQueues({signal: AbortSignal.abort()});

    expect(hasClearedJobRun).toBe(false);
    expect(logger.warn).not.toHaveBeenCalledWith(
      expect.anything(),
      'Background job failed.',
    );
    expect(logger.warn).toHaveBeenCalledWith(
      'Background work stopped at the shutdown window.',
    );
  });

  it('runs no queued or tracked job once background work stops', async () => {
    stopBackgroundWork({signal: new AbortController().signal});
    let hasJobRun = false;
    const markJobRun = async () => {
      hasJobRun = true;
    };

    const isQueued = enqueueBackgroundJob({
      subtitleSource: SubtitleSource.YIFY,
      runJob: markJobRun,
    });
    await trackBackgroundJob(markJobRun);

    expect(isQueued).toBe(false);
    expect(hasJobRun).toBe(false);
  });
});
