import {sha256} from 'melperjs/node';
import {UserConfig} from '../db/models/user-config.js';
import {config} from '../config/index.js';
import {RedisCache} from '../redis/cache.js';
import {toInstallCode} from './crypto.js';

export const userConfigCache = new RedisCache({
  prefix: 'user-config-cache:v5:',
  ttl: () => config.userConfigCacheTtl,
  load: async userConfigId => {
    const userConfig = await UserConfig.withScope('withCredentials')
      .withScope('withInstallCode')
      .findByPk(userConfigId);
    return userConfig && toCachedUserConfig(userConfig);
  },
});

function toCachedUserConfig(userConfig) {
  return {
    userConfigId: userConfig.id,
    installCodeDigest: sha256(toInstallCode(userConfig.passwordHash)),
    languageCodes: userConfig.languageCodes,
    subtitleLanguageLimit: userConfig.subtitleLanguageLimit,
    subtitleSourceSwitchStates: userConfig.subtitleSourceSwitchStates,
    listImprovementSwitchStates: userConfig.listImprovementSwitchStates,
    subtitleNotePlacements: userConfig.subtitleNotePlacements,
    shouldKeepAssStyling: userConfig.shouldKeepAssStyling,
    isSubtitleSyncEnabled: userConfig.isSubtitleSyncEnabled,
    subtitleSyncLanguageLimit: userConfig.subtitleSyncLanguageLimit,
    subtitleSyncHelperLanguage: userConfig.subtitleSyncHelperLanguage,
    credentials: userConfig.credentials.map(credential => ({
      credentialId: credential.id,
      subtitleSource: credential.subtitleSource,
      credentialKind: credential.credentialKind,
      sealedSecret: credential.credentialSecret,
      credentialPosition: credential.credentialPosition,
      credentialStatus: credential.credentialStatus,
      credentialCheckedAt: toIsoString(credential.credentialCheckedAt),
      quotaRemainingCount: credential.quotaRemainingCount,
      quotaResetAt: toIsoString(credential.quotaResetAt),
    })),
  };
}

function toIsoString(date) {
  return date?.toISOString() ?? null;
}
