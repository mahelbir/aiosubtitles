import {describe, expect, it} from 'vitest';
import {
  ForeignKeyConstraintError,
  QueryTypes,
  UniqueConstraintError,
  ValidationError,
} from 'sequelize';
import {CredentialKind} from '@repo/shared/constants/credential.js';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {SubtitleFileFormat} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {sequelize} from '../../src/db/index.js';
import {Subtitle} from '../../src/db/models/subtitle.js';
import {
  SubtitleFile,
  SubtitleFileOrigin,
} from '../../src/db/models/subtitle-file.js';
import {SubtitleReferenceComparison} from '../../src/db/models/subtitle-reference-comparison.js';
import {UserConfig} from '../../src/db/models/user-config.js';
import {UserConfigCredential} from '../../src/db/models/user-config-credential.js';
import {VideoVariant} from '../../src/db/models/video-variant.js';
import {
  createReferenceComparison,
  createSubtitle,
  createSubtitleFile,
  createSubtitleLinks,
  createUserConfig,
  createVideoCandidate,
} from '../helpers/factories.js';
import {countSubtitleDependents} from '../helpers/subtitle-dependents.js';
import {
  insertLegacyRow,
  roundTripMigration,
  withMigrationRolledBack,
} from '../helpers/migrations.js';

const VIDEO_SIZE_ABOVE_INT32 = 5368709120;
const HOUR_IN_MS = 3600000;
const DAY_IN_MS = 24 * HOUR_IN_MS;

const MIGRATED_TABLES = [
  ['create-user-configs', 'user_configs'],
  ['create-user-config-credentials', 'user_config_credentials'],
  ['create-subtitles', 'subtitles'],
  ['create-subtitle-video-bindings', 'subtitle_video_bindings'],
  ['create-subtitle-aliases', 'subtitle_aliases'],
  ['create-subtitle-files', 'subtitle_files'],
  ['create-video-variants', 'video_variants'],
  ['create-subtitle-video-candidates', 'subtitle_video_candidates'],
  ['create-subtitle-hash-matches', 'subtitle_hash_matches'],
  ['create-subtitle-reference-comparisons', 'subtitle_reference_comparisons'],
  ['create-subtitle-sync-maps', 'subtitle_sync_maps'],
];

const hasTable = async tableName => {
  const {relation} = await sequelize.query(
    'SELECT to_regclass(:tableName) AS relation',
    {replacements: {tableName}, type: QueryTypes.SELECT, plain: true},
  );
  return relation !== null;
};

describe('a user configuration', () => {
  it('stores a configuration id as a v4 UUID', async () => {
    const {userConfig} = await createUserConfig();

    expect(userConfig.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4/);
  });

  it('deletes credentials with their configuration', async () => {
    const {userConfig} = await createUserConfig({
      credentials: [
        {
          subtitleSource: SubtitleSource.SUBSOURCE,
          credentialKind: CredentialKind.API_KEY,
          credentialSecret: {apiKey: 'first-api-key'},
        },
        {
          subtitleSource: SubtitleSource.SUBSOURCE,
          credentialKind: CredentialKind.API_KEY,
          credentialSecret: {apiKey: 'second-api-key'},
        },
      ],
    });

    await sequelize.query('DELETE FROM user_configs WHERE id = :id', {
      replacements: {id: userConfig.id},
    });

    expect(
      await UserConfigCredential.count({
        where: {userConfigId: userConfig.id},
      }),
    ).toBe(0);
  });

  it('moves updatedAt on an update and leaves createdAt alone', async () => {
    const {userConfig} = await createUserConfig();
    const {createdAt, updatedAt} = userConfig;

    await sequelize.query(
      "UPDATE user_configs SET created_at = created_at - interval '1 hour', updated_at = updated_at - interval '1 hour' WHERE id = :id",
      {replacements: {id: userConfig.id}},
    );
    const stale = await UserConfig.findByPk(userConfig.id, {
      attributes: ['id', 'createdAt', 'updatedAt'],
    });
    await stale.update({subtitleLanguageLimit: 5});

    const stored = await UserConfig.findByPk(userConfig.id, {
      attributes: ['createdAt', 'updatedAt'],
    });
    expect(stored.createdAt.getTime()).toBe(createdAt.getTime() - HOUR_IN_MS);
    expect(stored.updatedAt.getTime()).toBeGreaterThan(
      updatedAt.getTime() - HOUR_IN_MS,
    );
  });

  it('moves updatedAt on a bulk update', async () => {
    const {userConfig} = await createUserConfig();
    await sequelize.query(
      "UPDATE user_configs SET updated_at = updated_at - interval '1 hour' WHERE id = :id",
      {replacements: {id: userConfig.id}},
    );

    await UserConfig.update(
      {subtitleLanguageLimit: 5},
      {where: {id: userConfig.id}},
    );

    const stored = await UserConfig.findByPk(userConfig.id, {
      attributes: ['updatedAt'],
    });
    expect(stored.updatedAt.getTime()).toBeGreaterThan(
      userConfig.updatedAt.getTime() - HOUR_IN_MS,
    );
  });
});

