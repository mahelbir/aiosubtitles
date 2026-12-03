import {readFileSync, readdirSync} from 'node:fs';
import {omit, uniqBy} from 'es-toolkit';
import {describe, expect, it} from 'vitest';
import {z} from 'zod';
import {ADDON_MANIFEST_VERSION} from '../src/constants/app.js';
import {CredentialStatus} from '../src/constants/credential.js';
import {SubtitleLanguage} from '../src/constants/subtitle-language.js';
import {SubtitleSource} from '../src/constants/subtitle-source.js';
import {USER_CONFIG_BACKUP_FORMAT} from '../src/constants/user-config.js';
import {
  createUserConfigBackup,
  keepUnofferedEntries,
  matchStoredCredentials,
  readUserConfigBackup,
} from '../src/lib/user-config-backup.js';
import {LIST_IMPROVEMENT_SUBTITLE_SOURCES} from '../src/lib/list-improvement-switch.js';
import {userConfigBackupMigration} from '../src/lib/user-config-backup-migration.js';
import {userConfigBackupSchema} from '../src/schemas/user-config-backup.js';

const FIXTURE_DIR = new URL('./fixtures/user-config-backup/', import.meta.url);
const CATALOG_PLACEHOLDER = '<catalog>';
const SHAPE_CHANGED_MESSAGE =
  'The backup file shape changed. Add a step to user-config-backup-migration.js, add tests/fixtures/user-config-backup/v<new version>.json, then write the new version and shape into format.lock.json. Never rewrite the lock without a new version.';
const EXPORTED_AT = '2026-11-29T14:03:27.000Z';
const NOT_A_BACKUP_MESSAGE = 'This is not an AIOSubtitles configuration file';

const ALL_SUBTITLE_SOURCE_OPTIONS = SubtitleSource.values.map(
  subtitleSource => ({
    subtitleSource,
    credentialKinds: SubtitleSource.item(subtitleSource).credentialKinds,
  }),
);

const SAVED_USER_CONFIG = {
  userConfigId: '018f3a2b-6c4d-4e8f-9a0b-1c2d3e4f5061',
  manifestUrl:
    'https://aiosubtitles.test/addon/018f3a2b-6c4d-4e8f-9a0b-1c2d3e4f5061/manifest.json',
  languageCodes: ['tur', 'eng'],
  subtitleLanguageLimit: 5,
  subtitleSourceSwitchStates: {yify: false},
  listImprovementSwitchStates: {subdl: true},
  subtitleNotePlacements: {
    'hearing-impaired': 'first',
    forced: 'hide',
    'machine-translated': 'last',
  },
  shouldKeepAssStyling: true,
  isSubtitleSyncEnabled: false,
  subtitleSyncLanguageLimit: 2,
  subtitleSyncHelperLanguage: null,
  credentials: [
    {
      credentialId: '7a1c2b3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
      subtitleSource: 'subdl',
      credentialKind: 'api-key',
      credentialSecret: {apiKey: 'subdl-api-key'},
      credentialStatus: CredentialStatus.VALID,
      credentialCheckedAt: EXPORTED_AT,
      quotaRemainingCount: null,
      quotaResetAt: null,
    },
    {
      credentialId: '8b2d3c4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e',
      subtitleSource: 'opensubtitles',
      credentialKind: 'account',
      credentialSecret: null,
      credentialStatus: CredentialStatus.INVALID,
      credentialCheckedAt: EXPORTED_AT,
      quotaRemainingCount: null,
      quotaResetAt: null,
    },
  ],
};

function readFixture(fileName) {
  return readFileSync(new URL(fileName, FIXTURE_DIR), 'utf8');
}

function toBackupText(overrides = {}, userConfigOverrides = {}) {
  const backup = JSON.parse(readFixture('v1.json'));
  return JSON.stringify({
    ...backup,
    ...overrides,
    userConfig: {...backup.userConfig, ...userConfigOverrides},
  });
}

function read(text, subtitleSourceOptions = ALL_SUBTITLE_SOURCE_OPTIONS) {
  return readUserConfigBackup(text, {subtitleSourceOptions});
}

