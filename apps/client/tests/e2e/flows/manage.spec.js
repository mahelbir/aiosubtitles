import {readFile} from 'node:fs/promises';
import {StatusCodes} from 'http-status-codes';
import {ADDON_MANIFEST_VERSION} from '@repo/shared/constants/app.js';
import {CredentialKind} from '@repo/shared/constants/credential.js';
import {SubtitleLanguage} from '@repo/shared/constants/subtitle-language.js';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {
  IS_SUBTITLE_SYNC_ENABLED_DEFAULT,
  SUBTITLE_LANGUAGE_LIMIT_DEFAULT,
  SUBTITLE_SYNC_HELPER_LANGUAGE_DEFAULT,
  SUBTITLE_SYNC_LANGUAGE_LIMIT_DEFAULT,
  USER_CONFIG_BACKUP_FORMAT,
} from '@repo/shared/constants/user-config.js';
import {userConfigBackupMigration} from '@repo/shared/lib/user-config-backup-migration.js';
import {THESUBTITLEDB_VALID_API_KEY} from '../../../../api/tests/e2e/fixture-credentials.js';
import {getApiUrl, getFailedRequestPattern} from '../lib/api.js';
import {getMain, getVisibleText} from '../lib/locators.js';
import {expectSearchParams} from '../lib/page.js';
import {recordRequests} from '../lib/requests.js';
import {expectToasts, getToasts} from '../lib/toasts.js';
import {
  LOGIN_REFUSAL,
  NOT_SAVED_YET_TEXT,
  SESSION_REFUSAL,
  USER_CONFIG_PATH,
  USER_CONFIG_SESSIONS_PATH,
  addLanguage,
  callApi,
  expect,
  getConfigurationIdField,
  getLanguage,
  getManifestUrlField,
  getOpenConfigurationLink,
  getPasswordDialog,
  getPasswordField,
  getSetPasswordDialog,
  getUnsavedNotice,
  getUserConfigPath,
  getVisibleSaveButton,
  openConfigure,
  openSection,
  openSignedIn,
  readManifestUrl,
  readSessionToken,
  saveAndSettle,
  submitPassword,
  test,
} from '../lib/user-configs.js';

const PASSWORD = 'correct horse';
const NEW_PASSWORD = 'battery staple';
const THIRD_PASSWORD = 'tissue paper';
const ENGLISH = SubtitleLanguage.label(SubtitleLanguage.ENG);
const STORED_LANGUAGE_CODES = [SubtitleLanguage.TUR];
const MANAGE_TAB = {tab: 'manage'};
const DELETED_TEXT = 'Configuration deleted.';
const DELETE_NOTE = 'Subtitles already stored keep working.';
const USER_CONFIG_PASSWORD_PATH = `${USER_CONFIG_PATH}/password`;
const BACKUP_FILE_NAME_PATTERN =
  /^aiosubtitles-config-\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}\.json$/;
const IMPORTED_TOAST_PATTERN =
  /^Settings loaded from the backup of .+\. Save to apply them\.$/;
const THESUBTITLEDB_KEY = {
  subtitleSource: SubtitleSource.THESUBTITLEDB,
  credentialKind: CredentialKind.API_KEY,
  credentialSecret: {apiKey: THESUBTITLEDB_VALID_API_KEY},
};

function getExportButton(page) {
  return getMain(page).getByRole('button', {name: 'Export', exact: true});
}

function getImportButton(page) {
  return getMain(page).getByRole('button', {name: 'Import', exact: true});
}

function getKeysSwitch(page) {
  return getMain(page).getByRole('switch', {
    name: 'Include keys and passwords',
    exact: true,
  });
}

async function exportBackup(page) {
  const downloaded = page.waitForEvent('download');
  await getExportButton(page).click();
  const download = await downloaded;
  return {
    fileName: download.suggestedFilename(),
    backup: JSON.parse(await readFile(await download.path(), 'utf8')),
  };
}

async function importBackup(page, contents) {
  const chosen = page.waitForEvent('filechooser');
  await getImportButton(page).click();
  const fileChooser = await chosen;
  await fileChooser.setFiles({
    name: 'aiosubtitles-config.json',
    mimeType: 'application/json',
    buffer: Buffer.from(
      typeof contents === 'string' ? contents : JSON.stringify(contents),
    ),
  });
}

