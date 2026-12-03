import {
  isEqual,
  isPlainObject,
  partition,
  pick,
  pickBy,
  uniq,
} from 'es-toolkit';
import {ADDON_MANIFEST_VERSION} from '../constants/app.js';
import {SubtitleLanguage} from '../constants/subtitle-language.js';
import {USER_CONFIG_BACKUP_FORMAT} from '../constants/user-config.js';
import {
  userConfigBackupSchema,
  userConfigBackupTextSchema,
} from '../schemas/user-config-backup.js';
import {userConfigPreferenceFields} from '../schemas/user-config.js';
import {getCredentialSecretParts} from './credential-secret-parts.js';
import {hasListImprovementSwitch} from './list-improvement-switch.js';
import {userConfigBackupMigration} from './user-config-backup-migration.js';

const USER_CONFIG_PREFERENCE_KEYS = Object.keys(userConfigPreferenceFields);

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
  {shouldIncludeCredentials, exportedAt},
) {
  const readableCredentials = shouldIncludeCredentials
    ? userConfig.credentials.filter(hasWholeCredentialSecret)
    : [];
  return {
    userConfigBackup: {
      format: USER_CONFIG_BACKUP_FORMAT,
      formatVersion: userConfigBackupMigration.latestVersion,
      addonManifestVersion: ADDON_MANIFEST_VERSION,
      exportedAt,
      userConfig: {
        ...pick(userConfig, USER_CONFIG_PREFERENCE_KEYS),
        ...(shouldIncludeCredentials && {
          credentials: readableCredentials.map(toBackupCredential),
        }),
      },
    },
    leftOutCredentialCount: shouldIncludeCredentials
      ? userConfig.credentials.length - readableCredentials.length
      : 0,
  };
}

function toOfferedCredentialKinds(subtitleSourceOptions) {
  return new Map(
    subtitleSourceOptions.map(({subtitleSource, credentialKinds}) => [
      subtitleSource,
      credentialKinds,
    ]),
  );
}

function isOfferedCredential(
  {subtitleSource, credentialKind},
  offeredCredentialKinds,
) {
  return Boolean(
    offeredCredentialKinds.get(subtitleSource)?.includes(credentialKind),
  );
}

export function keepUnofferedEntries(
  importedUserConfig,
  currentUserConfig,
  {subtitleSourceOptions},
) {
  const offeredCredentialKinds = toOfferedCredentialKinds(
    subtitleSourceOptions,
  );
  const withUnofferedSwitchStates = switchStatesKey => ({
    ...pickBy(
      currentUserConfig[switchStatesKey],
      (_, subtitleSource) => !offeredCredentialKinds.has(subtitleSource),
    ),
    ...importedUserConfig[switchStatesKey],
  });
  return {
    ...importedUserConfig,
    subtitleSourceSwitchStates: withUnofferedSwitchStates(
      'subtitleSourceSwitchStates',
    ),
    listImprovementSwitchStates: withUnofferedSwitchStates(
      'listImprovementSwitchStates',
    ),
    ...(importedUserConfig.credentials && {
      credentials: [
        ...importedUserConfig.credentials,
        ...currentUserConfig.credentials.filter(
          credential =>
            !isOfferedCredential(credential, offeredCredentialKinds),
        ),
      ],
    }),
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

function isKnownLanguageCode(languageCode) {
  return typeof languageCode !== 'string' || SubtitleLanguage.has(languageCode);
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
  const offeredCredentialKinds = toOfferedCredentialKinds(
    subtitleSourceOptions,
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

  const skippedLanguageCodes = [];
  if (Array.isArray(userConfig.languageCodes)) {
    const [keptLanguageCodes, unknownLanguageCodes] = partition(
      userConfig.languageCodes,
      isKnownLanguageCode,
    );
    keptUserConfig.languageCodes = keptLanguageCodes;
    skippedLanguageCodes.push(...unknownLanguageCodes);
  }
  if (!isKnownLanguageCode(userConfig.subtitleSyncHelperLanguage)) {
    delete keptUserConfig.subtitleSyncHelperLanguage;
    skippedLanguageCodes.push(userConfig.subtitleSyncHelperLanguage);
  }
  skippedEntries.languageCodes = uniq(skippedLanguageCodes);
  keepSwitchStates('subtitleSourceSwitchStates', () => true);
  keepSwitchStates('listImprovementSwitchStates', hasListImprovementSwitch);
  if (Array.isArray(userConfig.credentials)) {
    const [unoffered, kept] = partition(
      userConfig.credentials,
      credential =>
        isPlainObject(credential) &&
        typeof credential.subtitleSource === 'string' &&
        typeof credential.credentialKind === 'string' &&
        !isOfferedCredential(credential, offeredCredentialKinds),
    );
    keptUserConfig.credentials = kept;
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
  const migratedBackup = userConfigBackupTextSchema.safeParse(text);
  if (!migratedBackup.success) {
    return migratedBackup;
  }
  const {userConfig, skippedEntries} = leaveOutUnofferedEntries(
    migratedBackup.data.userConfig,
    subtitleSourceOptions,
  );
  const backup = userConfigBackupSchema.safeParse({
    ...migratedBackup.data,
    userConfig,
  });
  return backup.success
    ? {success: true, data: {userConfigBackup: backup.data, skippedEntries}}
    : backup;
}
