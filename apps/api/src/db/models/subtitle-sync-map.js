import {DataTypes} from 'sequelize';
import {timingMapSchema} from '@repo/shared/schemas/timing-map.js';
import {SubtitleSyncVerdict} from '../../lib/subtitle-sync/subtitle-sync-enums.js';
import {sequelize} from '../index.js';
import {BaseModel} from '../base-model.js';
import {dbUtils} from '../utils.js';

export class SubtitleSyncMap extends BaseModel {
  static verdictAttributes = [
    'candidateSubtitleId',
    'referenceSubtitleId',
    'syncVerdict',
    'timingMap',
  ];
}

SubtitleSyncMap.init(
  {
    candidateSubtitleId: {
      type: DataTypes.UUID,
      primaryKey: true,
    },
    referenceSubtitleId: {
      type: DataTypes.UUID,
      primaryKey: true,
    },
    syncMethodVersion: {
      type: DataTypes.SMALLINT,
      allowNull: false,
    },
    syncVerdict: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: {isIn: [SubtitleSyncVerdict.values]},
    },
    timingMap: {
      type: DataTypes.JSONB,
      allowNull: true,
      defaultValue: null,
      validate: {
        isTimingMap(timingMap) {
          if (
            timingMap !== null &&
            !timingMapSchema.safeParse(timingMap).success
          ) {
            throw new Error('Invalid subtitle timing map.');
          }
        },
      },
    },
    syncCoverage: {
      type: DataTypes.DECIMAL,
      allowNull: true,
      defaultValue: null,
      get: dbUtils.asNumber('syncCoverage'),
    },
    syncResidualP90Ms: {
      type: DataTypes.INTEGER,
      allowNull: true,
      defaultValue: null,
    },
    syncedAt: {
      type: DataTypes.DATE,
      allowNull: false,
    },
  },
  {
    sequelize,
    tableName: 'subtitle_sync_maps',
  },
);