function toBackup(userConfig) {
  return {
    format: USER_CONFIG_BACKUP_FORMAT,
    formatVersion: userConfigBackupMigration.latestVersion,
    addonManifestVersion: ADDON_MANIFEST_VERSION,
    exportedAt: '2026-11-29T14:03:27.000Z',
    userConfig: {
      languageCodes: STORED_LANGUAGE_CODES,
      subtitleLanguageLimit: 10,
      subtitleSourceSwitchStates: {},
      listImprovementSwitchStates: {},
      ...userConfig,
    },
  };
}

async function readSavedUserConfig(request, {userConfigId, sessionToken}) {
  return callApi(request, 'GET', getUserConfigPath(userConfigId), {
    sessionToken,
  });
}

function getChangePasswordButton(page) {
  return getMain(page).getByRole('button', {
    name: 'Change password',
    exact: true,
  });
}

function getDeleteButton(page) {
  return getMain(page).getByRole('button', {
    name: 'Delete configuration',
    exact: true,
  });
}

function getDeleteDialog(page) {
  return page.getByRole('alertdialog');
}

async function acknowledgePasswordChange(page) {
  const alert = page.getByRole('alertdialog', {name: 'Password changed.'});
  await expect(
    alert.getByText(
      'Your addon URL has been updated. To continue receiving subtitles, reinstall the addon on every device where it is installed.',
    ),
  ).toBeVisible();
  await expect(getToasts(page)).toHaveCount(0);
  await alert.getByRole('button', {name: 'OK', exact: true}).click();
  await expect(alert).toHaveCount(0);
}

async function fillChangePassword(page, {currentPassword, newPassword}) {
  const main = getMain(page);
  const currentPasswordField = main.getByLabel('Current password', {
    exact: true,
  });
  await expect(currentPasswordField).toBeVisible();
  await currentPasswordField.fill(currentPassword);
  await main.getByLabel('New password', {exact: true}).fill(newPassword);
  await main.getByLabel('Repeat new password', {exact: true}).fill(newPassword);
}

async function openDeleteDialog(page) {
  const deleteButton = getDeleteButton(page);
  await expect(deleteButton).toBeVisible();
  await deleteButton.click();
  await expect(getDeleteDialog(page)).toBeVisible();
}

async function confirmDelete(page, password) {
  const dialog = getDeleteDialog(page);
  await getPasswordField(dialog).fill(password);
  await dialog
    .getByRole('button', {name: 'Delete configuration', exact: true})
    .click();
}

async function dismissPasswordPrompt(page) {
  const passwordDialog = getPasswordDialog(page);
  await expect(passwordDialog).toBeVisible();
  await passwordDialog
    .getByRole('button', {name: 'Cancel', exact: true})
    .click();
  await expect(passwordDialog).toHaveCount(0);
}

async function expectEntryFlow(page, userConfigId) {
  await expectSearchParams(page).toEqual({});
  await expect(getVisibleText(page, NOT_SAVED_YET_TEXT)).toBeVisible();
  expect(await readSessionToken(page, userConfigId)).toBeNull();
}

