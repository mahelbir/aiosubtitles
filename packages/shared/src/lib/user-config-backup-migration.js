import {isPlainObject} from 'es-toolkit';
import {createVersionMigration} from './version-migration.js';

function addSubtitleOptions(backup) {
  return isPlainObject(backup.userConfig)
    ? {
        ...backup,
        userConfig: {
          subtitleNotePlacements: {
            'hearing-impaired': 'last',
            forced: 'last',
            'machine-translated': 'last',
          },
          shouldKeepAssStyling: false,
          ...backup.userConfig,
        },
      }
    : backup;
}

export const userConfigBackupMigration = createVersionMigration([
  addSubtitleOptions,
]);
