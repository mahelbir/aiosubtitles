import {DataTypes} from 'sequelize';
import {IDENTIFIER_COLLATION, withCollation} from '../collation.js';
import {dbUtils} from '../utils.js';

export const up = async ({context: queryInterface}) => {
  await queryInterface.addColumn(
    'user_configs',
    'subtitle_sync_helper_language',
    {
      type: withCollation(DataTypes.TEXT, IDENTIFIER_COLLATION),
      allowNull: true,
      defaultValue: 'eng',
    },
  );
};

export const down = async ({context: queryInterface}) => {
  await queryInterface.sequelize.transaction(async transaction => {
    await dbUtils.refuseRollbackIf(
      {
        query: `SELECT 1 FROM user_configs
          WHERE subtitle_sync_helper_language IS DISTINCT FROM 'eng'`,
        reason: 'hold a subtitle sync helper language',
        transaction,
      },
      queryInterface,
    );
    await queryInterface.removeColumn(
      'user_configs',
      'subtitle_sync_helper_language',
      {transaction},
    );
  });
};
