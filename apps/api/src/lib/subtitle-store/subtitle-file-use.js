import {uniq} from 'es-toolkit';
import {Op} from 'sequelize';
import {SubtitleFile} from '../../db/models/subtitle-file.js';
import {createLogger} from '../logger.js';

const SUBTITLE_FILE_USE_INTERVAL_MS = 86400000;

const logger = createLogger('subtitle-store');

export async function recordSubtitleFileUse(subtitleIds) {
  if (subtitleIds.length === 0) {
    return;
  }
  const usedAt = new Date();
  try {
    await SubtitleFile.update(
      {fileLastUsedAt: usedAt},
      {
        where: {
          subtitleId: uniq(subtitleIds),
          fileLastUsedAt: {
            [Op.lt]: new Date(usedAt.getTime() - SUBTITLE_FILE_USE_INTERVAL_MS),
          },
        },
      },
    );
  } catch (error) {
    logger.warn(
      {errorName: error.name},
      'Subtitle file use could not be recorded.',
    );
  }
}