function readIssueMessage(text, subtitleSourceOptions) {
  return read(text, subtitleSourceOptions).error?.issues[0]?.message;
}

function toJson(shape) {
  return JSON.stringify(shape);
}

const CATALOG_ENUMS = new Set(
  [
    SubtitleSource.values,
    SubtitleLanguage.values,
    LIST_IMPROVEMENT_SUBTITLE_SOURCES,
  ].map(toJson),
);

function toKindlessCredentialShape({
  properties: {credentialKind, credentialSecret, ...properties},
  ...credentialShape
}) {
  const credentialSecretShapes = Object.values(credentialSecret.properties);
  return {
    ...credentialShape,
    properties: {
      ...properties,
      credentialKind: {...credentialKind, const: CATALOG_PLACEHOLDER},
      credentialSecret: {
        ...omit(credentialSecret, ['properties', 'required']),
        propertyShapes: uniqBy(credentialSecretShapes, toJson),
        requiredParts:
          credentialSecret.required?.length === credentialSecretShapes.length
            ? 'all'
            : (credentialSecret.required?.length ?? 0),
      },
    },
  };
}

function isCredentialUnion(shapes) {
  return (
    Array.isArray(shapes) &&
    shapes.every(shape => shape.properties?.credentialKind?.const)
  );
}

function toLockedShape(schema) {
  const jsonSchema = omit(z.toJSONSchema(schema, {io: 'input'}), ['$schema']);
  return JSON.parse(
    JSON.stringify(jsonSchema, (key, shape) => {
      if (key === 'enum' && CATALOG_ENUMS.has(toJson(shape))) {
        return CATALOG_PLACEHOLDER;
      }
      if (key === 'oneOf' && isCredentialUnion(shape)) {
        return uniqBy(shape.map(toKindlessCredentialShape), toJson);
      }
      if (shape?.format && shape.pattern) {
        return omit(shape, ['pattern']);
      }
      return shape;
    }),
  );
}

function createBackup(shouldIncludeCredentials) {
  return createUserConfigBackup(SAVED_USER_CONFIG, {
    shouldIncludeCredentials,
    exportedAt: EXPORTED_AT,
  });
}

describe('user config backup constants', () => {
  it('names the format', () => {
    expect(USER_CONFIG_BACKUP_FORMAT).toBe('aiosubtitles-user-config');
  });
});

describe('createUserConfigBackup', () => {
  it('writes the format, its latest version, the addon version and the export time', () => {
    expect(createBackup(false).userConfigBackup).toMatchObject({
      format: USER_CONFIG_BACKUP_FORMAT,
      formatVersion: userConfigBackupMigration.latestVersion,
      addonManifestVersion: ADDON_MANIFEST_VERSION,
      exportedAt: EXPORTED_AT,
    });
  });

  it('keeps the settings and leaves the keys and the configuration out', () => {
    expect(createBackup(false)).toEqual({
      userConfigBackup: expect.objectContaining({
        userConfig: {
          languageCodes: ['tur', 'eng'],
          subtitleLanguageLimit: 5,
          subtitleSourceSwitchStates: {yify: false},
          listImprovementSwitchStates: {subdl: true},
          subtitleNotePlacements: {
            'hearing-impaired': 'first',
            forced: 'hide',
            'machine-translated': 'last',
          },
          shouldKeepAssStyling: true,
          isSubtitleSyncEnabled: false,
          subtitleSyncLanguageLimit: 2,
          subtitleSyncHelperLanguage: null,
        },
      }),
      leftOutCredentialCount: 0,
    });
  });

  it('writes each readable key without its id or its status', () => {
    expect(createBackup(true).userConfigBackup.userConfig.credentials).toEqual([
      {
        subtitleSource: 'subdl',
        credentialKind: 'api-key',
        credentialSecret: {apiKey: 'subdl-api-key'},
      },
    ]);
  });

  it('counts the keys it could not read', () => {
    expect(createBackup(true).leftOutCredentialCount).toBe(1);
  });

  it('writes a file it reads back', () => {
    const {userConfigBackup} = createBackup(true);

    expect(
      read(JSON.stringify(userConfigBackup)).data.userConfigBackup,
    ).toEqual(userConfigBackup);
  });
});