test.describe('manage', () => {
  test.describe('a new user', () => {
    test('can only import before the first save', async ({page}) => {
      await openConfigure(page, MANAGE_TAB);

      await expect(getImportButton(page)).toBeVisible();
      await expect(
        getMain(page).getByText('Save to export your settings.'),
      ).toBeVisible();
      await expect(getExportButton(page)).toHaveCount(0);
      await expect(getChangePasswordButton(page)).toHaveCount(0);
      await expect(getDeleteButton(page)).toHaveCount(0);
    });

    test('fills the new configuration from an imported file', async ({
      page,
    }) => {
      await openConfigure(page, MANAGE_TAB);

      await importBackup(
        page,
        toBackup({languageCodes: [SubtitleLanguage.ENG]}),
      );

      await expect(getToasts(page)).toHaveText([IMPORTED_TOAST_PATTERN]);
      await openSection(page, 'Subtitles');
      await expect(getLanguage(page, ENGLISH)).toBeVisible();
    });

    test('creates the configuration with the imported keys on its first save', async ({
      page,
      request,
      userConfigs,
    }) => {
      await openConfigure(page, MANAGE_TAB);
      await importBackup(page, toBackup({credentials: [THESUBTITLEDB_KEY]}));

      await getVisibleSaveButton(page).click();
      const dialog = getSetPasswordDialog(page);
      await getPasswordField(dialog).fill(PASSWORD);
      await dialog.getByLabel('Repeat password', {exact: true}).fill(PASSWORD);
      await dialog.getByLabel('Repeat password', {exact: true}).press('Enter');

      await expect(page).toHaveURL(/[?&]userConfigId=[0-9a-f-]{36}/);
      const userConfigId = new URL(page.url()).searchParams.get('userConfigId');
      userConfigs.track({userConfigId, password: PASSWORD});
      const {sessionToken} = await callApi(
        request,
        'POST',
        `${getUserConfigPath(userConfigId)}/sessions`,
        {data: {password: PASSWORD}},
      );
      expect(
        await readSavedUserConfig(request, {userConfigId, sessionToken}),
      ).toMatchObject({
        languageCodes: STORED_LANGUAGE_CODES,
        credentials: [
          {
            subtitleSource: THESUBTITLEDB_KEY.subtitleSource,
            credentialSecret: THESUBTITLEDB_KEY.credentialSecret,
          },
        ],
      });
    });
  });

  test.describe('the backup', () => {
    test('exports the saved settings without keys by default', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
        credentials: [THESUBTITLEDB_KEY],
      });
      await openSignedIn(page, userConfig, MANAGE_TAB);
      await expect(getKeysSwitch(page)).not.toBeChecked();

      const {fileName, backup} = await exportBackup(page);

      expect(fileName).toMatch(BACKUP_FILE_NAME_PATTERN);
      expect(backup).toEqual({
        format: USER_CONFIG_BACKUP_FORMAT,
        formatVersion: userConfigBackupMigration.latestVersion,
        addonManifestVersion: ADDON_MANIFEST_VERSION,
        exportedAt: expect.any(String),
        userConfig: {
          languageCodes: STORED_LANGUAGE_CODES,
          subtitleLanguageLimit: SUBTITLE_LANGUAGE_LIMIT_DEFAULT,
          subtitleSourceSwitchStates: expect.any(Object),
          listImprovementSwitchStates: expect.any(Object),
          subtitleNotePlacements: {
            'hearing-impaired': 'last',
            forced: 'last',
            'machine-translated': 'last',
          },
          shouldKeepAssStyling: false,
          isSubtitleSyncEnabled: IS_SUBTITLE_SYNC_ENABLED_DEFAULT,
          subtitleSyncLanguageLimit: SUBTITLE_SYNC_LANGUAGE_LIMIT_DEFAULT,
          subtitleSyncHelperLanguage: SUBTITLE_SYNC_HELPER_LANGUAGE_DEFAULT,
        },
      });
      await expectToasts(page, ['Settings exported.']);
    });

    test('exports the keys once the switch is on', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
        credentials: [THESUBTITLEDB_KEY],
      });
      await openSignedIn(page, userConfig, MANAGE_TAB);
      await getKeysSwitch(page).click();

      const {backup} = await exportBackup(page);

      expect(backup.userConfig.credentials).toEqual([THESUBTITLEDB_KEY]);
    });

    test('notes that the file holds only saved settings', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      await openSignedIn(page, userConfig, {tab: 'subtitles'});
      await addLanguage(page, ENGLISH);
      await openSection(page, 'Manage');

      await expect(
        getMain(page).getByText(
          'The file holds your saved settings. Save first to include your changes.',
        ),
      ).toBeVisible();
      const {backup} = await exportBackup(page);
      expect(backup.userConfig.languageCodes).toEqual(STORED_LANGUAGE_CODES);
    });

    test('loads an imported file into the form and saves it', async ({
      page,
      request,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      await openSignedIn(page, userConfig, MANAGE_TAB);

      await importBackup(
        page,
        toBackup({
          languageCodes: [SubtitleLanguage.ENG, SubtitleLanguage.TUR],
          subtitleLanguageLimit: 5,
        }),
      );

      await expect(getToasts(page)).toHaveText([IMPORTED_TOAST_PATTERN]);
      await expect(getUnsavedNotice(page)).toBeVisible();
      await saveAndSettle(page, userConfig);
      expect(await readSavedUserConfig(request, userConfig)).toMatchObject({
        languageCodes: [SubtitleLanguage.ENG, SubtitleLanguage.TUR],
        subtitleLanguageLimit: 5,
      });
    });

    test('keeps a stored key that comes back in its own export', async ({
      page,
      request,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
        credentials: [THESUBTITLEDB_KEY],
      });
      const {credentials: storedCredentials} = await readSavedUserConfig(
        request,
        userConfig,
      );
      await openSignedIn(page, userConfig, MANAGE_TAB);
      await getKeysSwitch(page).click();
      const {backup} = await exportBackup(page);

      await importBackup(page, {
        ...backup,
        userConfig: {...backup.userConfig, subtitleLanguageLimit: 5},
      });
      const patch = await saveAndSettle(page, userConfig);

      expect(patch.postDataJSON().credentials).toMatchObject([
        {credentialId: storedCredentials[0].credentialId},
      ]);
      const {credentials: savedCredentials} = await readSavedUserConfig(
        request,
        userConfig,
      );
      expect(savedCredentials).toMatchObject([
        {
          credentialId: storedCredentials[0].credentialId,
          credentialStatus: storedCredentials[0].credentialStatus,
        },
      ]);
    });

    test('leaves the stored keys alone when the file holds none', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
        credentials: [THESUBTITLEDB_KEY],
      });
      await openSignedIn(page, userConfig, MANAGE_TAB);

      await importBackup(page, toBackup({subtitleLanguageLimit: 5}));
      const patch = await saveAndSettle(page, userConfig);

      expect(patch.postDataJSON().credentials).toMatchObject([
        {credentialSecret: THESUBTITLEDB_KEY.credentialSecret},
      ]);
    });

    test('refuses a file that is not a backup and keeps the form', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      await openSignedIn(page, userConfig, MANAGE_TAB);

      await importBackup(page, {format: 'aiostreams-config'});

      await expectToasts(page, [
        'The file could not be imported. This is not an AIOSubtitles configuration file.',
      ]);
      await expect(getUnsavedNotice(page)).toHaveCount(0);
    });

    test('refuses a file from a newer format', async ({page, userConfigs}) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      await openSignedIn(page, userConfig, MANAGE_TAB);

      await importBackup(page, {
        ...toBackup(),
        formatVersion: userConfigBackupMigration.latestVersion + 1,
        addonManifestVersion: '9.4.0',
      });

      await expectToasts(page, [
        `The file could not be imported. This file comes from AIOSubtitles 9.4.0, newer than this server’s ${ADDON_MANIFEST_VERSION}. Update the server first.`,
      ]);
    });

    test('asks before an import replaces unsaved changes', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      await openSignedIn(page, userConfig, {tab: 'subtitles'});
      await addLanguage(page, ENGLISH);
      await openSection(page, 'Manage');

      await importBackup(page, toBackup({subtitleLanguageLimit: 5}));
      const alert = page.getByRole('alertdialog');
      await expect(alert.getByText('You have unsaved changes.')).toBeVisible();
      await alert.getByRole('button', {name: 'Cancel', exact: true}).click();

      await expect(getToasts(page)).toHaveCount(0);
      await openSection(page, 'Subtitles');
      await expect(getLanguage(page, ENGLISH)).toBeVisible();
    });

    test('replaces unsaved changes once the user confirms', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      await openSignedIn(page, userConfig, {tab: 'subtitles'});
      await addLanguage(page, ENGLISH);
      await openSection(page, 'Manage');

      await importBackup(page, toBackup());
      const alert = page.getByRole('alertdialog');
      await alert.getByRole('button', {name: 'Import', exact: true}).click();

      await expect(getToasts(page)).toHaveText([IMPORTED_TOAST_PATTERN]);
      await openSection(page, 'Subtitles');
      await expect(getLanguage(page, ENGLISH)).toHaveCount(0);
    });

    test('names what this server does not offer', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      await openSignedIn(page, userConfig, MANAGE_TAB);

      await importBackup(
        page,
        toBackup({subtitleSourceSwitchStates: {'new-site': true}}),
      );

      await expect(getToasts(page)).toHaveText([
        'Left out what this server does not offer: new-site.',
        IMPORTED_TOAST_PATTERN,
      ]);
    });

    test('says an unknown sync helper language fell back to English', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      await openSignedIn(page, userConfig, MANAGE_TAB);

      await importBackup(page, toBackup({subtitleSyncHelperLanguage: 'xyz'}));

      await expect(getToasts(page)).toHaveText([
        'This server does not offer the sync helper language “xyz”, so it fell back to English.',
        IMPORTED_TOAST_PATTERN,
      ]);
    });

    test('names an unknown language apart from the sync helper language falling back', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      await openSignedIn(page, userConfig, MANAGE_TAB);

      await importBackup(
        page,
        toBackup({
          languageCodes: [...STORED_LANGUAGE_CODES, 'xyz'],
          subtitleSyncHelperLanguage: 'xyz',
        }),
      );

      await expect(getToasts(page)).toHaveText([
        'Left out what this server does not offer: the language “xyz”. This server does not offer the sync helper language “xyz”, so it fell back to English.',
        IMPORTED_TOAST_PATTERN,
      ]);
    });

    test('replaces a stored key with a different key from the file', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
        credentials: [THESUBTITLEDB_KEY],
      });
      const otherKey = {
        ...THESUBTITLEDB_KEY,
        credentialSecret: {apiKey: `${THESUBTITLEDB_VALID_API_KEY}-other`},
      };
      await openSignedIn(page, userConfig, MANAGE_TAB);

      await importBackup(page, toBackup({credentials: [otherKey]}));
      const patch = await saveAndSettle(page, userConfig);

      const [credential, ...otherCredentials] =
        patch.postDataJSON().credentials;
      expect(credential).not.toHaveProperty('credentialId');
      expect(credential).toMatchObject({
        credentialSecret: otherKey.credentialSecret,
      });
      expect(otherCredentials).toEqual([]);
    });

    test('keeps the keys of a source this server hides', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
        credentials: [THESUBTITLEDB_KEY],
      });
      await page.route(getApiUrl('/api/subtitle-sources'), async route => {
        const response = await route.fetch();
        const envelope = await response.json();
        await route.fulfill({
          response,
          json: {
            ...envelope,
            data: envelope.data.filter(
              ({subtitleSource}) =>
                subtitleSource !== SubtitleSource.THESUBTITLEDB,
            ),
          },
        });
      });
      await openSignedIn(page, userConfig, MANAGE_TAB);

      await importBackup(page, toBackup({credentials: []}));
      const patch = await saveAndSettle(page, userConfig);

      expect(patch.postDataJSON().credentials).toMatchObject([
        {
          subtitleSource: SubtitleSource.THESUBTITLEDB,
          credentialSecret: THESUBTITLEDB_KEY.credentialSecret,
        },
      ]);
    });
  });

  test.describe('the password change', () => {
    test('keeps the page signed in on a fresh token and lets the new password sign in', async ({
      page,
      browser,
      baseURL,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      const {userConfigId} = userConfig;
      await openSignedIn(page, userConfig, MANAGE_TAB);
      await fillChangePassword(page, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      });

      await getChangePasswordButton(page).click();

      await acknowledgePasswordChange(page);
      userConfigs.setPassword({userConfigId, password: NEW_PASSWORD});
      await expect
        .poll(() => readSessionToken(page, userConfigId))
        .not.toBe(userConfig.sessionToken);
      expect(await readSessionToken(page, userConfigId)).toEqual(
        expect.any(String),
      );
      await openSection(page, 'Subtitles');
      await addLanguage(page, ENGLISH);
      await saveAndSettle(page, userConfig);
      await expect(getPasswordDialog(page)).toHaveCount(0);
      await page.reload();
      await expect(getLanguage(page, ENGLISH)).toBeVisible();
      await expect(getPasswordField(page)).toHaveCount(0);

      const otherContext = await browser.newContext({baseURL});
      const otherPage = await otherContext.newPage();
      await openConfigure(otherPage, {userConfigId, ...MANAGE_TAB});
      await submitPassword(otherPage, NEW_PASSWORD);
      await expect(getChangePasswordButton(otherPage)).toBeVisible();
      await otherContext.close();
    });

    test('shows the new addon URL once the password changes', async ({
      page,
      request,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      const {userConfigId} = userConfig;
      const oldManifestUrl = await readManifestUrl(request, userConfig);
      await openSignedIn(page, userConfig, MANAGE_TAB);
      await fillChangePassword(page, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      });

      await getChangePasswordButton(page).click();

      await acknowledgePasswordChange(page);
      userConfigs.setPassword({userConfigId, password: NEW_PASSWORD});
      const newManifestUrl = await readManifestUrl(request, {
        userConfigId,
        sessionToken: await readSessionToken(page, userConfigId),
      });
      expect(newManifestUrl).not.toBe(oldManifestUrl);
      await openSection(page, 'Install');
      await expect(getManifestUrlField(page)).toHaveValue(newManifestUrl);
      await expect(getPasswordDialog(page)).toHaveCount(0);
    });

    test('sends a second browser holding the old token back to the password prompt', async ({
      page,
      browser,
      baseURL,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      const {userConfigId} = userConfig;
      await openSignedIn(page, userConfig, MANAGE_TAB);
      await fillChangePassword(page, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      });
      await getChangePasswordButton(page).click();
      await acknowledgePasswordChange(page);
      userConfigs.setPassword({userConfigId, password: NEW_PASSWORD});

      const otherContext = await browser.newContext({baseURL});
      const otherPage = await otherContext.newPage();
      await openSignedIn(otherPage, userConfig, MANAGE_TAB);

      await expect(getPasswordField(otherPage)).toBeVisible();
      await expect(getMain(otherPage).getByText(SESSION_REFUSAL)).toBeVisible();
      expect(await readSessionToken(otherPage, userConfigId)).toBeNull();
      await otherContext.close();
    });

    test.describe('with a wrong current password', () => {
      test.use({
        allowedConsoleError: getFailedRequestPattern({
          [USER_CONFIG_PASSWORD_PATH]: [StatusCodes.UNAUTHORIZED],
        }),
      });

      test('shows the refusal and keeps the session and the old password', async ({
        page,
        request,
        userConfigs,
      }) => {
        const userConfig = await userConfigs.create({
          password: PASSWORD,
          languageCodes: STORED_LANGUAGE_CODES,
        });
        const {userConfigId} = userConfig;
        await openSignedIn(page, userConfig, MANAGE_TAB);
        await fillChangePassword(page, {
          currentPassword: 'not the password',
          newPassword: NEW_PASSWORD,
        });

        await getChangePasswordButton(page).click();

        await expect(getVisibleText(page, LOGIN_REFUSAL)).toBeVisible();
        expect(await readSessionToken(page, userConfigId)).toBe(
          userConfig.sessionToken,
        );
        await expect(getPasswordDialog(page)).toHaveCount(0);
        await expect(getChangePasswordButton(page)).toBeVisible();
        await callApi(
          request,
          'POST',
          `${getUserConfigPath(userConfigId)}/sessions`,
          {data: {password: PASSWORD}},
        );
      });
    });

    test.describe('after the password prompt was dismissed', () => {
      test.use({
        allowedConsoleError: getFailedRequestPattern({
          [USER_CONFIG_PASSWORD_PATH]: [StatusCodes.UNAUTHORIZED],
        }),
      });

      test('asks for the password again instead of doing nothing', async ({
        page,
        userConfigs,
      }) => {
        const userConfig = await userConfigs.create({
          password: PASSWORD,
          languageCodes: STORED_LANGUAGE_CODES,
        });
        await openSignedIn(page, userConfig, MANAGE_TAB);
        await expect(getChangePasswordButton(page)).toBeVisible();
        await userConfigs.changePassword({
          ...userConfig,
          newPassword: NEW_PASSWORD,
        });
        await fillChangePassword(page, {
          currentPassword: NEW_PASSWORD,
          newPassword: THIRD_PASSWORD,
        });
        await getChangePasswordButton(page).click();
        await dismissPasswordPrompt(page);

        await getChangePasswordButton(page).click();

        await expect(getPasswordDialog(page)).toBeVisible();
      });
    });

    test('a repeat that does not match sends nothing', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      await openSignedIn(page, userConfig, MANAGE_TAB);
      const changes = recordRequests(
        page,
        request =>
          request.method() === 'PUT' &&
          request.url() ===
            getApiUrl(`${getUserConfigPath(userConfig.userConfigId)}/password`),
      );
      await fillChangePassword(page, {
        currentPassword: PASSWORD,
        newPassword: NEW_PASSWORD,
      });
      await getMain(page)
        .getByLabel('Repeat new password', {exact: true})
        .fill(`${NEW_PASSWORD}!`);

      await getChangePasswordButton(page).click();

      await expect(
        getMain(page).getByText('Passwords do not match'),
      ).toBeVisible();
      expect(changes).toHaveLength(0);
    });
  });

  test.describe('the deletion', () => {
    test('notes in the delete card that stored subtitles keep working', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });

      await openSignedIn(page, userConfig, MANAGE_TAB);

      await expect(getMain(page).getByText(DELETE_NOTE)).toBeVisible();
    });

    test.describe('with a wrong password', () => {
      test.use({
        allowedConsoleError: getFailedRequestPattern({
          [USER_CONFIG_PATH]: [StatusCodes.UNAUTHORIZED],
        }),
      });

      test('a wrong password shows the refusal and leaves the configuration and the session intact', async ({
        page,
        request,
        userConfigs,
      }) => {
        const userConfig = await userConfigs.create({
          password: PASSWORD,
          languageCodes: STORED_LANGUAGE_CODES,
        });
        const {userConfigId} = userConfig;
        await openSignedIn(page, userConfig, MANAGE_TAB);
        await openDeleteDialog(page);
        await expect(
          getDeleteDialog(page).getByText(DELETE_NOTE),
        ).toBeVisible();

        await confirmDelete(page, 'not the password');

        await expect(getVisibleText(page, LOGIN_REFUSAL)).toBeVisible();
        expect(await readSessionToken(page, userConfigId)).toBe(
          userConfig.sessionToken,
        );
        await expect(getPasswordDialog(page)).toHaveCount(0);
        await expectSearchParams(page).toMatchObject({userConfigId});
        await callApi(request, 'GET', getUserConfigPath(userConfigId), {
          sessionToken: userConfig.sessionToken,
        });
      });
    });

    test.describe('with the right password', () => {
      test.use({
        allowedConsoleError: getFailedRequestPattern({
          [USER_CONFIG_SESSIONS_PATH]: [StatusCodes.UNAUTHORIZED],
        }),
      });

      test('the right password deletes it, clears the session and returns to the entry flow', async ({
        page,
        userConfigs,
      }) => {
        const userConfig = await userConfigs.create({
          password: PASSWORD,
          languageCodes: STORED_LANGUAGE_CODES,
        });
        const {userConfigId} = userConfig;
        await openSignedIn(page, userConfig, MANAGE_TAB);
        await openDeleteDialog(page);

        await confirmDelete(page, PASSWORD);

        await expect(getVisibleText(page, DELETED_TEXT)).toBeVisible();
        userConfigs.forget(userConfigId);
        await expectEntryFlow(page, userConfigId);
        await getOpenConfigurationLink(page).click();
        await getConfigurationIdField(page).fill(userConfigId);
        await submitPassword(page, PASSWORD);
        await expect(getMain(page).getByText(LOGIN_REFUSAL)).toBeVisible();
      });
    });

    test.describe('after the password prompt was dismissed', () => {
      test.use({
        allowedConsoleError: getFailedRequestPattern({
          [USER_CONFIG_PATH]: [StatusCodes.UNAUTHORIZED],
        }),
      });

      test('asks for the password again instead of doing nothing', async ({
        page,
        userConfigs,
      }) => {
        const userConfig = await userConfigs.create({
          password: PASSWORD,
          languageCodes: STORED_LANGUAGE_CODES,
        });
        await openSignedIn(page, userConfig, MANAGE_TAB);
        await expect(getChangePasswordButton(page)).toBeVisible();
        await userConfigs.changePassword({
          ...userConfig,
          newPassword: NEW_PASSWORD,
        });
        await openDeleteDialog(page);
        await confirmDelete(page, NEW_PASSWORD);
        await dismissPasswordPrompt(page);

        await openDeleteDialog(page);
        await confirmDelete(page, NEW_PASSWORD);

        await expect(getPasswordDialog(page)).toBeVisible();
        await expect(getDeleteDialog(page)).toHaveCount(0);
      });
    });

    test('a configuration already gone still ends in the entry flow', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
      });
      const {userConfigId} = userConfig;
      await openSignedIn(page, userConfig, MANAGE_TAB);
      await openDeleteDialog(page);
      await userConfigs.remove(userConfigId);

      await confirmDelete(page, PASSWORD);

      await expect(getVisibleText(page, DELETED_TEXT)).toBeVisible();
      await expectEntryFlow(page, userConfigId);
    });
  });
});
