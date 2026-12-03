import {compact} from 'es-toolkit';
import {ADDON_NAME} from '@repo/shared/constants/app.js';
import {SubtitleLanguage} from '@repo/shared/constants/subtitle-language.js';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {SUBTITLE_SYNC_HELPER_LANGUAGE_DEFAULT} from '@repo/shared/constants/user-config.js';
import {
  keepUnofferedEntries,
  matchStoredCredentials,
} from '@repo/shared/lib/user-config-backup.js';
import {toFileNameDateTime} from '@/lib/datetime';
import {formatCount, formatNumber, getIntlFormatter} from '@/lib/intl';
import {toCredentialFormValues} from './credential-form-values';

const KEY_NOUNS = Object.freeze({one: 'key', other: 'keys'});

const SKIPPED_NAMES_SHOWN_MAX = 5;

export function getUserConfigBackupFileName(exportedAt) {
  return `${ADDON_NAME.toLowerCase()}-config-${toFileNameDateTime(exportedAt)}.json`;
}

function toSubtitleSourceName(subtitleSource) {
  return SubtitleSource.has(subtitleSource)
    ? SubtitleSource.label(subtitleSource)
    : subtitleSource;
}

function toShownNames(skippedNames) {
  const hiddenCount = skippedNames.length - SKIPPED_NAMES_SHOWN_MAX;
  return hiddenCount > 0
    ? [
        ...skippedNames.slice(0, SKIPPED_NAMES_SHOWN_MAX),
        `${formatNumber(hiddenCount)} more`,
      ]
    : skippedNames;
}

export function toSkippedEntriesText({
  subtitleSources,
  languageCodes,
  subtitleSyncHelperLanguage = null,
  credentialCount,
}) {
  const skippedNames = [
    ...subtitleSources.map(toSubtitleSourceName),
    ...languageCodes.map(languageCode => `the language “${languageCode}”`),
    ...(credentialCount > 0 ? [formatCount(credentialCount, KEY_NOUNS)] : []),
  ];
  const skippedEntriesTexts = compact([
    skippedNames.length > 0 &&
      `Left out what this server does not offer: ${getIntlFormatter(Intl.ListFormat).format(toShownNames(skippedNames))}.`,
    subtitleSyncHelperLanguage !== null &&
      `This server does not offer the sync helper language “${subtitleSyncHelperLanguage}”, so it fell back to ${SubtitleLanguage.label(SUBTITLE_SYNC_HELPER_LANGUAGE_DEFAULT)}.`,
  ]);
  return skippedEntriesTexts.length > 0 ? skippedEntriesTexts.join(' ') : null;
}

export function toLeftOutCredentialsText(leftOutCredentialCount) {
  return `${formatCount(leftOutCredentialCount, KEY_NOUNS)} could not be read and stayed out of the file.`;
}

export function toImportedFormValues(
  backupUserConfig,
  {formValues, subtitleSourceOptions, storedCredentials},
) {
  const {credentials, ...preferences} = keepUnofferedEntries(
    backupUserConfig,
    formValues,
    {subtitleSourceOptions},
  );
  return {
    ...preferences,
    ...(credentials && {
      credentials: matchStoredCredentials(credentials, storedCredentials).map(
        toCredentialFormValues,
      ),
    }),
  };
}
