const SUBTITLE_FOREIGN_KEYS = [
  ['subtitle_video_bindings', 'subtitle_id'],
  ['subtitle_aliases', 'subtitle_id'],
  ['subtitle_files', 'subtitle_id'],
  ['subtitle_video_candidates', 'subtitle_id'],
  ['subtitle_hash_matches', 'subtitle_id'],
  ['subtitle_reference_comparisons', 'candidate_subtitle_id'],
  ['subtitle_reference_comparisons', 'reference_subtitle_id'],
];

async function replaceSubtitleForeignKeys(queryInterface, onDelete) {
  await queryInterface.sequelize.transaction(async transaction => {
    for (const [tableName, columnName] of SUBTITLE_FOREIGN_KEYS) {
      const constraintName = `${tableName}_${columnName}_fkey`;
      await queryInterface.removeConstraint(tableName, constraintName, {
        transaction,
      });
      await queryInterface.addConstraint(tableName, {
        type: 'foreign key',
        name: constraintName,
        fields: [columnName],
        references: {table: 'subtitles', field: 'id'},
        onDelete,
        transaction,
      });
    }
  });
}

export const up = ({context: queryInterface}) =>
  replaceSubtitleForeignKeys(queryInterface, 'CASCADE');

export const down = ({context: queryInterface}) =>
  replaceSubtitleForeignKeys(queryInterface, 'RESTRICT');
