import {BackgroundJob, BackgroundJobRunner} from 'background-job';
import {animeLists} from '../lib/video-catalog/anime-lists.js';

const ANIME_LISTS_REFRESH_DELAY_MS = 21600000;

export default async function (fastify) {
  class AnimeListsRefreshJob extends BackgroundJob {
    async execute() {
      await animeLists.refreshAnimeLists();
    }
  }

  class AnimeListsRefreshRunner extends BackgroundJobRunner {
    constructor() {
      super('anime-lists-refresh');
    }

    async getExecutableJobs() {
      return [
        {
          id: 1,
          jobClass: AnimeListsRefreshJob,
          initParams: null,
          delayMs: ANIME_LISTS_REFRESH_DELAY_MS,
        },
      ];
    }
  }

  fastify.startRunner(new AnimeListsRefreshRunner());
}