describe('the user data migrations', () => {
  it('refuse to roll back while a configuration is stored', async () => {
    await createUserConfig();

    await expect(
      withMigrationRolledBack('create-user-configs', async () => {}),
    ).rejects.toThrow(
      'Refusing to roll back: 1 row(s) hold a user configuration.',
    );
    expect(await hasTable('user_configs')).toBe(true);
  });

  it('refuse to roll back while a credential is stored', async () => {
    await createUserConfig({
      credentials: [
        {
          subtitleSource: SubtitleSource.SUBSOURCE,
          credentialKind: CredentialKind.API_KEY,
          credentialSecret: {apiKey: 'stored-api-key'},
        },
      ],
    });

    await expect(
      withMigrationRolledBack('create-user-config-credentials', async () => {}),
    ).rejects.toThrow(
      'Refusing to roll back: 1 row(s) hold a user credential.',
    );
    expect(await hasTable('user_config_credentials')).toBe(true);
  });

  it('names the credential index within the PostgreSQL identifier limit', async () => {
    const indexNames = await sequelize.query(
      "SELECT indexname FROM pg_indexes WHERE tablename = 'user_config_credentials' AND indexdef LIKE '%credential_position%'",
      {type: QueryTypes.SELECT},
    );

    expect(indexNames).toEqual([
      {indexname: 'user_config_credentials_position_index'},
    ]);
  });
});

describe('a subtitle', () => {
  it('rejects a second subtitles row for the same site file and entry', async () => {
    await createSubtitle({siteFileId: 'site-file-duplicate'});

    await expect(
      createSubtitle({siteFileId: 'site-file-duplicate'}),
    ).rejects.toBeInstanceOf(UniqueConstraintError);
  });

  it('allows the same site file with another archive entry', async () => {
    await createSubtitle({siteFileId: 'site-file-pack'});
    await createSubtitle({
      siteFileId: 'site-file-pack',
      archiveEntryPath: 'Season 1/S01E01.srt',
    });

    const rows = await Subtitle.findAll({
      where: {siteFileId: 'site-file-pack'},
      attributes: ['archiveEntryPath'],
      order: [['archiveEntryPath', 'ASC']],
      raw: true,
    });
    expect(rows.map(row => row.archiveEntryPath)).toEqual([
      '',
      'Season 1/S01E01.srt',
    ]);
  });

  it('is not a site pack unless the site marks it', async () => {
    const subtitle = await createSubtitle();

    const stored = await Subtitle.findByPk(subtitle.id, {
      attributes: ['isSitePack'],
    });
    expect(stored.isSitePack).toBe(false);
  });

  it('refuses a file extension the subtitle core does not know', async () => {
    await expect(createSubtitle({fileExtension: 'sub'})).rejects.toBeInstanceOf(
      ValidationError,
    );
  });
});

describe('a video variant', () => {
  it('returns video sizes above 2^31 as numbers', async () => {
    const variant = await VideoVariant.create({
      videoId: 'tt0111161',
      videoHash: '0123456789abcdef',
      videoSizeBytes: VIDEO_SIZE_ABOVE_INT32,
      firstSeenAt: new Date(),
    });

    const stored = await VideoVariant.findByPk(variant.id, {
      attributes: ['videoSizeBytes'],
    });
    expect(stored.videoSizeBytes).toBe(VIDEO_SIZE_ABOVE_INT32);
  });
});

