import {animeLists} from '../lib/video-catalog/anime-lists.js';
import {readCatalogMeta} from '../lib/video-catalog/catalog-meta.js';
import {resolveKitsuVideo} from '../lib/video-catalog/kitsu-mapping.js';

const SHIPPED_VIDEO_CATALOG = {
  readCatalogMeta,
  resolveKitsuVideo,
  findImdbAnimeVideo: animeLists.findImdbAnimeVideo,
  findAnimeKitsuId: animeLists.findAnimeKitsuId,
};

export function getVideoCatalog({videoCatalog}) {
  return videoCatalog ?? SHIPPED_VIDEO_CATALOG;
}
