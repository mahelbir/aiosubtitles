import {SubtitleLanguage} from '@repo/shared/constants/subtitle-language.js';
import {SUBTITLE_SYNC_LANGUAGE_LIMIT_DEFAULT} from '@repo/shared/constants/user-config.js';
import {getField, getMain} from '../lib/locators.js';
import {
  callApi,
  expect,
  expectSectionOrder,
  getLabelPattern,
  getLanguageOption,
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
  'Synced subtitles count toward the subtitles per language. Background downloads for sync spend a source’s quota only while its “Improve the list” switch is on.';
const HELPER_LANGUAGE_LABEL = 'Sync helper language';
const HELPER_LANGUAGE_HELP =
  'Searched only to find a sync reference, never listed. Its searches and downloads spend a source’s quota only while its “Improve the list” switch is on.';
const HELPER_LANGUAGE_OFF_TEXT = 'Off';
const ENGLISH = SubtitleLanguage.label(SubtitleLanguage.ENG);
const TURKISH = SubtitleLanguage.label(SubtitleLanguage.TUR);

function getSyncSwitch(page) {
  return getMain(page).getByRole('switch', {
    name: SYNC_SWITCH_LABEL,
    exact: true,
  });
}

function getSyncLimit(page) {
  return getField(getMain(page), SYNC_LIMIT_LABEL);
}

function getHelperLanguagePicker(page) {
  return getField(getMain(page), HELPER_LANGUAGE_LABEL);
}

async function chooseHelperLanguage(page, label) {
  await getHelperLanguagePicker(page).click();
  await page.keyboard.type(label);
  await getLanguageOption(page, label).click();
  await expect(getHelperLanguagePicker(page)).toHaveText(
    getLabelPattern(label),
  );
}

async function clearHelperLanguage(page) {
  await getHelperLanguagePicker(page).click();
  await page
    .getByRole('option', {name: 'Clear selection', exact: true})
    .click();
  await expect(getHelperLanguagePicker(page)).toHaveText(
    HELPER_LANGUAGE_OFF_TEXT,
  );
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

  test('the sync helper language starts on English and explains what it spends', async ({
    page,
  }) => {
    await openConfigure(page, {tab: 'sync'});

    await expect(getHelperLanguagePicker(page)).toHaveText(ENGLISH);
    await expect(getHelperLanguagePicker(page)).toBeEnabled();
    await expect(
      getMain(page).getByText(HELPER_LANGUAGE_HELP, {exact: true}),
    ).toBeVisible();
  });

  test('clearing the sync helper language turns it off', async ({page}) => {
    await openConfigure(page, {tab: 'sync'});

    await clearHelperLanguage(page);

    await expect(getHelperLanguagePicker(page)).not.toContainText(ENGLISH);
  });

  test('turning sync off keeps the sync helper language but disables it', async ({
    page,
  }) => {
    await openConfigure(page, {tab: 'sync'});

    await getSyncSwitch(page).click();

    await expect(getHelperLanguagePicker(page)).toHaveText(ENGLISH);
    await expect(getHelperLanguagePicker(page)).toBeDisabled();
  });

  test('a saved sync helper language stays after a reload', async ({
    page,
    request,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: [SubtitleLanguage.TUR],
    });
    await openSignedIn(page, userConfig, {tab: 'sync'});

    await chooseHelperLanguage(page, TURKISH);
    const languagePatch = await saveAndSettle(page, userConfig);
    expect(languagePatch.postDataJSON()).toMatchObject({
      subtitleSyncHelperLanguage: SubtitleLanguage.TUR,
    });

    await page.reload();
    await openSection(page, 'Sync');
    await expect(getHelperLanguagePicker(page)).toHaveText(
      getLabelPattern(TURKISH),
    );

    await clearHelperLanguage(page);
    const offPatch = await saveAndSettle(page, userConfig);
    expect(offPatch.postDataJSON()).toMatchObject({
      subtitleSyncHelperLanguage: null,
    });

    await page.reload();
    await openSection(page, 'Sync');

    await expect(getHelperLanguagePicker(page)).toHaveText(
      HELPER_LANGUAGE_OFF_TEXT,
    );
    const sessionToken = await readSessionToken(page, userConfig.userConfigId);
    const {subtitleSyncHelperLanguage} = await callApi(
      request,
      'GET',
      getUserConfigPath(userConfig.userConfigId),
      {sessionToken},
    );
    expect(subtitleSyncHelperLanguage).toBeNull();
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
