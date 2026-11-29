import {isEqual, isPlainObject, partition, pick, uniq} from 'es-toolkit';
import {ADDON_MANIFEST_VERSION} from '../constants/app.js';
import {CredentialKind} from '../constants/credential.js';
import {SubtitleLanguage} from '../constants/subtitle-language.js';
import {USER_CONFIG_BACKUP_FORMAT} from '../constants/user-config.js';
import {
  userConfigBackupSchema,
  userConfigBackupTextSchema,
} from '../schemas/user-config-backup.js';
import {userConfigPreferenceFields} from '../schemas/user-config.js';
import {hasListImprovementSwitch} from './list-improvement-switch.js';
import {userConfigBackupMigration} from './user-config-backup-migration.js';

const USER_CONFIG_PREFERENCE_KEYS = Object.keys(userConfigPreferenceFields);

function getCredentialSecretParts(credentialKind) {
  return CredentialKind.item(credentialKind).credentialSecretParts;
}

function hasWholeCredentialSecret({credentialKind, credentialSecret}) {
  return getCredentialSecretParts(credentialKind).every(
    credentialSecretPart =>
      typeof credentialSecret?.[credentialSecretPart] === 'string' &&
      credentialSecret[credentialSecretPart] !== '',
  );
}

function toBackupCredential({
  subtitleSource,
  credentialKind,
  credentialSecret,
}) {
  return {
    subtitleSource,
    credentialKind,
    credentialSecret: pick(
      credentialSecret,
      getCredentialSecretParts(credentialKind),
    ),
  };
}

export function createUserConfigBackup(
  userConfig,
  {hasCredentials, exportedAt},
) {
  return {
    format: USER_CONFIG_BACKUP_FORMAT,
    formatVersion: userConfigBackupMigration.latestVersion,
    addonManifestVersion: ADDON_MANIFEST_VERSION,
    exportedAt,
    userConfig: {
      ...pick(userConfig, USER_CONFIG_PREFERENCE_KEYS),
      ...(hasCredentials && {
        credentials: userConfig.credentials
          .filter(hasWholeCredentialSecret)
          .map(toBackupCredential),
      }),
    },
  };
}

function isSameCredential(credential, storedCredential) {
  return (
    credential.subtitleSource === storedCredential.subtitleSource &&
    credential.credentialKind === storedCredential.credentialKind &&
    isEqual(credential.credentialSecret, storedCredential.credentialSecret)
  );
}

export function matchStoredCredentials(credentials, storedCredentials) {
  const unmatchedCredentials = [...storedCredentials];
  return credentials.map(credential => {
    const storedIndex = unmatchedCredentials.findIndex(storedCredential =>
      isSameCredential(credential, storedCredential),
    );
    if (storedIndex === -1) {
      return credential;
    }
    const [{credentialId}] = unmatchedCredentials.splice(storedIndex, 1);
    return {...credential, credentialId};
  });
}

function leaveOutUnofferedEntries(userConfig, subtitleSourceOptions) {
  const skippedEntries = {
    subtitleSources: [],
    languageCodes: [],
    credentialCount: 0,
  };
  if (!isPlainObject(userConfig)) {
    return {userConfig, skippedEntries};
  }
  const offeredCredentialKinds = new Map(
    subtitleSourceOptions.map(({subtitleSource, credentialKinds}) => [
      subtitleSource,
      credentialKinds,
    ]),
  );
  const isOffered = subtitleSource =>
    offeredCredentialKinds.has(subtitleSource);
  const keptUserConfig = {...userConfig};
  const skippedSubtitleSources = [];
  const keepSwitchStates = (switchStatesKey, hasSwitch) => {
    const switchStates = userConfig[switchStatesKey];
    if (!isPlainObject(switchStates)) {
      return;
    }
    const [offered, unoffered] = partition(
      Object.keys(switchStates),
      isOffered,
    );
    keptUserConfig[switchStatesKey] = pick(
      switchStates,
      offered.filter(hasSwitch),
    );
    skippedSubtitleSources.push(...unoffered);
  };

  if (Array.isArray(userConfig.languageCodes)) {
    [keptUserConfig.languageCodes, skippedEntries.languageCodes] = partition(
      userConfig.languageCodes,
      languageCode =>
        typeof languageCode !== 'string' || SubtitleLanguage.has(languageCode),
    );
  }
  keepSwitchStates('subtitleSourceSwitchStates', () => true);
  keepSwitchStates('listImprovementSwitchStates', hasListImprovementSwitch);
  if (Array.isArray(userConfig.credentials)) {
    const [offered, unoffered] = partition(
      userConfig.credentials,
      credential =>
        !isPlainObject(credential) ||
        Boolean(
          offeredCredentialKinds
            .get(credential.subtitleSource)
            ?.includes(credential.credentialKind),
        ),
    );
    keptUserConfig.credentials = offered;
    skippedEntries.credentialCount = unoffered.length;
    skippedSubtitleSources.push(
      ...unoffered
        .map(({subtitleSource}) => subtitleSource)
        .filter(subtitleSource => !isOffered(subtitleSource)),
    );
  }
  skippedEntries.subtitleSources = uniq(skippedSubtitleSources);
  return {userConfig: keptUserConfig, skippedEntries};
}

export function readUserConfigBackup(text, {subtitleSourceOptions}) {
  const header = userConfigBackupTextSchema.safeParse(text);
  if (!header.success) {
    return header;
  }
  const migratedBackup = userConfigBackupMigration.migrate(
    header.data,
    header.data.formatVersion,
  );
  const {userConfig, skippedEntries} = leaveOutUnofferedEntries(
    migratedBackup.userConfig,
    subtitleSourceOptions,
  );
  const backup = userConfigBackupSchema.safeParse({
    ...migratedBackup,
    formatVersion: userConfigBackupMigration.latestVersion,
    userConfig,
  });
  return backup.success
    ? {success: true, data: {userConfigBackup: backup.data, skippedEntries}}
    : backup;
}
