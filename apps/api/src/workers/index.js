import animeListsRefresh from './anime-lists-refresh.js';
import subtitleBackgroundWork from './subtitle-background-work.js';
import subtitleStoreExpiry from './subtitle-store-expiry.js';

export default [
  {
    worker: subtitleBackgroundWork,
    args: [],
  },
  {
    worker: animeListsRefresh,
    args: [],
  },
  {
    worker: subtitleStoreExpiry,
    args: [],
  },
];
