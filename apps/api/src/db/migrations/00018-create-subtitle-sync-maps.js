import {DataTypes} from 'sequelize';
import {IDENTIFIER_COLLATION, withCollation} from '../collation.js';

export const up = async ({context: queryInterface}) => {
  const subtitleReference = () => ({
    type: DataTypes.UUID,
    primaryKey: true,
    references: {model: 'subtitles', key: 'id'},
    onDelete: 'CASCADE',
  });
  await queryInterface.sequelize.transaction(async transaction => {
    await queryInterface.createTable(
      'subtitle_sync_maps',
      {
        candidate_subtitle_id: subtitleReference(),
        reference_subtitle_id: subtitleReference(),
        sync_method_version: {type: DataTypes.SMALLINT, allowNull: false},
        sync_verdict: {
          type: withCollation(DataTypes.TEXT, IDENTIFIER_COLLATION),
          allowNull: false,
        },
        timing_map: {
          type: DataTypes.JSONB,
          allowNull: true,
          defaultValue: null,
        },
        sync_coverage: {
          type: DataTypes.DECIMAL,
          allowNull: true,
          defaultValue: null,
        },
        sync_residual_p90_ms: {
          type: DataTypes.INTEGER,
          allowNull: true,
          defaultValue: null,
        },
        synced_at: {type: DataTypes.DATE, allowNull: false},
      },
      {transaction},
    );
    await queryInterface.addIndex('subtitle_sync_maps', {
      fields: ['reference_subtitle_id'],
      transaction,
    });
  });
};

export const down = async ({context: queryInterface}) => {
  await queryInterface.dropTable('subtitle_sync_maps');
};
