import {BackgroundJob, BackgroundJobRunner} from 'background-job';
import {config} from '../config/index.js';
import {expireSubtitleStore} from '../lib/subtitle-store/expire-subtitle-store.js';

const SUBTITLE_STORE_EXPIRY_DELAY_MS = 3600000;

export default async function (fastify) {
  class SubtitleStoreExpiryJob extends BackgroundJob {
    async execute() {
      try {
        const expiredCounts = await expireSubtitleStore({
          now: new Date(),
          videoCandidateTtl: config.subtitleSearchCacheStaleTtl,
          subtitleFileTtl: config.subtitleFileStoreTtl,
          subtitleFileStoreSizeMax: config.subtitleFileStoreSizeMax,
        });
        fastify.log.info(expiredCounts, 'Subtitle store expired.');
      } catch (error) {
        fastify.log.error(
          {errorName: error.name},
          'Subtitle store expiry failed.',
        );
      }
    }
  }

  class SubtitleStoreExpiryRunner extends BackgroundJobRunner {
    constructor() {
      super('subtitle-store-expiry');
    }

    async getExecutableJobs() {
      return [
        {
          id: 1,
          jobClass: SubtitleStoreExpiryJob,
          initParams: null,
          delayMs: SUBTITLE_STORE_EXPIRY_DELAY_MS,
        },
      ];
    }
  }

  fastify.startRunner(new SubtitleStoreExpiryRunner());
}
