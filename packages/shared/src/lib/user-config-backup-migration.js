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
  if (!isPlainObject(backup.userConfig)) {
    return backup;
  }
  const subtitleLanguageLimit = backup.userConfig.subtitleLanguageLimit ?? 10;
  return {
    ...backup,
    userConfig: {
      subtitleLanguageLimit,
      isSubtitleSyncEnabled: true,
      subtitleSyncLanguageLimit:
        typeof subtitleLanguageLimit === 'number'
          ? Math.min(3, subtitleLanguageLimit)
          : 3,
      ...backup.userConfig,
    },
  };
}

function addSubtitleSyncHelperLanguage(backup) {
  return isPlainObject(backup.userConfig)
    ? {
        ...backup,
        userConfig: {
          subtitleSyncHelperLanguage: 'eng',
          ...backup.userConfig,
        },
      }
    : backup;
}

export const userConfigBackupMigration = createVersionMigration([
  addSubtitleOptions,
  addSubtitleSyncOptions,
  addSubtitleSyncHelperLanguage,
]);