describe('readUserConfigBackup', () => {
  it('reads the settings and the export details', () => {
    const {data} = read(readFixture('v1.json'));

    expect(data.userConfigBackup).toMatchObject({
      addonManifestVersion: '1.0.0',
      exportedAt: EXPORTED_AT,
      userConfig: {
        languageCodes: ['tur', 'eng'],
        subtitleLanguageLimit: 5,
        subtitleSourceSwitchStates: {yify: false, subdl: true},
        listImprovementSwitchStates: {subdl: true},
      },
    });
    expect(data.skippedEntries).toEqual({
      subtitleSources: [],
      languageCodes: [],
      subtitleSyncHelperLanguage: null,
      credentialCount: 0,
    });
  });

  it('shows every note last and converts ASS for a version 1 file', () => {
    expect(read(readFixture('v1.json')).data.userConfigBackup).toMatchObject({
      formatVersion: userConfigBackupMigration.latestVersion,
      userConfig: {
        subtitleNotePlacements: {
          'hearing-impaired': 'last',
          forced: 'last',
          'machine-translated': 'last',
        },
        shouldKeepAssStyling: false,
      },
    });
  });

  it('keeps the subtitle options a version 2 file carries', () => {
    expect(
      read(readFixture('v2.json')).data.userConfigBackup.userConfig,
    ).toMatchObject({
      subtitleNotePlacements: {
        'hearing-impaired': 'normal',
        forced: 'hide',
        'machine-translated': 'last',
      },
      shouldKeepAssStyling: true,
    });
  });

  it('turns sync on for a version 2 file and keeps its per-language limit', () => {
    expect(
      read(readFixture('v2.json')).data.userConfigBackup.userConfig,
    ).toMatchObject({
      subtitleLanguageLimit: 5,
      isSubtitleSyncEnabled: true,
      subtitleSyncLanguageLimit: 3,
    });
  });

  it('keeps the old per-language default for a version 2 file without one', () => {
    const backup = JSON.parse(readFixture('v2.json'));
    const text = JSON.stringify({
      ...backup,
      userConfig: omit(backup.userConfig, ['subtitleLanguageLimit']),
    });

    expect(
      read(text).data.userConfigBackup.userConfig.subtitleLanguageLimit,
    ).toBe(10);
  });

  it('lowers the synced limit to a version 2 file’s lower per-language limit', () => {
    const backup = JSON.parse(readFixture('v2.json'));
    const text = JSON.stringify({
      ...backup,
      userConfig: {...backup.userConfig, subtitleLanguageLimit: 2},
    });

    expect(read(text).data?.userConfigBackup.userConfig).toMatchObject({
      subtitleLanguageLimit: 2,
      isSubtitleSyncEnabled: true,
      subtitleSyncLanguageLimit: 2,
    });
  });

  it('reports only the per-language limit of a version 2 file whose limit is not a number', () => {
    const backup = JSON.parse(readFixture('v2.json'));
    const text = JSON.stringify({
      ...backup,
      userConfig: {...backup.userConfig, subtitleLanguageLimit: 'many'},
    });

    expect(read(text).error?.issues.map(({path}) => path)).toEqual([
      ['userConfig', 'subtitleLanguageLimit'],
    ]);
  });

  it('keeps the sync settings a version 3 file carries', () => {
    expect(
      read(readFixture('v3.json')).data.userConfigBackup.userConfig,
    ).toMatchObject({
      subtitleLanguageLimit: 5,
      isSubtitleSyncEnabled: false,
      subtitleSyncLanguageLimit: 2,
    });
  });

  it('adds the English sync helper to a version 3 file and keeps its other settings', () => {
    const backup = JSON.parse(readFixture('v3.json'));

    expect(read(readFixture('v3.json')).data.userConfigBackup).toEqual({
      ...backup,
      formatVersion: 4,
      userConfig: {...backup.userConfig, subtitleSyncHelperLanguage: 'eng'},
    });
  });

  it('keeps a sync helper language a version 3 file already carries', () => {
    const backup = JSON.parse(readFixture('v3.json'));
    const text = JSON.stringify({
      ...backup,
      userConfig: {...backup.userConfig, subtitleSyncHelperLanguage: null},
    });

    expect(
      read(text).data.userConfigBackup.userConfig.subtitleSyncHelperLanguage,
    ).toBeNull();
  });

  it('reads a version 4 file back unchanged', () => {
    expect(read(readFixture('v4.json')).data.userConfigBackup).toEqual(
      JSON.parse(readFixture('v4.json')),
    );
  });

  it('skips a sync helper language outside the catalog and imports the rest', () => {
    const backup = JSON.parse(readFixture('v4.json'));
    const text = JSON.stringify({
      ...backup,
      userConfig: {...backup.userConfig, subtitleSyncHelperLanguage: 'xyz'},
    });

    const {data} = read(text);

    expect(data.userConfigBackup).toEqual({
      ...backup,
      userConfig: {...backup.userConfig, subtitleSyncHelperLanguage: 'eng'},
    });
    expect(data.skippedEntries).toMatchObject({
      languageCodes: [],
      subtitleSyncHelperLanguage: 'xyz',
    });
  });

  it('reports an unknown helper language apart from the same unknown language', () => {
    const backup = JSON.parse(readFixture('v4.json'));
    const text = JSON.stringify({
      ...backup,
      userConfig: {
        ...backup.userConfig,
        languageCodes: ['tur', 'xyz'],
        subtitleSyncHelperLanguage: 'xyz',
      },
    });

    expect(read(text).data.skippedEntries).toMatchObject({
      languageCodes: ['xyz'],
      subtitleSyncHelperLanguage: 'xyz',
    });
  });

  it('refuses a sync helper language that is not text', () => {
    const backup = JSON.parse(readFixture('v4.json'));
    const text = JSON.stringify({
      ...backup,
      userConfig: {...backup.userConfig, subtitleSyncHelperLanguage: 7},
    });

    expect(read(text).error?.issues.map(({path}) => path)).toEqual([
      ['userConfig', 'subtitleSyncHelperLanguage'],
    ]);
  });

  it('refuses more synced subtitles than subtitles per language while sync is on', () => {
    const backup = JSON.parse(readFixture('v3.json'));
    const text = JSON.stringify({
      ...backup,
      userConfig: {
        ...backup.userConfig,
        isSubtitleSyncEnabled: true,
        subtitleSyncLanguageLimit: 4,
        subtitleLanguageLimit: 3,
      },
    });

    expect(readIssueMessage(text)).toBe(
      'Synced subtitles per language cannot be more than subtitles per language',
    );
  });

  it.each([
    ['text that is not JSON', '{"format":'],
    ['a JSON value that is not an object', '[1, 2]'],
    ['an object without the format', JSON.stringify({formatVersion: 1})],
    [
      'another project’s file',
      JSON.stringify({format: 'aiostreams-config', formatVersion: 1}),
    ],
    [
      'a version that is not a whole number',
      toBackupText({formatVersion: 1.5}),
    ],
    ['a version below 1', toBackupText({formatVersion: 0})],
  ])('refuses %s', (_, text) => {
    expect(readIssueMessage(text)).toBe(NOT_A_BACKUP_MESSAGE);
  });

  it('refuses a newer format and names the version that wrote it', () => {
    const text = toBackupText({
      formatVersion: userConfigBackupMigration.latestVersion + 1,
      addonManifestVersion: '9.4.0',
    });

    expect(readIssueMessage(text)).toBe(
      `This file comes from AIOSubtitles 9.4.0, newer than this server’s ${ADDON_MANIFEST_VERSION}. Update the server first`,
    );
  });

  it('refuses a newer format that does not say which version wrote it', () => {
    const text = toBackupText({
      formatVersion: userConfigBackupMigration.latestVersion + 1,
      addonManifestVersion: 9,
    });

    expect(readIssueMessage(text)).toBe(
      'This file comes from a newer AIOSubtitles. Update the server first',
    );
  });

  it('refuses a key the format does not have', () => {
    expect(read(toBackupText({theme: 'dark'})).success).toBe(false);
    expect(read(toBackupText({}, {theme: 'dark'})).success).toBe(false);
  });

  it.each(['credentialId', 'credentialStatus'])(
    'refuses a key entry that carries %s',
    extraKey => {
      const [subdlKey, ...otherKeys] = JSON.parse(readFixture('v1.json'))
        .userConfig.credentials;
      const text = toBackupText(
        {},
        {credentials: [{...subdlKey, [extraKey]: 'valid'}, ...otherKeys]},
      );

      expect(read(text).success).toBe(false);
    },
  );

  it.each([
    ['an object', {name: 'subdl'}],
    ['a number', 7],
    ['null', null],
  ])('refuses a key entry whose source is %s', (_, subtitleSource) => {
    const text = toBackupText(
      {},
      {
        credentials: [
          {
            subtitleSource,
            credentialKind: 'api-key',
            credentialSecret: {apiKey: 'subdl-api-key'},
          },
        ],
      },
    );

    expect(read(text).success).toBe(false);
  });

  it.each([
    ['a string', 'subdl-api-key'],
    ['null', null],
  ])('refuses a key list entry that is %s', (_, credential) => {
    expect(read(toBackupText({}, {credentials: [credential]})).success).toBe(
      false,
    );
  });

  it('refuses settings a save would refuse', () => {
    expect(
      readIssueMessage(toBackupText({}, {subtitleLanguageLimit: 99})),
    ).toBe('Subtitles per language must be between 1 and 30');
  });

  it.each([
    ['settings that are not an object', {userConfig: 'tur'}, {}],
    [
      'switch states that are not an object',
      {},
      {subtitleSourceSwitchStates: []},
    ],
    ['languages that are not a list', {}, {languageCodes: 'tur'}],
  ])('refuses %s', (_, overrides, userConfigOverrides) => {
    const text = JSON.stringify({
      ...JSON.parse(toBackupText({}, userConfigOverrides)),
      ...overrides,
    });

    expect(read(text).success).toBe(false);
  });

  it('drops the list improvement state of a source without that switch', () => {
    const text = toBackupText({}, {listImprovementSwitchStates: {yify: true}});

    const {data} = read(text);

    expect(
      data.userConfigBackup.userConfig.listImprovementSwitchStates,
    ).toEqual({});
    expect(data.skippedEntries.subtitleSources).toEqual([]);
  });

  it('leaves the keys unset when the file holds none', () => {
    const text = toBackupText({}, {credentials: undefined});

    expect(read(text).data.userConfigBackup.userConfig).not.toHaveProperty(
      'credentials',
    );
  });

  it('keeps an empty key list as empty', () => {
    const text = toBackupText({}, {credentials: []});

    expect(read(text).data.userConfigBackup.userConfig.credentials).toEqual([]);
  });

  it('leaves out every setting of a source this server does not offer', () => {
    const subtitleSourceOptions = ALL_SUBTITLE_SOURCE_OPTIONS.filter(
      ({subtitleSource}) => subtitleSource !== SubtitleSource.SUBDL,
    );
    const text = toBackupText(
      {},
      {
        subtitleSourceSwitchStates: {
          yify: false,
          subdl: true,
          'new-site': true,
        },
      },
    );

    const {data} = read(text, subtitleSourceOptions);

    expect(data.userConfigBackup.userConfig).toMatchObject({
      subtitleSourceSwitchStates: {yify: false},
      listImprovementSwitchStates: {},
    });
    expect(
      data.userConfigBackup.userConfig.credentials.map(
        ({subtitleSource}) => subtitleSource,
      ),
    ).toEqual(['opensubtitles', 'anisub']);
    expect(data.skippedEntries).toEqual({
      subtitleSources: ['subdl', 'new-site'],
      languageCodes: [],
      subtitleSyncHelperLanguage: null,
      credentialCount: 1,
    });
  });

  it('leaves out a key of a kind its source does not take here', () => {
    const subtitleSourceOptions = ALL_SUBTITLE_SOURCE_OPTIONS.map(
      subtitleSourceOption =>
        subtitleSourceOption.subtitleSource === SubtitleSource.OPENSUBTITLES
          ? {...subtitleSourceOption, credentialKinds: ['api-key']}
          : subtitleSourceOption,
    );

    const {data} = read(readFixture('v1.json'), subtitleSourceOptions);

    expect(
      data.userConfigBackup.userConfig.credentials.map(
        ({subtitleSource}) => subtitleSource,
      ),
    ).toEqual(['subdl', 'anisub']);
    expect(data.skippedEntries).toEqual({
      subtitleSources: [],
      languageCodes: [],
      subtitleSyncHelperLanguage: null,
      credentialCount: 1,
    });
  });

  it('leaves out the languages it does not know', () => {
    const text = toBackupText({}, {languageCodes: ['tur', 'xyz', 'eng']});

    const {data} = read(text);

    expect(data.userConfigBackup.userConfig.languageCodes).toEqual([
      'tur',
      'eng',
    ]);
    expect(data.skippedEntries.languageCodes).toEqual(['xyz']);
  });
});