describe('a reference comparison', () => {
  it('stores NULL offset and ratio for a different time family', async () => {
    const [candidate, reference] = await Promise.all([
      createSubtitle(),
      createSubtitle(),
    ]);

    await SubtitleReferenceComparison.create({
      candidateSubtitleId: candidate.id,
      referenceSubtitleId: reference.id,
      isSameTimeFamily: false,
      timingOffsetMs: null,
      timingFpsRatio: null,
      matchedCueShare: 0.12,
      comparisonMethodVersion: 1,
      comparedAt: new Date(),
    });

    const stored = await SubtitleReferenceComparison.findOne({
      where: {candidateSubtitleId: candidate.id},
      attributes: ['timingOffsetMs', 'timingFpsRatio', 'matchedCueShare'],
    });
    expect(stored.timingOffsetMs).toBeNull();
    expect(stored.timingFpsRatio).toBeNull();
    expect(stored.matchedCueShare).toBe(0.12);
  });
});

describe('the list improvement switch migration', () => {
  const MIGRATION_NAME = 'add-list-improvement-switch-states';

  async function hasSwitchColumn() {
    const columns = await sequelize
      .getQueryInterface()
      .describeTable('user_configs');
    return 'list_improvement_switch_states' in columns;
  }

  it('drops the column on the way down and adds it again on the way up', async () => {
    await withMigrationRolledBack(MIGRATION_NAME, async () => {
      expect(await hasSwitchColumn()).toBe(false);
    });

    expect(await hasSwitchColumn()).toBe(true);
  });

  it('gives a configuration stored before it no states, leaving it to the defaults', async () => {
    let userConfigId;
    await withMigrationRolledBack(MIGRATION_NAME, async () => {
      userConfigId = await insertLegacyRow('user_configs', {
        id: crypto.randomUUID(),
        passwordHash: 'legacy-password-hash',
        languageCodes: ['tur'],
        subtitleSourceSwitchStates: {},
      });
    });

    const userConfig = await UserConfig.findByPk(userConfigId, {
      attributes: ['listImprovementSwitchStates'],
    });
    expect(userConfig.listImprovementSwitchStates).toEqual({});
  });

  it('refuses to roll back while a configuration stores a state', async () => {
    await createUserConfig({
      listImprovementSwitchStates: {[SubtitleSource.OPENSUBTITLES]: true},
    });

    await expect(
      withMigrationRolledBack(MIGRATION_NAME, async () => {}),
    ).rejects.toThrow(
      'Refusing to roll back: 1 row(s) hold a list improvement switch state.',
    );
    expect(await hasSwitchColumn()).toBe(true);
  });
});

describe('the subtitle file last use migration', () => {
  const MIGRATION_NAME = 'add-subtitle-file-last-used-at';

  async function hasLastUsedColumn() {
    const columns = await sequelize
      .getQueryInterface()
      .describeTable('subtitle_files');
    return 'file_last_used_at' in columns;
  }

  it('drops the column on the way down and adds it again on the way up', async () => {
    await withMigrationRolledBack(MIGRATION_NAME, async () => {
      expect(await hasLastUsedColumn()).toBe(false);
    });

    expect(await hasLastUsedColumn()).toBe(true);
  });

  it('gives a file stored before it a last use at the migration, not at its fetch', async () => {
    const fileFetchedAt = new Date('2026-10-01T08:00:00.000Z');
    const subtitle = await createSubtitle();
    await withMigrationRolledBack(MIGRATION_NAME, async () => {
      await insertLegacyRow('subtitle_files', {
        subtitleId: subtitle.id,
        fileContent: Buffer.from('legacy-file-content'),
        fileFormat: SubtitleFileFormat.SRT,
        fileEncoding: 'utf-8',
        fileSizeBytes: 19,
        contentKey: 'c'.repeat(64),
        fileFetchedAt,
        fileOrigin: SubtitleFileOrigin.DIRECT,
        cueCount: 1,
        lastCueEndMs: 3000,
        isFileValid: true,
      });
    });

    const subtitleFile = await SubtitleFile.findByPk(subtitle.id, {
      attributes: ['fileLastUsedAt'],
    });
    expect(subtitleFile.fileLastUsedAt.getTime()).toBeGreaterThan(
      fileFetchedAt.getTime() + DAY_IN_MS,
    );
  });

  it('refuses to roll back while a file records a use after its fetch', async () => {
    const subtitle = await createSubtitle();
    const {fileFetchedAt} = await createSubtitleFile(subtitle);
    await createSubtitleFile(await createSubtitle(), {
      fileLastUsedAt: new Date(fileFetchedAt.getTime() + HOUR_IN_MS),
    });

    await expect(
      withMigrationRolledBack(MIGRATION_NAME, async () => {}),
    ).rejects.toThrow(
      'Refusing to roll back: 1 row(s) record a use after their fetch.',
    );
    expect(await hasLastUsedColumn()).toBe(true);
  });
});

