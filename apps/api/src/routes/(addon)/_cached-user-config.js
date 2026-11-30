import {attemptAsync} from 'es-toolkit';
import {sha256} from 'melperjs/node';
import {getUuidField} from '@repo/shared/schemas/common.js';
import {isSameSecret} from '../../lib/crypto.js';
import {userConfigCache} from '../../lib/user-config-cache.js';

const userConfigIdField = getUuidField();

export async function readInstalledUserConfig({userConfigId, installCode}) {
  const parsed = userConfigIdField.safeParse(userConfigId);
  if (!parsed.success) {
    return null;
  }
  const cachedUserConfig = await userConfigCache.get(parsed.data);
  return cachedUserConfig &&
    isSameSecret(sha256(installCode), cachedUserConfig.installCodeDigest)
    ? cachedUserConfig
    : null;
}

export async function identifyInstalledUserConfig(request) {
  const [, cachedUserConfig] = await attemptAsync(() =>
    readInstalledUserConfig(request.params),
  );
  return cachedUserConfig?.userConfigId ?? null;
}