describe('keepUnofferedEntries', () => {
  const subtitleSourceOptions = ALL_SUBTITLE_SOURCE_OPTIONS.filter(
    ({subtitleSource}) => subtitleSource !== SubtitleSource.OPENSUBTITLES,
  ).map(subtitleSourceOption =>
    subtitleSourceOption.subtitleSource === SubtitleSource.SUBDL
      ? {...subtitleSourceOption, credentialKinds: []}
      : subtitleSourceOption,
  );
  const hiddenAccount = {
    credentialId: '8b2d3c4e-5f6a-4b7c-9d8e-0f1a2b3c4d5e',
    subtitleSource: 'opensubtitles',
    credentialKind: 'account',
    credentialSecret: {username: 'viewer', password: 'viewer-password'},
  };
  const untakenSubdlKey = {
    credentialId: '7a1c2b3d-4e5f-4a6b-8c7d-9e0f1a2b3c4d',
    subtitleSource: 'subdl',
    credentialKind: 'api-key',
    credentialSecret: {apiKey: 'subdl-api-key'},
  };
  const offeredSubsourceKey = {
    subtitleSource: 'subsource',
    credentialKind: 'api-key',
    credentialSecret: {apiKey: 'subsource-api-key'},
  };
  const currentUserConfig = {
    languageCodes: ['tur'],
    subtitleLanguageLimit: 10,
    subtitleSourceSwitchStates: {opensubtitles: false, yify: true},
    listImprovementSwitchStates: {opensubtitles: true, subdl: false},
    credentials: [hiddenAccount, offeredSubsourceKey, untakenSubdlKey],
  };
  const importedUserConfig = {
    languageCodes: ['eng'],
    subtitleLanguageLimit: 5,
    subtitleSourceSwitchStates: {yify: false},
    listImprovementSwitchStates: {subdl: true},
    credentials: [
      {
        subtitleSource: 'altyazidb',
        credentialKind: 'api-key',
        credentialSecret: {apiKey: 'altyazidb-api-key'},
      },
    ],
  };

  function keep(imported = importedUserConfig) {
    return keepUnofferedEntries(imported, currentUserConfig, {
      subtitleSourceOptions,
    });
  }

  it('takes the imported settings of every source this server offers', () => {
    expect(keep()).toMatchObject({
      languageCodes: ['eng'],
      subtitleLanguageLimit: 5,
      subtitleSourceSwitchStates: {yify: false},
      listImprovementSwitchStates: {subdl: true},
    });
  });

  it('keeps the current switches of a source this server hides', () => {
    expect(keep()).toMatchObject({
      subtitleSourceSwitchStates: {opensubtitles: false},
      listImprovementSwitchStates: {opensubtitles: true},
    });
  });

  it('keeps after the imported keys the current ones this server does not take', () => {
    expect(keep().credentials).toEqual([
      ...importedUserConfig.credentials,
      hiddenAccount,
      untakenSubdlKey,
    ]);
  });

  it('leaves the keys unset when the file holds none', () => {
    const {credentials, ...importedPreferences} = importedUserConfig;

    expect(keep(importedPreferences)).not.toHaveProperty('credentials');
  });
});

