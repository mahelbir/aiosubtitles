import animeListsRefresh from './anime-lists-refresh.js';
import subtitleBackgroundWork from './subtitle-background-work.js';

export default [
  {
    worker: subtitleBackgroundWork,
    args: [],
  },
  {
    worker: animeListsRefresh,
    args: [],
  },
];
