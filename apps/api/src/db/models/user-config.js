import {DataTypes} from 'sequelize';
import {
  IS_SUBTITLE_SYNC_ENABLED_DEFAULT,
  SHOULD_KEEP_ASS_STYLING_DEFAULT,
  SUBTITLE_LANGUAGE_LIMIT_DEFAULT,
  SUBTITLE_SYNC_HELPER_LANGUAGE_DEFAULT,
  SUBTITLE_SYNC_LANGUAGE_LIMIT_DEFAULT,
} from '@repo/shared/constants/user-config.js';
import {sequelize} from '../index.js';
import {BaseModel} from '../base-model.js';
import {uuidV4} from '../../lib/common.js';
import {dbUtils} from '../utils.js';
import {UserConfigCredential} from './user-config-credential.js';

export class UserConfig extends BaseModel {
  static sensitiveAttributes = ['passwordHash'];
  static installCodeAttributes = ['passwordHash'];
  static credentialsInclude = {
    association: 'credentials',
    attributes: UserConfigCredential.embeddedAttributes,
  };
}

UserConfig.init(
  {
    id: dbUtils.uuidPrimaryKey(uuidV4),
    passwordHash: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    languageCodes: {
      type: DataTypes.ARRAY(DataTypes.TEXT),
      allowNull: false,
    },
    subtitleLanguageLimit: {
      type: DataTypes.SMALLINT,
      allowNull: false,
      defaultValue: SUBTITLE_LANGUAGE_LIMIT_DEFAULT,
    },
    subtitleSourceSwitchStates: {
      type: DataTypes.JSONB,
      allowNull: false,
    },
    listImprovementSwitchStates: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    subtitleNotePlacements: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    shouldKeepAssStyling: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: SHOULD_KEEP_ASS_STYLING_DEFAULT,
    },
    isSubtitleSyncEnabled: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: IS_SUBTITLE_SYNC_ENABLED_DEFAULT,
    },
    subtitleSyncLanguageLimit: {
      type: DataTypes.SMALLINT,
      allowNull: false,
      defaultValue: SUBTITLE_SYNC_LANGUAGE_LIMIT_DEFAULT,
    },
    subtitleSyncHelperLanguage: {
      type: DataTypes.TEXT,
      allowNull: true,
      defaultValue: SUBTITLE_SYNC_HELPER_LANGUAGE_DEFAULT,
    },
  },
  {
    sequelize,
    tableName: 'user_configs',
    timestamps: true,
  },
);
