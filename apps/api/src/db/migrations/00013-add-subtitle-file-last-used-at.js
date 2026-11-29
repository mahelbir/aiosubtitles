import {DataTypes} from 'sequelize';
import {dbUtils} from '../utils.js';

export const up = async ({context: queryInterface}) => {
  await queryInterface.sequelize.transaction(async transaction => {
    await queryInterface.addColumn(
      'subtitle_files',
      'file_last_used_at',
      {type: DataTypes.DATE, allowNull: true},
      {transaction},
    );
    await queryInterface.bulkUpdate(
      'subtitle_files',
      {file_last_used_at: queryInterface.sequelize.col('file_fetched_at')},
      {},
      {transaction},
    );
    await queryInterface.changeColumn(
      'subtitle_files',
      'file_last_used_at',
      {type: DataTypes.DATE, allowNull: false},
      {transaction},
    );
    await queryInterface.addIndex('subtitle_files', {
      fields: ['file_last_used_at'],
      transaction,
    });
  });
};

export const down = async ({context: queryInterface}) => {
  await queryInterface.sequelize.transaction(async transaction => {
    await dbUtils.refuseRollbackIf(
      {
        query:
          'SELECT 1 FROM subtitle_files WHERE file_last_used_at <> file_fetched_at',
        reason: 'record a use after their fetch',
        transaction,
      },
      queryInterface,
    );
    await queryInterface.removeColumn('subtitle_files', 'file_last_used_at', {
      transaction,
    });
  });
};
