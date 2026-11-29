import fp from 'fastify-plugin';
import {config} from '../config/index.js';
import {startShutdownDeadline} from '../lib/shutdown-deadline.js';
import {
  drainBackgroundQueues,
  stopBackgroundWork,
} from '../lib/subtitle-background/background-queues.js';
import {
  closeSubtitleSyncPool,
  openSubtitleSyncPool,
} from '../lib/subtitle-sync/subtitle-sync-pool.js';

export default fp(
  async function backgroundWorkPlugin(fastify) {
    openSubtitleSyncPool({threadCount: config.subtitleSyncConcurrency});

    fastify.addHook('preClose', async () => {
      stopBackgroundWork({signal: startShutdownDeadline()});
    });

    fastify.addHook('onClose', async () => {
      await drainBackgroundQueues({signal: startShutdownDeadline()});
      await closeSubtitleSyncPool();
    });
  },
  {name: 'background-work', dependencies: ['db', 'redis']},
);
