import {DataTypes} from 'sequelize';
import {dbUtils} from '../utils.js';

function changeSubtitleLanguageLimitDefault(
  queryInterface,
  defaultValue,
  transaction,
) {
  return queryInterface.changeColumn(
    'user_configs',
    'subtitle_language_limit',
    {type: DataTypes.SMALLINT, allowNull: false, defaultValue},
    {transaction},
  );
}

export const up = async ({context: queryInterface}) => {
  await queryInterface.sequelize.transaction(async transaction => {
    await queryInterface.addColumn(
      'user_configs',
      'is_subtitle_sync_enabled',
      {type: DataTypes.BOOLEAN, allowNull: false, defaultValue: true},
      {transaction},
    );
    await queryInterface.addColumn(
      'user_configs',
      'subtitle_sync_language_limit',
      {type: DataTypes.SMALLINT, allowNull: false, defaultValue: 3},
      {transaction},
    );
    await queryInterface.sequelize.query(
      `UPDATE user_configs
        SET subtitle_sync_language_limit = LEAST(3, subtitle_language_limit)
        WHERE subtitle_language_limit < 3`,
      {transaction},
    );
    await changeSubtitleLanguageLimitDefault(queryInterface, 15, transaction);
  });
};

export const down = async ({context: queryInterface}) => {
  await queryInterface.sequelize.transaction(async transaction => {
    await dbUtils.refuseRollbackIf(
      {
        query: `SELECT 1 FROM user_configs
          WHERE NOT is_subtitle_sync_enabled
            OR subtitle_sync_language_limit
              <> LEAST(3, subtitle_language_limit)`,
        reason: 'hold a subtitle sync option',
        transaction,
      },
      queryInterface,
    );
    await changeSubtitleLanguageLimitDefault(queryInterface, 10, transaction);
    await queryInterface.removeColumn(
      'user_configs',
      'subtitle_sync_language_limit',
      {transaction},
    );
    await queryInterface.removeColumn(
      'user_configs',
      'is_subtitle_sync_enabled',
      {transaction},
    );
  });
};