describe('the subtitle store expiry index migration', () => {
  const MIGRATION_NAME = 'add-subtitle-store-expiry-indexes';

  async function readExpiryIndexNames() {
    const indexes = await sequelize.query(
      `SELECT indexname FROM pg_indexes
        WHERE (tablename = 'subtitle_video_candidates'
               AND indexdef LIKE '%(candidate_last_seen_at)%')
           OR (tablename = 'subtitles'
               AND indexdef LIKE '%(site_metadata_updated_at)%')`,
      {type: QueryTypes.SELECT},
    );
    return indexes.map(({indexname}) => indexname).toSorted();
  }

  it('drops the indexes on the way down and builds them again on the way up', async () => {
    await withMigrationRolledBack(MIGRATION_NAME, async () => {
      expect(await readExpiryIndexNames()).toEqual([]);
    });

    expect(await readExpiryIndexNames()).toEqual([
      'subtitle_video_candidates_candidate_last_seen_at',
      'subtitles_site_metadata_updated_at',
    ]);
  });
});

describe('the subtitle delete cascade migration', () => {
  const MIGRATION_NAME = 'cascade-subtitle-deletes';

  async function createSubtitleWithDependents() {
    const [subtitle, otherSubtitle] = await Promise.all([
      createSubtitle(),
      createSubtitle(),
    ]);
    await Promise.all([
      createSubtitleFile(subtitle),
      createVideoCandidate(subtitle),
      createSubtitleLinks(subtitle),
      createReferenceComparison(subtitle, otherSubtitle),
      createReferenceComparison(otherSubtitle, subtitle),
    ]);
    return {subtitle, otherSubtitle};
  }

  it('deletes every row hanging on a deleted subtitle and keeps the other subtitle', async () => {
    const {subtitle, otherSubtitle} = await createSubtitleWithDependents();

    await Subtitle.destroy({where: {id: subtitle.id}});

    expect(await countSubtitleDependents(subtitle.id)).toEqual({
      fileCount: 0,
      candidateCount: 0,
      aliasCount: 0,
      hashMatchCount: 0,
      bindingCount: 0,
      comparisonCount: 0,
    });
    expect(await Subtitle.count({where: {id: otherSubtitle.id}})).toBe(1);
  });

  it('refuses to delete a subtitle with dependents on the way down', async () => {
    const {subtitle} = await createSubtitleWithDependents();
    await withMigrationRolledBack(MIGRATION_NAME, async () => {
      await expect(
        Subtitle.destroy({where: {id: subtitle.id}}),
      ).rejects.toBeInstanceOf(ForeignKeyConstraintError);
    });
  });
});

describe('the subtitle options migration', () => {
  const MIGRATION_NAME = 'add-subtitle-options';
  const OPTION_COLUMNS = [
    'subtitle_note_placements',
    'should_keep_ass_styling',
  ];

  async function listOptionColumns() {
    const columns = await sequelize
      .getQueryInterface()
      .describeTable('user_configs');
    return OPTION_COLUMNS.filter(column => column in columns);
  }

  it('drops the columns on the way down and adds them again on the way up', async () => {
    await withMigrationRolledBack(MIGRATION_NAME, async () => {
      expect(await listOptionColumns()).toEqual([]);
    });

    expect(await listOptionColumns()).toEqual(OPTION_COLUMNS);
  });

  it('gives a configuration stored before it no placements and converts its ASS', async () => {
    let userConfigId;
    await withMigrationRolledBack(MIGRATION_NAME, async () => {
      userConfigId = await insertLegacyRow('user_configs', {
        id: crypto.randomUUID(),
        passwordHash: 'legacy-password-hash',
        languageCodes: ['tur'],
        subtitleSourceSwitchStates: {},
      });
    });

    const userConfig = await UserConfig.findByPk(userConfigId, {
      attributes: ['subtitleNotePlacements', 'shouldKeepAssStyling'],
    });
    expect(userConfig.subtitleNotePlacements).toEqual({});
    expect(userConfig.shouldKeepAssStyling).toBe(false);
  });

  it('rolls back while every configuration keeps the defaults', async () => {
    await createUserConfig({
      subtitleNotePlacements: {
        'hearing-impaired': 'last',
        forced: 'last',
        'machine-translated': 'last',
      },
    });

    await expect(roundTripMigration(MIGRATION_NAME)).resolves.toBeUndefined();
  });

  it.each([
    ['a placement', {subtitleNotePlacements: {forced: 'hide'}}],
    ['kept ASS styling', {shouldKeepAssStyling: true}],
  ])(
    'refuses to roll back while a configuration stores %s',
    async (_optionName, options) => {
      await createUserConfig(options);

      await expect(
        withMigrationRolledBack(MIGRATION_NAME, async () => {}),
      ).rejects.toThrow(
        'Refusing to roll back: 1 row(s) hold a subtitle option.',
      );
      expect(await listOptionColumns()).toEqual(OPTION_COLUMNS);
    },
  );
});

