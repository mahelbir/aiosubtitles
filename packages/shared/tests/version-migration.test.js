import {describe, expect, it} from 'vitest';
import {createVersionMigration} from '../src/lib/version-migration.js';

const renameLimit = ({limit, ...record}) => ({...record, rowLimit: limit});
const addTheme = record => ({...record, theme: 'dark'});

describe('createVersionMigration', () => {
  it('counts the first version as 1 when there is no step yet', () => {
    const migration = createVersionMigration([]);

    expect(migration.latestVersion).toBe(1);
    expect(migration.migrate({limit: 5}, 1)).toEqual({limit: 5});
  });

  it('puts the latest version one past the last step', () => {
    expect(createVersionMigration([renameLimit, addTheme]).latestVersion).toBe(
      3,
    );
  });

  it('runs every step after the given version, in order', () => {
    const migration = createVersionMigration([renameLimit, addTheme]);

    expect(migration.migrate({limit: 5}, 1)).toEqual({
      rowLimit: 5,
      theme: 'dark',
    });
  });

  it('starts from the step of the given version', () => {
    const migration = createVersionMigration([renameLimit, addTheme]);

    expect(migration.migrate({rowLimit: 5}, 2)).toEqual({
      rowLimit: 5,
      theme: 'dark',
    });
  });

  it('leaves a record at the latest version as it is', () => {
    const migration = createVersionMigration([renameLimit, addTheme]);
    const record = {rowLimit: 5, theme: 'light'};

    expect(migration.migrate(record, 3)).toBe(record);
  });

  it.each([0, 4, 1.5, '1', null])('refuses version %j', version => {
    const migration = createVersionMigration([renameLimit, addTheme]);

    expect(() => migration.migrate({}, version)).toThrow(RangeError);
  });
});
