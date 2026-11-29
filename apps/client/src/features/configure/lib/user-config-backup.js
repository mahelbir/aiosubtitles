import {ADDON_NAME} from '@repo/shared/constants/app.js';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {matchStoredCredentials} from '@repo/shared/lib/user-config-backup.js';
import {toFileNameDateTime} from '@/lib/datetime';
import {formatCount, getIntlFormatter} from '@/lib/intl';
import {toCredentialFormValues} from './credential-form-values';

export function getUserConfigBackupFileName(exportedAt) {
  return `${ADDON_NAME.toLowerCase()}-config-${toFileNameDateTime(exportedAt)}.json`;
}

function toSubtitleSourceName(subtitleSource) {
  return SubtitleSource.has(subtitleSource)
    ? SubtitleSource.label(subtitleSource)
    : subtitleSource;
}

export function toSkippedEntriesText({
  subtitleSources,
  languageCodes,
  credentialCount,
}) {
  const skippedNames = [
    ...subtitleSources.map(toSubtitleSourceName),
    ...languageCodes.map(languageCode => `the language “${languageCode}”`),
    ...(credentialCount > 0
      ? [formatCount(credentialCount, {one: 'key', other: 'keys'})]
      : []),
  ];
  return skippedNames.length > 0
    ? `Left out what this server does not offer: ${getIntlFormatter(Intl.ListFormat).format(skippedNames)}.`
    : null;
}

export function toImportedFormValues(
  {credentials, ...preferences},
  storedCredentials,
) {
  return {
    ...preferences,
    ...(credentials && {
      credentials: matchStoredCredentials(credentials, storedCredentials).map(
        toCredentialFormValues,
      ),
    }),
  };
}