describe('the subtitle sync options migration', () => {
  const MIGRATION_NAME = 'add-subtitle-sync-options';
  const SYNC_COLUMNS = [
    'is_subtitle_sync_enabled',
    'subtitle_sync_language_limit',
  ];

  async function describeUserConfigs() {
    return sequelize.getQueryInterface().describeTable('user_configs');
  }

  async function listSyncColumns() {
    const columns = await describeUserConfigs();
    return SYNC_COLUMNS.filter(column => column in columns);
  }

  async function insertLimitlessUserConfig(values) {
    return insertLegacyRow('user_configs', {
      id: crypto.randomUUID(),
      passwordHash: 'legacy-password-hash',
      languageCodes: ['tur'],
      subtitleSourceSwitchStates: {},
      ...values,
    });
  }

  async function readSyncSettings(userConfigId) {
    const userConfig = await UserConfig.findByPk(userConfigId, {
      attributes: [
        'subtitleLanguageLimit',
        'isSubtitleSyncEnabled',
        'subtitleSyncLanguageLimit',
      ],
    });
    return userConfig.toJSON();
  }

  it('lowers the synced limit to a lower per-language limit stored before it', async () => {
    let userConfigId;
    await withMigrationRolledBack(MIGRATION_NAME, async () => {
      userConfigId = await insertLimitlessUserConfig({
        subtitleLanguageLimit: 2,
      });
    });

    await expect(readSyncSettings(userConfigId)).resolves.toEqual({
      subtitleLanguageLimit: 2,
      isSubtitleSyncEnabled: true,
      subtitleSyncLanguageLimit: 2,
    });
  });

  it('rolls back while a lowered synced limit follows its per-language limit', async () => {
    await createUserConfig({
      subtitleLanguageLimit: 2,
      subtitleSyncLanguageLimit: 2,
    });

    await expect(roundTripMigration(MIGRATION_NAME)).resolves.toBeUndefined();
  });

  it('drops the columns on the way down and adds them again on the way up', async () => {
    await withMigrationRolledBack(MIGRATION_NAME, async () => {
      expect(await listSyncColumns()).toEqual([]);
    });

    expect(await listSyncColumns()).toEqual(SYNC_COLUMNS);
  });

  it('turns sync on with three synced subtitles for a configuration stored before it and keeps its limit', async () => {
    let userConfigId;
    await withMigrationRolledBack(MIGRATION_NAME, async () => {
      userConfigId = await insertLimitlessUserConfig();
    });

    const userConfig = await UserConfig.findByPk(userConfigId, {
      attributes: [
        'subtitleLanguageLimit',
        'isSubtitleSyncEnabled',
        'subtitleSyncLanguageLimit',
      ],
    });
    expect(userConfig.toJSON()).toEqual({
      subtitleLanguageLimit: 10,
      isSubtitleSyncEnabled: true,
      subtitleSyncLanguageLimit: 3,
    });
  });

  it('gives a configuration stored without a limit fifteen subtitles per language', async () => {
    const userConfigId = await insertLimitlessUserConfig();

    const userConfig = await UserConfig.findByPk(userConfigId, {
      attributes: ['subtitleLanguageLimit'],
    });
    expect(userConfig.subtitleLanguageLimit).toBe(15);
  });

  it('rolls back while every configuration keeps the sync defaults', async () => {
    await createUserConfig();

    await expect(roundTripMigration(MIGRATION_NAME)).resolves.toBeUndefined();
  });

  it.each([
    ['sync turned off', {isSubtitleSyncEnabled: false}],
    ['another synced subtitle limit', {subtitleSyncLanguageLimit: 5}],
  ])(
    'refuses to roll back while a configuration stores %s',
    async (_optionName, options) => {
      await createUserConfig(options);

      await expect(
        withMigrationRolledBack(MIGRATION_NAME, async () => {}),
      ).rejects.toThrow(
        'Refusing to roll back: 1 row(s) hold a subtitle sync option.',
      );
      expect(await listSyncColumns()).toEqual(SYNC_COLUMNS);
    },
  );
});

