import {SubtitleLanguage} from '@repo/shared/constants/subtitle-language.js';
import {SUBTITLE_SYNC_LANGUAGE_LIMIT_DEFAULT} from '@repo/shared/constants/user-config.js';
import {getField, getMain} from '../lib/locators.js';
import {
  callApi,
  expect,
  expectSectionOrder,
  getUnsavedNotice,
  getUserConfigPath,
  openConfigure,
  openSection,
  openSignedIn,
  readSessionToken,
  saveAndSettle,
  test,
} from '../lib/user-configs.js';

const PASSWORD = 'correct horse';
const SYNC_SWITCH_LABEL = 'Sync subtitles to the video';
const SYNC_LIMIT_LABEL = 'Synced subtitles per language';
const LANGUAGE_LIMIT_LABEL = 'Subtitles per language';
const SYNC_HELP =
  'Synced subtitles count toward the subtitles per language. Background downloads for sync spend a source’s quota only while its Improve the list switch is on.';

function getSyncSwitch(page) {
  return getMain(page).getByRole('switch', {
    name: SYNC_SWITCH_LABEL,
    exact: true,
  });
}

function getSyncLimit(page) {
  return getField(getMain(page), SYNC_LIMIT_LABEL);
}

test.describe('sync', () => {
  test('a new configuration turns sync on with three synced subtitles', async ({
    page,
  }) => {
    await openConfigure(page, {tab: 'sync'});

    await expect(
      getMain(page).getByText('Automatic sync', {exact: true}),
    ).toBeVisible();
    await expect(getSyncSwitch(page)).toBeChecked();
    await expect(getSyncLimit(page)).toHaveValue(
      String(SUBTITLE_SYNC_LANGUAGE_LIMIT_DEFAULT),
    );
    await expect(getSyncLimit(page)).toBeEnabled();
  });

  test('the Sync section sits between Languages and Options and explains what sync spends', async ({
    page,
  }) => {
    await openConfigure(page, {tab: 'sync'});

    await expectSectionOrder(page, [
      'Sources',
      'Languages',
      'Sync',
      'Options',
      'Install',
      'Manage',
    ]);
    await expect(
      getMain(page).getByText(SYNC_HELP, {exact: true}),
    ).toBeVisible();
  });

  test('lowering the subtitles per language below the synced limit takes the synced limit down with it', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: [SubtitleLanguage.TUR],
    });
    await openSignedIn(page, userConfig, {tab: 'languages'});

    const languageLimit = getField(getMain(page), LANGUAGE_LIMIT_LABEL);
    await languageLimit.fill('2');
    await languageLimit.press('Tab');
    await openSection(page, 'Sync');

    await expect(getSyncLimit(page)).toHaveValue('2');
    const patch = await saveAndSettle(page, userConfig);
    expect(patch.postDataJSON()).toMatchObject({
      subtitleLanguageLimit: 2,
      isSubtitleSyncEnabled: true,
      subtitleSyncLanguageLimit: 2,
    });
  });

  test('lowering the subtitles per language and clicking straight to Sync takes the synced limit down', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: [SubtitleLanguage.TUR],
    });
    await openSignedIn(page, userConfig, {tab: 'languages'});

    await getField(getMain(page), LANGUAGE_LIMIT_LABEL).fill('2');
    await openSection(page, 'Sync');

    await expect(getSyncLimit(page)).toHaveValue('2');
    const patch = await saveAndSettle(page, userConfig);
    expect(patch.postDataJSON()).toMatchObject({
      subtitleLanguageLimit: 2,
      subtitleSyncLanguageLimit: 2,
    });
  });

  test('typing a higher subtitles per language key by key leaves the synced limit alone', async ({
    page,
  }) => {
    await openConfigure(page, {tab: 'languages'});

    const languageLimit = getField(getMain(page), LANGUAGE_LIMIT_LABEL);
    await languageLimit.clear();
    await languageLimit.pressSequentially('12');
    await languageLimit.press('Tab');
    await openSection(page, 'Sync');

    await expect(getSyncLimit(page)).toHaveValue(
      String(SUBTITLE_SYNC_LANGUAGE_LIMIT_DEFAULT),
    );
  });

  test('turning sync off keeps the number but disables it', async ({page}) => {
    await openConfigure(page, {tab: 'sync'});

    await getSyncSwitch(page).click();

    await expect(getSyncSwitch(page)).not.toBeChecked();
    await expect(getSyncLimit(page)).toBeDisabled();
  });

  test('saved sync settings stay after a reload', async ({
    page,
    request,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: [SubtitleLanguage.TUR],
    });
    await openSignedIn(page, userConfig, {tab: 'sync'});

    await getSyncLimit(page).fill('2');

    await expect(getUnsavedNotice(page)).toBeVisible();
    const limitPatch = await saveAndSettle(page, userConfig);
    expect(limitPatch.postDataJSON()).toMatchObject({
      isSubtitleSyncEnabled: true,
      subtitleSyncLanguageLimit: 2,
    });

    await page.reload();
    await openSection(page, 'Sync');
    await expect(getSyncLimit(page)).toHaveValue('2');

    await getSyncSwitch(page).click();
    const switchPatch = await saveAndSettle(page, userConfig);
    expect(switchPatch.postDataJSON()).toMatchObject({
      isSubtitleSyncEnabled: false,
    });
    expect(switchPatch.postDataJSON()).not.toHaveProperty(
      'subtitleSyncLanguageLimit',
    );

    await page.reload();
    await openSection(page, 'Sync');

    await expect(getSyncSwitch(page)).not.toBeChecked();
    await expect(getSyncLimit(page)).toHaveValue('2');
    await expect(getSyncLimit(page)).toBeDisabled();
    const sessionToken = await readSessionToken(page, userConfig.userConfigId);
    const {isSubtitleSyncEnabled, subtitleSyncLanguageLimit} = await callApi(
      request,
      'GET',
      getUserConfigPath(userConfig.userConfigId),
      {sessionToken},
    );
    expect({isSubtitleSyncEnabled, subtitleSyncLanguageLimit}).toEqual({
      isSubtitleSyncEnabled: false,
      subtitleSyncLanguageLimit: 2,
    });
  });
});
