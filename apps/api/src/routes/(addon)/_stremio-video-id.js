import {z} from 'zod';
import {VIDEO_ID_LENGTH_MAX} from '../../lib/stremio-row/build-subtitle-url.js';
import {
  ANIME_VIDEO_ID_KINDS,
  IMDB_VIDEO_ID_PREFIX,
} from '../../lib/video-catalog/parse-video-id.js';

const STREMIO_VIDEO_ID_PATTERN = new RegExp(
  `^(${IMDB_VIDEO_ID_PREFIX}\\d+(:\\d+){0,2}|(${ANIME_VIDEO_ID_KINDS.join('|')}):\\d+(:\\d+)?)$`,
);

export const stremioVideoIdField = z
  .string()
  .max(VIDEO_ID_LENGTH_MAX)
  .regex(STREMIO_VIDEO_ID_PATTERN);