describe('the subtitle site part file ids migration', () => {
  const MIGRATION_NAME = 'add-subtitle-site-part-file-ids';

  async function hasPartColumn() {
    const columns = await sequelize
      .getQueryInterface()
      .describeTable('subtitles');
    return 'site_part_file_ids' in columns;
  }

  it('gives a subtitle stored before it no parts', async () => {
    let subtitleId;
    await withMigrationRolledBack(MIGRATION_NAME, async () => {
      expect(await hasPartColumn()).toBe(false);
      const seenAt = new Date();
      subtitleId = await insertLegacyRow('subtitles', {
        id: crypto.randomUUID(),
        urlCode: 'c'.repeat(64),
        subtitleSource: SubtitleSource.OPENSUBTITLES,
        siteFileId: 'legacy-site-file',
        fileExtension: 'srt',
        siteLanguageCode: 'tur',
        siteMetadataUpdatedAt: seenAt,
        firstSeenAt: seenAt,
      });
    });

    const subtitle = await Subtitle.findByPk(subtitleId, {
      attributes: ['sitePartFileIds'],
    });
    expect(subtitle.sitePartFileIds).toEqual([]);
  });

  it('rolls back while no subtitle has parts', async () => {
    await createSubtitle();

    await expect(roundTripMigration(MIGRATION_NAME)).resolves.toBeUndefined();
  });

  it('refuses to roll back while a subtitle has parts', async () => {
    await createSubtitle({
      siteFileId: '7002+7003',
      sitePartFileIds: ['7002', '7003'],
    });

    await expect(
      withMigrationRolledBack(MIGRATION_NAME, async () => {}),
    ).rejects.toThrow(
      'Refusing to roll back: 1 row(s) hold a multi-part subtitle.',
    );
    expect(await hasPartColumn()).toBe(true);
  });
});

describe('the subtitle sync helper language migration', () => {
  const MIGRATION_NAME = 'add-subtitle-sync-helper-language';

  async function describeHelperColumn() {
    const columns = await sequelize
      .getQueryInterface()
      .describeTable('user_configs');
    return columns.subtitle_sync_helper_language;
  }

  it('gives a configuration stored before it English as the helper', async () => {
    let userConfigId;
    await withMigrationRolledBack(MIGRATION_NAME, async () => {
      expect(await describeHelperColumn()).toBeUndefined();
      userConfigId = await insertLegacyRow('user_configs', {
        id: crypto.randomUUID(),
        passwordHash: 'legacy-password-hash',
        languageCodes: ['tur'],
        subtitleSourceSwitchStates: {},
      });
    });

    const userConfig = await UserConfig.findByPk(userConfigId, {
      attributes: ['subtitleSyncHelperLanguage'],
    });
    expect(userConfig.subtitleSyncHelperLanguage).toBe('eng');
  });

  it('adds a nullable column that defaults to English', async () => {
    expect(await describeHelperColumn()).toMatchObject({
      allowNull: true,
      defaultValue: 'eng',
    });
  });

  it('rolls back and up again while every configuration keeps English', async () => {
    await createUserConfig();
    const helperColumn = await describeHelperColumn();

    await expect(roundTripMigration(MIGRATION_NAME)).resolves.toBeUndefined();
    expect(await describeHelperColumn()).toEqual(helperColumn);
  });

  it.each([
    ['no helper', null],
    ['another helper', 'tur'],
  ])(
    'refuses to roll back while a configuration stores %s',
    async (_optionName, subtitleSyncHelperLanguage) => {
      await createUserConfig({subtitleSyncHelperLanguage});

      await expect(
        withMigrationRolledBack(MIGRATION_NAME, async () => {}),
      ).rejects.toThrow(
        'Refusing to roll back: 1 row(s) hold a subtitle sync helper language.',
      );
      expect(await describeHelperColumn()).toBeDefined();
    },
  );
});

describe('the data model migrations', () => {
  it.each(MIGRATED_TABLES)(
    'drops what %s builds on the way down and builds it again on the way up',
    async (migrationName, tableName) => {
      await withMigrationRolledBack(migrationName, async () => {
        expect(await hasTable(tableName)).toBe(false);
      });
      await roundTripMigration(migrationName);

      expect(await hasTable(tableName)).toBe(true);
    },
  );
});
