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

function addSubtitleSyncOptions(backup) {
  return isPlainObject(backup.userConfig)
    ? {
        ...backup,
        userConfig: {
          subtitleLanguageLimit: 10,
          isSubtitleSyncEnabled: true,
          subtitleSyncLanguageLimit: 3,
          ...backup.userConfig,
        },
      }
    : backup;
}

export const userConfigBackupMigration = createVersionMigration([
  addSubtitleOptions,
  addSubtitleSyncOptions,
]);