describe('matchStoredCredentials', () => {
  const storedSubdlKey = SAVED_USER_CONFIG.credentials[0];
  const backupSubdlKey = {
    subtitleSource: 'subdl',
    credentialKind: 'api-key',
    credentialSecret: {apiKey: 'subdl-api-key'},
  };

  it('gives an identical key the id of the stored one', () => {
    expect(matchStoredCredentials([backupSubdlKey], [storedSubdlKey])).toEqual([
      {...backupSubdlKey, credentialId: storedSubdlKey.credentialId},
    ]);
  });

  it('leaves a key with another secret, source or kind new', () => {
    const otherKeys = [
      {...backupSubdlKey, credentialSecret: {apiKey: 'other-api-key'}},
      {...backupSubdlKey, subtitleSource: 'subsource'},
      {
        ...backupSubdlKey,
        credentialKind: 'account',
        credentialSecret: {username: 'viewer', password: 'subdl-api-key'},
      },
    ];

    expect(matchStoredCredentials(otherKeys, [storedSubdlKey])).toEqual(
      otherKeys,
    );
  });

  it('gives each stored id to one key only', () => {
    expect(
      matchStoredCredentials(
        [backupSubdlKey, backupSubdlKey],
        [storedSubdlKey],
      ),
    ).toEqual([
      {...backupSubdlKey, credentialId: storedSubdlKey.credentialId},
      backupSubdlKey,
    ]);
  });
});

