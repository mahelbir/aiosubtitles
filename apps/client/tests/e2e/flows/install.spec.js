import {SubtitleLanguage} from '@repo/shared/constants/subtitle-language.js';
import {getMain} from '../lib/locators.js';
import {expectToasts} from '../lib/toasts.js';
import {
  callApi,
  expect,
  getUserConfigPath,
  openConfigure,
  openSignedIn,
  test,
} from '../lib/user-configs.js';

const PASSWORD = 'correct horse';
const STORED_LANGUAGE_CODES = [SubtitleLanguage.TUR];
const INSTALL_TAB = {tab: 'install'};
const SAVE_FIRST_TEXT = 'Save to get your install link.';

function readClipboard(page) {
  return page.evaluate(() => navigator.clipboard.readText());
}

function getInstallLink(page) {
  return getMain(page).getByRole('link', {
    name: 'Install in Stremio app',
    exact: true,
  });
}

function getWebInstallLink(page) {
  return getMain(page).getByRole('link', {
    name: 'Install in Stremio Web',
    exact: true,
  });
}

function getNuvioInstallLink(page) {
  return getMain(page).getByRole('link', {
    name: 'Install in Nuvio',
    exact: true,
  });
}

function getManifestUrlField(page) {
  return getMain(page).getByRole('textbox', {
    name: 'Addon URL',
    exact: true,
  });
}

function getCopyButton(page) {
  return getMain(page).getByRole('button', {name: 'Copy link', exact: true});
}

async function readManifestUrl(request, {userConfigId, sessionToken}) {
  const {manifestUrl} = await callApi(
    request,
    'GET',
    getUserConfigPath(userConfigId),
    {sessionToken},
  );
  return manifestUrl;
}

test.describe('install', () => {
  test.describe('a new user', () => {
    test('sees only the save hint before the first save', async ({page}) => {
      await openConfigure(page, INSTALL_TAB);

      await expect(getMain(page).getByText(SAVE_FIRST_TEXT)).toBeVisible();
      await expect(getInstallLink(page)).toHaveCount(0);
      await expect(getCopyButton(page)).toHaveCount(0);
    });
  });

  test.describe('the manifest link', () => {
    test('links Stremio to the manifest URL the API returned', async ({
      page,
      request,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      const manifestUrl = new URL(await readManifestUrl(request, userConfig));

      await openSignedIn(page, userConfig, INSTALL_TAB);

      const installLink = getInstallLink(page);
      await expect(installLink).toHaveAttribute(
        'href',
        `stremio://${manifestUrl.host}${manifestUrl.pathname}`,
      );
      const href = await installLink.getAttribute('href');
      expect(href.startsWith('stremio://')).toBe(true);
      expect(
        href.endsWith(`/addon/${userConfig.userConfigId}/manifest.json`),
      ).toBe(true);
      await expect(getManifestUrlField(page)).toHaveValue(manifestUrl.href);
      await expect(getManifestUrlField(page)).not.toBeEditable();
      await expect(getMain(page).getByText(SAVE_FIRST_TEXT)).toHaveCount(0);
    });

    test('links Stremio Web to the manifest URL in a new tab', async ({
      page,
      request,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      const manifestUrl = await readManifestUrl(request, userConfig);

      await openSignedIn(page, userConfig, INSTALL_TAB);

      const webInstallLink = getWebInstallLink(page);
      await expect(webInstallLink).toHaveAttribute(
        'href',
        `https://web.stremio.com/#/addons?addon=${encodeURIComponent(manifestUrl)}`,
      );
      await expect(webInstallLink).toHaveAttribute('target', '_blank');
    });

    test('links Nuvio to the manifest URL', async ({
      page,
      request,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      const {host, pathname} = new URL(
        await readManifestUrl(request, userConfig),
      );

      await openSignedIn(page, userConfig, INSTALL_TAB);

      await expect(getNuvioInstallLink(page)).toHaveAttribute(
        'href',
        `nuvio://${host}${pathname}`,
      );
    });

    test('Copy puts the manifest URL on the clipboard and says so', async ({
      page,
      context,
      request,
      userConfigs,
    }) => {
      await context.grantPermissions(['clipboard-read', 'clipboard-write']);
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      const manifestUrl = await readManifestUrl(request, userConfig);
      await openSignedIn(page, userConfig, INSTALL_TAB);

      const copyButton = getCopyButton(page);
      await expect(copyButton).toBeVisible();
      await copyButton.click();

      await expectToasts(page, ['Link copied.']);
      expect(await readClipboard(page)).toBe(manifestUrl);
    });
  });
});
