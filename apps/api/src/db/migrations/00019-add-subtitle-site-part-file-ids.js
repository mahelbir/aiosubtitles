import {DataTypes} from 'sequelize';
import {IDENTIFIER_COLLATION, withCollation} from '../collation.js';
import {dbUtils} from '../utils.js';

export const up = async ({context: queryInterface}) => {
  await queryInterface.addColumn('subtitles', 'site_part_file_ids', {
    type: withCollation(DataTypes.ARRAY(DataTypes.TEXT), IDENTIFIER_COLLATION),
    allowNull: false,
    defaultValue: queryInterface.sequelize.literal(`'{}'`),
  });
};

export const down = async ({context: queryInterface}) => {
  await queryInterface.sequelize.transaction(async transaction => {
    await dbUtils.refuseRollbackIf(
      {
        query: `SELECT 1 FROM subtitles
          WHERE cardinality(site_part_file_ids) > 0`,
        reason: 'hold a multi-part subtitle',
        transaction,
      },
      queryInterface,
    );
    await queryInterface.removeColumn('subtitles', 'site_part_file_ids', {
      transaction,
    });
  });
};
