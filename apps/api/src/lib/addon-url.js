const ADDON_PATH = '/addon';

export const ADDON_INSTALL_ROUTE_PREFIX = `${ADDON_PATH}/:userConfigId/:installCode`;

export function getAddonInstallUrl({baseUrl, userConfigId, installCode}) {
  return `${baseUrl}${ADDON_PATH}/${userConfigId}/${installCode}`;
}
