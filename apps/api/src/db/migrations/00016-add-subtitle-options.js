import {DataTypes} from 'sequelize';
import {dbUtils} from '../utils.js';

export const up = async ({context: queryInterface}) => {
  await queryInterface.sequelize.transaction(async transaction => {
    await queryInterface.addColumn(
      'user_configs',
      'subtitle_note_placements',
      {type: DataTypes.JSONB, allowNull: false, defaultValue: {}},
      {transaction},
    );
    await queryInterface.addColumn(
      'user_configs',
      'should_keep_ass_styling',
      {type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false},
      {transaction},
    );
  });
};

export const down = async ({context: queryInterface}) => {
  await queryInterface.sequelize.transaction(async transaction => {
    await dbUtils.refuseRollbackIf(
      {
        query: `SELECT 1 FROM user_configs
          WHERE should_keep_ass_styling
            OR EXISTS (
              SELECT 1 FROM jsonb_each_text(subtitle_note_placements)
              WHERE value <> 'last'
            )`,
        reason: 'hold a subtitle option',
        transaction,
      },
      queryInterface,
    );
    await queryInterface.removeColumn(
      'user_configs',
      'should_keep_ass_styling',
      {transaction},
    );
    await queryInterface.removeColumn(
      'user_configs',
      'subtitle_note_placements',
      {transaction},
    );
  });
};
