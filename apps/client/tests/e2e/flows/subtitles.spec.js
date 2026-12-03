import {
  ADDON_FEEDBACK_URL,
  ADDON_MANIFEST_VERSION,
  ADDON_REPOSITORY_URL,
} from '@repo/shared/constants/app.js';
import {
  SubtitleNote,
  SubtitleNotePlacement,
} from '@repo/shared/constants/subtitle-note.js';
import {SubtitleLanguage} from '@repo/shared/constants/subtitle-language.js';
import {getMain} from '../lib/locators.js';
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
const ASS_STYLING_LABEL = 'Keep ASS/SSA styling';
const SHOW_LAST = SubtitleNotePlacement.label(SubtitleNotePlacement.LAST);
const HIDE = SubtitleNotePlacement.label(SubtitleNotePlacement.HIDE);
const SHOW_FIRST = SubtitleNotePlacement.label(SubtitleNotePlacement.FIRST);
const FORCED = SubtitleNote.label(SubtitleNote.FORCED);
const HEARING_IMPAIRED = SubtitleNote.label(SubtitleNote.HEARING_IMPAIRED);

function getPlacementSelect(page, noteLabel) {
  return getMain(page).getByRole('combobox', {name: noteLabel, exact: true});
}

function getAssStylingSwitch(page) {
  return getMain(page).getByRole('switch', {
    name: ASS_STYLING_LABEL,
    exact: true,
  });
}

async function choosePlacement(page, noteLabel, placementLabel) {
  await getPlacementSelect(page, noteLabel).click();
  await page.getByRole('option', {name: placementLabel, exact: true}).click();
  await expect(getPlacementSelect(page, noteLabel)).toHaveText(placementLabel);
}

test.describe('subtitles', () => {
  test('the Subtitles section sits between Sources and Install and holds its cards in order', async ({
    page,
  }) => {
    await openConfigure(page, {tab: 'subtitles'});

    await expectSectionOrder(page, [
      'Sources',
      'Subtitles',
      'Install',
      'Manage',
    ]);
    await expect(
      getMain(page).getByText(
        /^(Languages|Automatic sync|Subtitle types|File format)$/,
      ),
    ).toHaveText([
      'Languages',
      'Automatic sync',
      'Subtitle types',
      'File format',
    ]);
  });

  test('a new configuration shows every note last and converts ASS', async ({
    page,
  }) => {
    await openConfigure(page, {tab: 'subtitles'});

    for (const noteLabel of SubtitleNote.labels) {
      await expect(getPlacementSelect(page, noteLabel)).toHaveText(SHOW_LAST);
    }
    await expect(getAssStylingSwitch(page)).not.toBeChecked();
  });

  test('a placement select offers no clear', async ({page}) => {
    await openConfigure(page, {tab: 'subtitles'});

    await getPlacementSelect(page, FORCED).click();

    await expect(page.getByRole('option')).toHaveText(
      SubtitleNotePlacement.labels,
    );
  });

  test('saved subtitle types and file format stay after a reload', async ({
    page,
    request,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: [SubtitleLanguage.TUR],
    });
    await openSignedIn(page, userConfig, {tab: 'subtitles'});

    await choosePlacement(page, FORCED, HIDE);
    await choosePlacement(page, HEARING_IMPAIRED, SHOW_FIRST);
    await getAssStylingSwitch(page).click();

    await expect(getUnsavedNotice(page)).toBeVisible();
    const patch = await saveAndSettle(page, userConfig);
    expect(patch.postDataJSON()).toMatchObject({
      subtitleNotePlacements: {
        [SubtitleNote.HEARING_IMPAIRED]: SubtitleNotePlacement.FIRST,
        [SubtitleNote.FORCED]: SubtitleNotePlacement.HIDE,
        [SubtitleNote.MACHINE_TRANSLATED]: SubtitleNotePlacement.LAST,
      },
      shouldKeepAssStyling: true,
    });

    await page.reload();
    await openSection(page, 'Subtitles');

    await expect(getPlacementSelect(page, FORCED)).toHaveText(HIDE);
    await expect(getPlacementSelect(page, HEARING_IMPAIRED)).toHaveText(
      SHOW_FIRST,
    );
    await expect(getAssStylingSwitch(page)).toBeChecked();
    const sessionToken = await readSessionToken(page, userConfig.userConfigId);
    const {subtitleNotePlacements, shouldKeepAssStyling} = await callApi(
      request,
      'GET',
      getUserConfigPath(userConfig.userConfigId),
      {sessionToken},
    );
    expect({subtitleNotePlacements, shouldKeepAssStyling}).toEqual({
      subtitleNotePlacements: {
        [SubtitleNote.HEARING_IMPAIRED]: SubtitleNotePlacement.FIRST,
        [SubtitleNote.FORCED]: SubtitleNotePlacement.HIDE,
        [SubtitleNote.MACHINE_TRANSLATED]: SubtitleNotePlacement.LAST,
      },
      shouldKeepAssStyling: true,
    });
  });
});

test.describe('page footer', () => {
  test('links the source code and the feedback forms and names the version', async ({
    page,
  }) => {
    await openConfigure(page);
    const footer = page.getByRole('contentinfo');

    await expect(
      footer.getByRole('link', {name: 'Source code', exact: true}),
    ).toHaveAttribute('href', ADDON_REPOSITORY_URL);
    await expect(
      footer.getByRole('link', {name: 'Feedback', exact: true}),
    ).toHaveAttribute('href', ADDON_FEEDBACK_URL);
    await expect(footer).toContainText(`v${ADDON_MANIFEST_VERSION}`);
  });
});
