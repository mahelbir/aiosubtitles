import {z} from 'zod';
import {ADDON_MANIFEST_VERSION} from '../constants/app.js';
import {USER_CONFIG_BACKUP_FORMAT} from '../constants/user-config.js';
import {userConfigBackupMigration} from '../lib/user-config-backup-migration.js';
import {getCrossFieldIssueCheck, isoDateTimeField} from './common.js';
import {
  getSubtitleSyncLanguageLimitCheck,
  strictCredentialListField,
  userConfigPreferenceFields,
} from './user-config.js';

const NOT_A_BACKUP_MESSAGE = 'This is not an AIOSubtitles configuration file';

const ADDON_MANIFEST_VERSION_LENGTH_MAX = 32;

const addonManifestVersionField = z
  .string()
  .min(1)
  .max(ADDON_MANIFEST_VERSION_LENGTH_MAX);

function toNewerBackupMessage(addonManifestVersion) {
  return addonManifestVersionField.safeParse(addonManifestVersion).success
    ? `This file comes from AIOSubtitles ${addonManifestVersion}, newer than this server’s ${ADDON_MANIFEST_VERSION}. Update the server first`
    : 'This file comes from a newer AIOSubtitles. Update the server first';
}

function getNewerBackupCheck() {
  return getCrossFieldIssueCheck(
    ['format', 'formatVersion'],
    ({formatVersion, addonManifestVersion}) =>
      formatVersion > userConfigBackupMigration.latestVersion
        ? [
            {
              message: toNewerBackupMessage(addonManifestVersion),
              path: ['formatVersion'],
            },
          ]
        : [],
  );
}

function parseBackupText(text, context) {
  try {
    return JSON.parse(text);
  } catch {
    context.addIssue({
      code: 'custom',
      input: text,
      message: NOT_A_BACKUP_MESSAGE,
    });
    return z.NEVER;
  }
}

function migrateBackup(backup, context) {
  try {
    return {
      ...userConfigBackupMigration.migrate(backup, backup.formatVersion),
      formatVersion: userConfigBackupMigration.latestVersion,
    };
  } catch {
    context.addIssue({
      code: 'custom',
      input: backup,
      message: NOT_A_BACKUP_MESSAGE,
    });
    return z.NEVER;
  }
}

export const userConfigBackupHeaderSchema = z
  .looseObject(
    {
      format: z.literal(USER_CONFIG_BACKUP_FORMAT, NOT_A_BACKUP_MESSAGE),
      formatVersion: z.int(NOT_A_BACKUP_MESSAGE).positive(NOT_A_BACKUP_MESSAGE),
    },
    NOT_A_BACKUP_MESSAGE,
  )
  .check(getNewerBackupCheck());

export const userConfigBackupTextSchema = z
  .string()
  .transform(parseBackupText)
  .pipe(userConfigBackupHeaderSchema)
  .transform(migrateBackup);

export const userConfigBackupSchema = z.strictObject({
  format: z.literal(USER_CONFIG_BACKUP_FORMAT),
  formatVersion: z.literal(userConfigBackupMigration.latestVersion),
  addonManifestVersion: addonManifestVersionField,
  exportedAt: isoDateTimeField,
  userConfig: z
    .strictObject({
      ...userConfigPreferenceFields,
      credentials: strictCredentialListField.optional(),
    })
    .check(getSubtitleSyncLanguageLimitCheck()),
});
