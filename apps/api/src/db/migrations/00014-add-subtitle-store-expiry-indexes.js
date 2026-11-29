const EXPIRY_INDEXES = [
  ['subtitle_video_candidates', 'candidate_last_seen_at'],
  ['subtitles', 'site_metadata_updated_at'],
];

export const up = async ({context: queryInterface}) => {
  await queryInterface.sequelize.transaction(async transaction => {
    for (const [tableName, columnName] of EXPIRY_INDEXES) {
      await queryInterface.addIndex(tableName, {
        fields: [columnName],
        transaction,
      });
    }
  });
};

export const down = async ({context: queryInterface}) => {
  await queryInterface.sequelize.transaction(async transaction => {
    for (const [tableName, columnName] of EXPIRY_INDEXES) {
      await queryInterface.removeIndex(tableName, [columnName], {transaction});
    }
  });
};