describe('released backup formats', () => {
  const fixtureFileNames = readdirSync(FIXTURE_DIR).filter(fileName =>
    /^v\d+\.json$/.test(fileName),
  );

  it('keeps one sample file for every format version', () => {
    expect(fixtureFileNames.toSorted()).toEqual(
      Array.from(
        {length: userConfigBackupMigration.latestVersion},
        (_, index) => `v${index + 1}.json`,
      ).toSorted(),
    );
  });

  it('locks the shape of the latest version', () => {
    const formatLock = JSON.parse(readFixture('format.lock.json'));

    expect(formatLock.formatVersion, SHAPE_CHANGED_MESSAGE).toBe(
      userConfigBackupMigration.latestVersion,
    );
    expect(
      toLockedShape(userConfigBackupSchema),
      SHAPE_CHANGED_MESSAGE,
    ).toEqual(formatLock.shape);
  });

  it('keeps the source and language catalogs out of the lock', () => {
    const {properties} = toLockedShape(userConfigBackupSchema).properties
      .userConfig;

    expect(properties.languageCodes.items.enum).toBe(CATALOG_PLACEHOLDER);
    expect(properties.subtitleSyncHelperLanguage.anyOf[0].enum).toBe(
      CATALOG_PLACEHOLDER,
    );
    expect(properties.subtitleSourceSwitchStates.propertyNames.enum).toBe(
      CATALOG_PLACEHOLDER,
    );
    expect(properties.listImprovementSwitchStates.propertyNames.enum).toBe(
      CATALOG_PLACEHOLDER,
    );
  });

  it('locks an enum that is not a catalog', () => {
    expect(
      toLockedShape(z.object({theme: z.enum(['dark', 'light'])})).properties
        .theme.enum,
    ).toEqual(['dark', 'light']);
  });

  it('changes the lock when the shape gains a field', () => {
    expect(
      toLockedShape(
        userConfigBackupSchema.extend({theme: z.string().optional()}),
      ),
    ).not.toEqual(toLockedShape(userConfigBackupSchema));
  });

  it('changes the lock when a secret part turns optional', () => {
    const toCredentialList = apiKeyField =>
      z.array(
        z.discriminatedUnion('credentialKind', [
          z.object({
            credentialKind: z.literal('api-key'),
            credentialSecret: z.strictObject({apiKey: apiKeyField}),
          }),
        ]),
      );

    expect(toLockedShape(toCredentialList(z.string().optional()))).not.toEqual(
      toLockedShape(toCredentialList(z.string())),
    );
  });

  it.each(fixtureFileNames)('still reads %s', fixtureFileName => {
    const result = read(readFixture(fixtureFileName));

    expect(result.error?.issues).toBeUndefined();
    expect(result.data.userConfigBackup.formatVersion).toBe(
      userConfigBackupMigration.latestVersion,
    );
  });
});
