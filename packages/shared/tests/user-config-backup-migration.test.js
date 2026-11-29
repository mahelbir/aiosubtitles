import {readFileSync} from 'node:fs';
import {describe, expect, it, vi} from 'vitest';
import {SubtitleSource} from '../src/constants/subtitle-source.js';
import {readUserConfigBackup} from '../src/lib/user-config-backup.js';

const {raiseLimitStep} = vi.hoisted(() => ({
  raiseLimitStep: vi.fn(backup => ({
    ...backup,
    userConfig: {
      ...backup.userConfig,
      subtitleLanguageLimit: backup.userConfig.subtitleLanguageLimit + 1,
    },
  })),
}));

vi.mock('../src/lib/user-config-backup-migration.js', async () => {
  const {createVersionMigration} =
    await import('../src/lib/version-migration.js');
  return {userConfigBackupMigration: createVersionMigration([raiseLimitStep])};
});

const V1_BACKUP_TEXT = readFileSync(
  new URL('./fixtures/user-config-backup/v1.json', import.meta.url),
  'utf8',
);

const ALL_SUBTITLE_SOURCE_OPTIONS = SubtitleSource.values.map(
  subtitleSource => ({
    subtitleSource,
    credentialKinds: SubtitleSource.item(subtitleSource).credentialKinds,
  }),
);

function read(text) {
  return readUserConfigBackup(text, {
    subtitleSourceOptions: ALL_SUBTITLE_SOURCE_OPTIONS,
  });
}

describe('reading an older backup', () => {
  it('runs every step from the version of the file up', () => {
    const {data} = read(V1_BACKUP_TEXT);

    expect(data.userConfigBackup).toMatchObject({
      formatVersion: 2,
      userConfig: {subtitleLanguageLimit: 6},
    });
  });

  it('refuses a file a step cannot read', () => {
    raiseLimitStep.mockImplementationOnce(() => {
      throw new TypeError('Cannot read the old field.');
    });

    expect(read(V1_BACKUP_TEXT).error.issues[0].message).toBe(
      'This is not an AIOSubtitles configuration file',
    );
  });
});
