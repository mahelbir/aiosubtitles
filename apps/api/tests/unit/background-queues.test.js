import {describe, expect, it} from 'vitest';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {
  drainBackgroundQueues,
  runBackgroundJob,
  stopBackgroundWork,
  trackBackgroundJob,
} from '../../src/lib/subtitle-background/background-queues.js';

describe('background queues', () => {
  it('answers the result of a job run on the queue of its source', async () => {
    await expect(
      runBackgroundJob({
        subtitleSource: SubtitleSource.YIFY,
        runJob: async ({signal}) => ({isAborted: signal.aborted}),
      }),
    ).resolves.toEqual({isAborted: false});
  });

  it('answers null for a queued job that fails', async () => {
    await expect(
      runBackgroundJob({
        subtitleSource: SubtitleSource.YIFY,
        runJob: async () => {
          throw new Error('The download failed.');
        },
      }),
    ).resolves.toBeNull();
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

  it('runs no queued or tracked job once background work stops', async () => {
    stopBackgroundWork({signal: new AbortController().signal});
    let hasJobRun = false;
    const markJobRun = async () => {
      hasJobRun = true;
    };

    const queuedResult = await runBackgroundJob({
      subtitleSource: SubtitleSource.YIFY,
      runJob: markJobRun,
    });
    await trackBackgroundJob(markJobRun);

    expect(queuedResult).toBeNull();
    expect(hasJobRun).toBe(false);
  });
});
