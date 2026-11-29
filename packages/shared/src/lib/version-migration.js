export function createVersionMigration(migrationSteps) {
  const latestVersion = migrationSteps.length + 1;
  return {
    latestVersion,
    migrate(record, version) {
      if (
        !Number.isInteger(version) ||
        version < 1 ||
        version > latestVersion
      ) {
        throw new RangeError(
          `Version must be an integer from 1 to ${latestVersion}.`,
        );
      }
      return migrationSteps
        .slice(version - 1)
        .reduce((migrated, migrationStep) => migrationStep(migrated), record);
    },
  };
}
