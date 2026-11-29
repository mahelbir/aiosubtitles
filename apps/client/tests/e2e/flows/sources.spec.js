import {escapeRegExp} from 'es-toolkit';
import {StatusCodes} from 'http-status-codes';
import {
  CredentialKind,
  CredentialStatus,
} from '@repo/shared/constants/credential.js';
import {SubtitleLanguage} from '@repo/shared/constants/subtitle-language.js';
import {
  CredentialRequirement,
  SubtitleSource,
} from '@repo/shared/constants/subtitle-source.js';
import {
  OPENSUBTITLES_STALE_QUOTA_ACCOUNT,
  OPENSUBTITLES_VALID_ACCOUNT,
  THESUBTITLEDB_LATE_API_KEY_PREFIX,
  THESUBTITLEDB_VALID_API_KEY,
} from '../../../../api/tests/e2e/fixture-credentials.js';
import {
  getApiUrl,
  getFailedRequestPattern,
  getValidationEnvelope,
} from '../lib/api.js';
import {getMain, getTabPanel} from '../lib/locators.js';
import {holdRequest} from '../lib/requests.js';
import {
  closeTabMenuItems,
  openTabMenuItem,
  openTabMenuItems,
  readTokenColor,
} from '../lib/page.js';
import {
  USER_CONFIG_PATH,
  callApi,
  expect,
  getAllSourcesCheckbox,
  getUnsavedNotice,
  getUserConfigPath,
  getVisibleSaveButton,
  openConfigure,
  openSignedIn,
  saveAndSettle,
  test,
} from '../lib/user-configs.js';

const PASSWORD = 'correct horse';
const STORED_LANGUAGE_CODES = [SubtitleLanguage.TUR];
const SUBTITLE_SOURCES_PATH = '/api/subtitle-sources';
const GET_A_KEY = 'Get a key';
const ADD_API_KEY = 'Add API key';
const API_KEY = CredentialKind.label(CredentialKind.API_KEY);
const REJECTED_API_KEY = 'sdb_rejected_fixture';
const REJECTED_ACCOUNT = {username: 'rejected-user', password: 'rejected-pass'};
const CHECK_AGAIN = 'Check again';
const STORED_SECRET_MESSAGE = 'Enter both the username and the password.';
const QUOTA_TOTAL_PATTERN = /downloads? left today in total$/;
const OPENSUBTITLES = SubtitleSource.label(SubtitleSource.OPENSUBTITLES);
const OPENSUBTITLES_CREDENTIAL_LIST_HEADINGS = [
  'Accounts',
  'Use your own API key (optional)',
];
const OPENSUBTITLES_V3 = SubtitleSource.label(SubtitleSource.OPENSUBTITLES_V3);
const THESUBTITLEDB = SubtitleSource.label(SubtitleSource.THESUBTITLEDB);
const SUBSOURCE = SubtitleSource.label(SubtitleSource.SUBSOURCE);
const SHARED_CREDENTIAL_SOURCES = [
  SubtitleSource.ANISUB,
  SubtitleSource.JIMAKU,
  SubtitleSource.BETASERIES,
];

const SEE_LIMITS = 'See limits';
const CREDENTIAL_REQUIREMENT_MARKERS = {
  [CredentialRequirement.REQUIRED]: '*',
  [CredentialRequirement.OPTIONAL]: '**',
};
const SOURCE_MARKER_LEGEND =
  '* needs your own key, ** can use yours for more quota.';
const SUBTITLE_SOURCE_TAB_ORDER = [
  SubtitleSource.SUBDL,
  SubtitleSource.SUBSOURCE,
  SubtitleSource.WYZIE,
  SubtitleSource.STREMIO_COMMUNITY_SUBTITLES,
  SubtitleSource.ALTYAZIDB,
  SubtitleSource.OPENSUBTITLES,
  SubtitleSource.THESUBTITLEDB,
  SubtitleSource.BETASERIES,
  SubtitleSource.JIMAKU,
  SubtitleSource.ANISUB,
  SubtitleSource.OPENSUBTITLES_V3,
  SubtitleSource.YIFY,
  SubtitleSource.GESTDOWN,
  SubtitleSource.TVSUBTITLES,
  SubtitleSource.ANIMETOSHO,
];
const CREDENTIAL_LIST_NAMES = {
  [CredentialKind.ACCOUNT]: 'Accounts',
  [CredentialKind.API_KEY]: 'API keys',
};
const LIMIT_CHECKED_PATTERN = /^Limits checked .+ \d{4}\.$/;
const LIMIT_PAGE_URLS = {
  [SubtitleSource.OPENSUBTITLES]:
    'https://opensubtitles.stoplight.io/docs/opensubtitles-api/e3750fd63a100-getting-started',
  [SubtitleSource.THESUBTITLEDB]:
    'https://thesubtitledb.org/developer/api#limits',
  [SubtitleSource.SUBSOURCE]: 'https://subsource.net/api-docs',
  [SubtitleSource.SUBDL]: 'https://subdl.com/developers',
  [SubtitleSource.ANISUB]: 'https://anisub.co/api-dokumantasyon',
  [SubtitleSource.WYZIE]: 'https://docs.wyzie.io/subs/usage/api-keys#tiers',
  [SubtitleSource.JIMAKU]: 'https://jimaku.cc/api/docs#description/rate-limits',
  [SubtitleSource.ALTYAZIDB]: 'https://altyazidb.com/api-docs.php#me',
};

const SOURCE_HELP = [
  {
    subtitleSource: SubtitleSource.OPENSUBTITLES,
    keyPageUrl: 'https://www.opensubtitles.com/en/users/sign_up',
    helpText:
      "Uses the server's app key. Add your OpenSubtitles account to download on your own quota: free accounts get 20 downloads a day, VIP accounts 1000. Listing results costs nothing.",
  },
  {
    subtitleSource: SubtitleSource.OPENSUBTITLES_V3,
    keyPageUrl: null,
    helpText: "No key needed. Requests share the server's limits.",
  },
  {
    subtitleSource: SubtitleSource.ALTYAZIDB,
    keyPageUrl: 'https://altyazidb.com/index.php?do=register',
    helpText:
      'Requires an API key. A member key gets 60 requests a minute, 300 an hour and 500 a day.',
  },
  {
    subtitleSource: SubtitleSource.THESUBTITLEDB,
    keyPageUrl: 'https://thesubtitledb.org/account/keys',
    helpText:
      "Optional. With your own API key, you get 100,000 downloads a day of your own. Without one, downloads use the server's shared key or share its limit of 1,000 an hour. Searching is free.",
  },
  {
    subtitleSource: SubtitleSource.SUBSOURCE,
    keyPageUrl: 'https://subsource.net/dashboard/api',
    helpText:
      'Requires an API key. A free key gets 60 requests a minute, 1,800 an hour and 7,200 a day.',
  },
  {
    subtitleSource: SubtitleSource.SUBDL,
    keyPageUrl: 'https://subdl.com/panel/api',
    helpText:
      'Requires an API key. A free account gets 2,000 searches and 50 downloads a day.',
  },
  {
    subtitleSource: SubtitleSource.BETASERIES,
    keyPageUrl: 'https://www.betaseries.com/compte/api',
    helpText:
      "Optional. Add your own API key for searching, or the server's shared key is used when the server has one. Downloads need no key.",
  },
  {
    subtitleSource: SubtitleSource.ANISUB,
    keyPageUrl: 'https://anisub.co/ayarlar',
    helpText:
      "Optional. With your own token, you get 1000 requests a day of your own. Without one, the server's shared token or its public limits are used.",
  },
  {
    subtitleSource: SubtitleSource.GESTDOWN,
    keyPageUrl: null,
    helpText: "No key needed. Requests share the server's limits.",
  },
  {
    subtitleSource: SubtitleSource.YIFY,
    keyPageUrl: null,
    helpText: "No key needed. Requests share the server's limits.",
  },
  {
    subtitleSource: SubtitleSource.WYZIE,
    keyPageUrl: 'https://sub.wyzie.io/redeem',
    helpText:
      'Requires an API key. A free key gets 1,000 requests a day, shared by searches and downloads.',
  },
  {
    subtitleSource: SubtitleSource.TVSUBTITLES,
    keyPageUrl: null,
    helpText: "No key needed. Requests share the server's limits.",
  },
  {
    subtitleSource: SubtitleSource.STREMIO_COMMUNITY_SUBTITLES,
    keyPageUrl: 'https://stremio-community-subtitles.top/configure',
    helpText:
      'Requires your own token. Sign in, copy your install link, and paste it — the page accepts either the whole link or just the token and keeps only the token.',
  },
  {
    subtitleSource: SubtitleSource.JIMAKU,
    keyPageUrl: 'https://jimaku.cc/account',
    helpText:
      "Optional. Add your own API key, or the server's shared key is used when the server has one. Requests share the server's limit of 25 a minute.",
  },
  {
    subtitleSource: SubtitleSource.ANIMETOSHO,
    keyPageUrl: null,
    helpText: "No key needed. Requests share the server's limits.",
  },
];

const IMPROVE_THE_LIST = 'Improve the list';
const IMPROVE_THE_LIST_TEXT =
  'Checks a few subtitles ahead of time so the best ones rise to the top.';
const IMPROVE_THE_LIST_ALLOWANCE_TEXT = `${IMPROVE_THE_LIST_TEXT} This source's daily allowance is large, so it uses only a little.`;
const ADD_ACCOUNT = 'Add account';
const ADD_ACCESS_TOKEN = 'Add access token';

const LIST_IMPROVEMENT_SOURCES = [
  {
    subtitleSource: SubtitleSource.WYZIE,
    isOnByDefault: true,
    description: IMPROVE_THE_LIST_ALLOWANCE_TEXT,
  },
  {
    subtitleSource: SubtitleSource.THESUBTITLEDB,
    isOnByDefault: true,
    description: IMPROVE_THE_LIST_ALLOWANCE_TEXT,
  },
  {
    subtitleSource: SubtitleSource.SUBSOURCE,
    isOnByDefault: true,
    description: IMPROVE_THE_LIST_ALLOWANCE_TEXT,
  },
  {
    subtitleSource: SubtitleSource.ALTYAZIDB,
    isOnByDefault: true,
    description: IMPROVE_THE_LIST_ALLOWANCE_TEXT,
  },
  {
    subtitleSource: SubtitleSource.STREMIO_COMMUNITY_SUBTITLES,
    isOnByDefault: true,
    description: IMPROVE_THE_LIST_TEXT,
    addLabel: ADD_ACCESS_TOKEN,
    secretLabels: [CredentialKind.label(CredentialKind.ACCESS_TOKEN)],
  },
  {
    subtitleSource: SubtitleSource.OPENSUBTITLES,
    isOnByDefault: false,
    description: IMPROVE_THE_LIST_TEXT,
    addLabel: ADD_ACCOUNT,
    secretLabels: ['Username', 'Password'],
  },
  {
    subtitleSource: SubtitleSource.SUBDL,
    isOnByDefault: false,
    description: IMPROVE_THE_LIST_TEXT,
  },
];

const SWITCHLESS_SOURCES = [
  SubtitleSource.ANISUB,
  SubtitleSource.JIMAKU,
  SubtitleSource.BETASERIES,
];

function getSourceSwitch(panel, label) {
  return panel.getByRole('switch', {name: label, exact: true});
}

function getImproveSwitch(panel) {
  return getSourceSwitch(panel, IMPROVE_THE_LIST);
}

function toExactPattern(text) {
  return new RegExp(`^${escapeRegExp(text)}$`);
}

async function enterCredential(
  panel,
  {addLabel = ADD_API_KEY, secretLabels = [API_KEY]},
) {
  await panel.getByRole('button', {name: addLabel, exact: true}).click();
  for (const secretLabel of secretLabels) {
    await panel
      .getByLabel(secretLabel, {exact: true})
      .fill('typed-fixture-secret');
  }
}

test.describe('sources', () => {
  test('lists one tab per registered source, credential required first, then optional, then none, each group from most to least known and marked by its need', async ({
    page,
    request,
  }) => {
    const subtitleSources = await callApi(
      request,
      'GET',
      SUBTITLE_SOURCES_PATH,
    );
    const credentialRequirements = new Map(
      subtitleSources.map(({subtitleSource, credentialRequirement}) => [
        subtitleSource,
        credentialRequirement,
      ]),
    );

    await openConfigure(page);

    await expect(getMain(page)).toContainText(SOURCE_MARKER_LEGEND);
    await expect(await openTabMenuItems(page)).toHaveText(
      SUBTITLE_SOURCE_TAB_ORDER.filter(subtitleSource =>
        credentialRequirements.has(subtitleSource),
      ).map(
        subtitleSource =>
          `${SubtitleSource.label(subtitleSource)}${CREDENTIAL_REQUIREMENT_MARKERS[credentialRequirements.get(subtitleSource)] ?? ''}`,
      ),
    );
  });

  test('every source tab shows its help text, its key page link and its limit page link with the date it was checked', async ({
    page,
  }) => {
    await openConfigure(page);

    for (const {subtitleSource, keyPageUrl, helpText} of SOURCE_HELP) {
      const label = SubtitleSource.label(subtitleSource);
      const limitPageUrl = LIMIT_PAGE_URLS[subtitleSource];
      const panel = await openTabMenuItem(page, label);
      await expect(panel, label).toContainText(helpText);
      const keyPageLink = panel.getByRole('link', {
        name: GET_A_KEY,
        exact: true,
      });
      const limitPageLink = panel.getByRole('link', {
        name: SEE_LIMITS,
        exact: true,
      });
      const limitCheckedText = panel.getByText(LIMIT_CHECKED_PATTERN);
      if (keyPageUrl) {
        await expect(keyPageLink, label).toHaveAttribute('href', keyPageUrl);
      } else {
        await expect(keyPageLink, label).toHaveCount(0);
      }
      if (limitPageUrl) {
        await expect(limitPageLink, label).toHaveAttribute(
          'href',
          limitPageUrl,
        );
        await expect(limitCheckedText, label).toBeVisible();
      } else {
        await expect(limitPageLink, label).toHaveCount(0);
        await expect(limitCheckedText, label).toHaveCount(0);
      }
    }
  });

  test('only OpenSubtitles heads its credential lists, the other lists keep their names hidden', async ({
    page,
  }) => {
    await openConfigure(page);

    const openSubtitlesPanel = await openTabMenuItem(page, OPENSUBTITLES);
    for (const listHeading of OPENSUBTITLES_CREDENTIAL_LIST_HEADINGS) {
      await expect(
        openSubtitlesPanel.getByRole('group', {
          name: listHeading,
          exact: true,
        }),
      ).toBeVisible();
      await expect(
        openSubtitlesPanel.getByText(listHeading, {exact: true}),
      ).toBeVisible();
    }

    const theSubtitleDbPanel = await openTabMenuItem(page, THESUBTITLEDB);
    const apiKeyListName = CREDENTIAL_LIST_NAMES[CredentialKind.API_KEY];
    await expect(
      theSubtitleDbPanel.getByRole('group', {
        name: apiKeyListName,
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      theSubtitleDbPanel.getByText(apiKeyListName, {exact: true}),
    ).toHaveCount(0);
  });

  test('Jimaku, BetaSeries and AniSub read as optional, and switch off without a key', async ({
    page,
    request,
  }) => {
    const subtitleSources = await callApi(
      request,
      'GET',
      SUBTITLE_SOURCES_PATH,
    );
    expect(
      subtitleSources
        .filter(({subtitleSource}) =>
          SHARED_CREDENTIAL_SOURCES.includes(subtitleSource),
        )
        .map(({credentialRequirement}) => credentialRequirement),
    ).toEqual(
      SHARED_CREDENTIAL_SOURCES.map(() => CredentialRequirement.OPTIONAL),
    );

    await openConfigure(page);
    const allSources = getAllSourcesCheckbox(page);

    for (const subtitleSource of SHARED_CREDENTIAL_SOURCES) {
      const label = SubtitleSource.label(subtitleSource);
      const panel = await openTabMenuItem(page, label);
      const sourceSwitch = getSourceSwitch(panel, label);
      await expect(sourceSwitch, label).toBeEnabled();
      await expect(sourceSwitch, label).toBeChecked();

      await sourceSwitch.click();

      await expect(sourceSwitch, label).not.toBeChecked();
    }
    await expect(allSources).toBeChecked({indeterminate: true});
  });

  test('the global control reads mixed once one source is switched off, and turns every source on again', async ({
    page,
  }) => {
    await openConfigure(page);
    const allSources = getAllSourcesCheckbox(page);
    await expect(allSources).toBeChecked();
    const panel = await openTabMenuItem(page, OPENSUBTITLES_V3);
    const sourceSwitch = getSourceSwitch(panel, OPENSUBTITLES_V3);
    await expect(sourceSwitch).toBeChecked();

    await sourceSwitch.click();

    await expect(sourceSwitch).not.toBeChecked();
    await expect(allSources).toBeChecked({indeterminate: true});

    await allSources.click();

    await expect(allSources).toBeChecked();
    await expect(sourceSwitch).toBeChecked();
  });

  test('the global control turns every source off from on', async ({page}) => {
    await openConfigure(page);
    const allSources = getAllSourcesCheckbox(page);
    await expect(allSources).toBeChecked();

    await allSources.click();

    await expect(allSources).not.toBeChecked();
    for (const label of [OPENSUBTITLES, THESUBTITLEDB]) {
      const panel = await openTabMenuItem(page, label);
      await expect(getSourceSwitch(panel, label), label).not.toBeChecked();
    }
  });

  test('a saved TheSubtitleDB key keeps its switch usable, so the source saves off', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
    });
    await openSignedIn(page, userConfig);
    const panel = await openTabMenuItem(page, THESUBTITLEDB);
    await panel.getByRole('button', {name: ADD_API_KEY, exact: true}).click();
    const apiKeyField = panel.getByLabel(API_KEY, {exact: true});
    await expect(apiKeyField).toHaveAttribute('type', 'password');
    await apiKeyField.fill(THESUBTITLEDB_VALID_API_KEY);
    await saveAndSettle(page, userConfig);
    await page.reload();

    const reloadedPanel = await openTabMenuItem(page, THESUBTITLEDB);
    const reloadedSwitch = getSourceSwitch(reloadedPanel, THESUBTITLEDB);
    await expect(reloadedSwitch).toBeChecked();
    await expect(reloadedSwitch).toBeEnabled();
    const reloadedApiKeyField = reloadedPanel.getByLabel(API_KEY, {
      exact: true,
    });
    await expect(reloadedApiKeyField).toHaveValue(THESUBTITLEDB_VALID_API_KEY);
    await expect(reloadedApiKeyField).toHaveAttribute('type', 'password');
    await expect(
      reloadedPanel.getByText(CredentialStatus.label(CredentialStatus.VALID), {
        exact: true,
      }),
    ).toBeVisible();

    await reloadedSwitch.click();

    await expect(reloadedSwitch).not.toBeChecked();
    const patch = await saveAndSettle(page, userConfig);
    expect(patch.postDataJSON().subtitleSourceSwitchStates).toMatchObject({
      [SubtitleSource.THESUBTITLEDB]: false,
    });
  });

  test('a source switch says what it does: stored subtitles without a required key, a search with one, nothing when off', async ({
    page,
  }) => {
    await openConfigure(page);
    const panel = await openTabMenuItem(page, SUBSOURCE);
    const sourceSwitch = getSourceSwitch(panel, SUBSOURCE);

    await expect(sourceSwitch).toHaveAccessibleDescription(
      'On: only subtitles others already downloaded. Add your key for new searches.',
    );

    await panel.getByRole('button', {name: ADD_API_KEY, exact: true}).click();
    await panel.getByLabel(API_KEY, {exact: true}).fill('subsource-key');

    await expect(sourceSwitch).toHaveAccessibleDescription(
      'On: searched and downloaded for you.',
    );

    await sourceSwitch.click();

    await expect(sourceSwitch).toHaveAccessibleDescription(
      'Off: this source is skipped.',
    );
  });

  test('TheSubtitleDB is searched without a key', async ({page}) => {
    await openConfigure(page);
    const panel = await openTabMenuItem(page, THESUBTITLEDB);

    await expect(
      getSourceSwitch(panel, THESUBTITLEDB),
    ).toHaveAccessibleDescription('On: searched and downloaded for you.');
  });

  test('adding a key row switches a switched-off source on, and it still switches off', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
    });
    await openSignedIn(page, userConfig);
    const panel = await openTabMenuItem(page, THESUBTITLEDB);
    const sourceSwitch = getSourceSwitch(panel, THESUBTITLEDB);
    await sourceSwitch.click();
    await expect(sourceSwitch).not.toBeChecked();

    await panel.getByRole('button', {name: ADD_API_KEY, exact: true}).click();

    await expect(sourceSwitch).toBeChecked();
    await expect(sourceSwitch).toBeEnabled();

    await sourceSwitch.click();

    await expect(sourceSwitch).not.toBeChecked();
  });

  test('a key saved on a switched-off source sends the source on', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
    });
    await openSignedIn(page, userConfig);
    const panel = await openTabMenuItem(page, THESUBTITLEDB);
    await getSourceSwitch(panel, THESUBTITLEDB).click();
    await panel.getByRole('button', {name: ADD_API_KEY, exact: true}).click();
    await panel
      .getByLabel(API_KEY, {exact: true})
      .fill(THESUBTITLEDB_VALID_API_KEY);

    const patch = await saveAndSettle(page, userConfig);

    expect(patch.postDataJSON().subtitleSourceSwitchStates).toMatchObject({
      [SubtitleSource.THESUBTITLEDB]: true,
    });
  });

  test('Improve the list shows under the credential fields only once a credential is entered', async ({
    page,
  }) => {
    await openConfigure(page);
    const panel = await openTabMenuItem(page, THESUBTITLEDB);
    const improveSwitch = getImproveSwitch(panel);
    await expect(improveSwitch).toHaveCount(0);

    await panel.getByRole('button', {name: ADD_API_KEY, exact: true}).click();
    await expect(improveSwitch).toHaveCount(0);
    const apiKeyField = panel.getByLabel(API_KEY, {exact: true});
    await apiKeyField.fill(THESUBTITLEDB_VALID_API_KEY);

    await expect(improveSwitch).toBeVisible();
    await expect
      .poll(async () => {
        const [fieldBox, switchBox] = await Promise.all([
          apiKeyField.boundingBox(),
          improveSwitch.boundingBox(),
        ]);
        return switchBox.y - (fieldBox.y + fieldBox.height);
      })
      .toBeGreaterThan(0);

    await panel.getByRole('button', {name: 'Remove', exact: true}).click();
    await expect(improveSwitch).toHaveCount(0);
  });

  test('Improve the list starts at each source default with its exact text', async ({
    page,
  }) => {
    await openConfigure(page);

    for (const listImprovementSource of LIST_IMPROVEMENT_SOURCES) {
      const label = SubtitleSource.label(listImprovementSource.subtitleSource);
      const panel = await openTabMenuItem(page, label);
      await enterCredential(panel, listImprovementSource);

      const improveSwitch = getImproveSwitch(panel);
      await expect(improveSwitch, label).toBeEnabled();
      if (listImprovementSource.isOnByDefault) {
        await expect(improveSwitch, label).toBeChecked();
      } else {
        await expect(improveSwitch, label).not.toBeChecked();
      }
      await expect(improveSwitch, label).toHaveAccessibleDescription(
        toExactPattern(listImprovementSource.description),
      );
    }
  });

  test('OpenSubtitles shows Improve the list only once an account has both its username and password', async ({
    page,
  }) => {
    await openConfigure(page);
    const panel = await openTabMenuItem(page, OPENSUBTITLES);
    const improveSwitch = getImproveSwitch(panel);

    await enterCredential(panel, {});
    await expect(improveSwitch).toHaveCount(0);

    await panel.getByRole('button', {name: ADD_ACCOUNT, exact: true}).click();
    await panel.getByLabel('Username', {exact: true}).fill('typed-user');
    await expect(improveSwitch).toHaveCount(0);

    await panel.getByLabel('Password', {exact: true}).fill('typed-password');
    await expect(improveSwitch).toBeVisible();
  });

  test('a source the server keys alone shows no Improve the list switch', async ({
    page,
  }) => {
    await openConfigure(page);

    for (const subtitleSource of SWITCHLESS_SOURCES) {
      const label = SubtitleSource.label(subtitleSource);
      const panel = await openTabMenuItem(page, label);
      await enterCredential(panel, {
        addLabel:
          subtitleSource === SubtitleSource.ANISUB
            ? ADD_ACCESS_TOKEN
            : ADD_API_KEY,
        secretLabels: [
          subtitleSource === SubtitleSource.ANISUB
            ? CredentialKind.label(CredentialKind.ACCESS_TOKEN)
            : API_KEY,
        ],
      });

      await expect(getImproveSwitch(panel), label).toHaveCount(0);
    }
  });

  test('a stored key shows Improve the list, which saves off and stays off after a reload', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
      credentials: [
        {
          subtitleSource: SubtitleSource.THESUBTITLEDB,
          credentialKind: CredentialKind.API_KEY,
          credentialSecret: {apiKey: THESUBTITLEDB_VALID_API_KEY},
        },
      ],
    });
    await openSignedIn(page, userConfig);
    const panel = await openTabMenuItem(page, THESUBTITLEDB);
    const improveSwitch = getImproveSwitch(panel);
    await expect(improveSwitch).toBeChecked();

    await improveSwitch.click();

    await expect(improveSwitch).not.toBeChecked();
    await expect(getUnsavedNotice(page)).toBeVisible();
    const patch = await saveAndSettle(page, userConfig);
    expect(patch.postDataJSON().listImprovementSwitchStates).toMatchObject({
      [SubtitleSource.THESUBTITLEDB]: false,
    });

    await page.reload();

    const reloadedPanel = await openTabMenuItem(page, THESUBTITLEDB);
    await expect(getImproveSwitch(reloadedPanel)).not.toBeChecked();
  });

  test('an OpenSubtitles account turns Improve the list on, which stays on after a reload', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
      credentials: [
        {
          subtitleSource: SubtitleSource.OPENSUBTITLES,
          credentialKind: CredentialKind.ACCOUNT,
          credentialSecret: {...OPENSUBTITLES_VALID_ACCOUNT},
        },
      ],
    });
    await openSignedIn(page, userConfig);
    const panel = await openTabMenuItem(page, OPENSUBTITLES);
    const improveSwitch = getImproveSwitch(panel);
    await expect(improveSwitch).not.toBeChecked();

    await improveSwitch.click();
    const patch = await saveAndSettle(page, userConfig);
    expect(patch.postDataJSON().listImprovementSwitchStates).toMatchObject({
      [SubtitleSource.OPENSUBTITLES]: true,
    });

    await page.reload();

    const reloadedPanel = await openTabMenuItem(page, OPENSUBTITLES);
    await expect(getImproveSwitch(reloadedPanel)).toBeChecked();
  });

  test('Check again re-checks a key the first check missed', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
      credentials: [
        {
          subtitleSource: SubtitleSource.THESUBTITLEDB,
          credentialKind: CredentialKind.API_KEY,
          credentialSecret: {
            apiKey: `${THESUBTITLEDB_LATE_API_KEY_PREFIX}${crypto.randomUUID()}`,
          },
        },
      ],
    });
    await openSignedIn(page, userConfig);
    const panel = await openTabMenuItem(page, THESUBTITLEDB);
    await expect(
      panel.getByText(CredentialStatus.label(CredentialStatus.UNCHECKED), {
        exact: true,
      }),
    ).toBeVisible();
    const checkAgain = panel.getByRole('button', {
      name: CHECK_AGAIN,
      exact: true,
    });

    await checkAgain.click();

    await expect(
      panel.getByText(CredentialStatus.label(CredentialStatus.VALID), {
        exact: true,
      }),
    ).toBeVisible();
    await expect(checkAgain).toHaveCount(0);
  });

  test('Check again stays disabled while a save is on its way', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
      credentials: [
        {
          subtitleSource: SubtitleSource.THESUBTITLEDB,
          credentialKind: CredentialKind.API_KEY,
          credentialSecret: {
            apiKey: `${THESUBTITLEDB_LATE_API_KEY_PREFIX}${crypto.randomUUID()}`,
          },
        },
      ],
    });
    await openSignedIn(page, userConfig);
    const panel = await openTabMenuItem(page, THESUBTITLEDB);
    const checkAgain = panel.getByRole('button', {
      name: CHECK_AGAIN,
      exact: true,
    });
    await expect(checkAgain).toBeEnabled();
    await getAllSourcesCheckbox(page).click();
    await expect(checkAgain).toBeDisabled();
    const save = await holdRequest(
      page,
      getApiUrl(getUserConfigPath(userConfig.userConfigId)),
      {method: 'PATCH'},
    );

    await getVisibleSaveButton(page).click();
    const request = await save.request;

    await expect(checkAgain).toBeDisabled();
    save.release();
    await request.response();
  });

  test('Check again stays away while every key in the tab has a final status', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
      credentials: [
        {
          subtitleSource: SubtitleSource.THESUBTITLEDB,
          credentialKind: CredentialKind.API_KEY,
          credentialSecret: {apiKey: THESUBTITLEDB_VALID_API_KEY},
        },
      ],
    });
    await openSignedIn(page, userConfig);

    const panel = await openTabMenuItem(page, THESUBTITLEDB);

    await expect(
      panel.getByText(CredentialStatus.label(CredentialStatus.VALID), {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      panel.getByRole('button', {name: CHECK_AGAIN, exact: true}),
    ).toHaveCount(0);
  });

  test('a switched-off source marks the page unsaved, is saved off and stays off after a reload', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
    });
    await openSignedIn(page, userConfig);
    const panel = await openTabMenuItem(page, OPENSUBTITLES_V3);

    await getSourceSwitch(panel, OPENSUBTITLES_V3).click();

    await expect(getUnsavedNotice(page)).toBeVisible();
    const patch = await saveAndSettle(page, userConfig);
    expect(patch.postDataJSON().subtitleSourceSwitchStates).toMatchObject({
      [SubtitleSource.OPENSUBTITLES_V3]: false,
    });

    await page.reload();

    const reloadedPanel = await openTabMenuItem(page, OPENSUBTITLES_V3);
    await expect(
      getSourceSwitch(reloadedPanel, OPENSUBTITLES_V3),
    ).not.toBeChecked();
    await expect(getAllSourcesCheckbox(page)).toBeChecked({
      indeterminate: true,
    });
  });

  test('a key saved from the page is sent back with its credentialId on the next save', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
    });
    await openSignedIn(page, userConfig);
    const panel = await openTabMenuItem(page, THESUBTITLEDB);
    await panel.getByRole('button', {name: ADD_API_KEY, exact: true}).click();
    await panel
      .getByLabel(API_KEY, {exact: true})
      .fill(THESUBTITLEDB_VALID_API_KEY);
    await saveAndSettle(page, userConfig);
    const v3Panel = await openTabMenuItem(page, OPENSUBTITLES_V3);
    await getSourceSwitch(v3Panel, OPENSUBTITLES_V3).click();

    const patch = await saveAndSettle(page, userConfig);

    expect(patch.postDataJSON().credentials).toEqual([
      {
        credentialId: expect.any(String),
        subtitleSource: SubtitleSource.THESUBTITLEDB,
        credentialKind: CredentialKind.API_KEY,
        credentialSecret: {apiKey: THESUBTITLEDB_VALID_API_KEY},
      },
    ]);
  });

  test('a save with a blank new key in another tab opens that tab on the key', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
    });
    await openSignedIn(page, userConfig);
    const panel = await openTabMenuItem(page, THESUBTITLEDB);
    await panel.getByRole('button', {name: ADD_API_KEY, exact: true}).click();
    await openTabMenuItem(page, SUBSOURCE);

    await getVisibleSaveButton(page).click();

    const apiKeyField = getTabPanel(page, THESUBTITLEDB).getByLabel(API_KEY, {
      exact: true,
    });
    await expect(apiKeyField).toBeFocused();
    await expect(apiKeyField).toHaveAttribute('aria-invalid', 'true');
  });

  test('a key the source rejects shows as invalid and marks its tab', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
      credentials: [
        {
          subtitleSource: SubtitleSource.THESUBTITLEDB,
          credentialKind: CredentialKind.API_KEY,
          credentialSecret: {apiKey: REJECTED_API_KEY},
        },
      ],
    });

    await openSignedIn(page, userConfig);

    const panel = await openTabMenuItem(page, THESUBTITLEDB);
    await expect(
      panel.getByText(CredentialStatus.label(CredentialStatus.INVALID), {
        exact: true,
      }),
    ).toBeVisible();
    const destructiveColor = await readTokenColor(page, '--destructive-text');
    const tabMenuItems = await openTabMenuItems(page);
    await expect(
      tabMenuItems.getByText(THESUBTITLEDB, {exact: true}),
    ).toHaveCSS('color', destructiveColor);
    await expect(
      tabMenuItems.getByText(SUBSOURCE, {exact: true}),
    ).not.toHaveCSS('color', destructiveColor);
  });

  test('an OpenSubtitles account shows the downloads it has left today', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
      credentials: [
        {
          subtitleSource: SubtitleSource.OPENSUBTITLES,
          credentialKind: CredentialKind.ACCOUNT,
          credentialSecret: {...OPENSUBTITLES_VALID_ACCOUNT},
        },
      ],
    });

    await openSignedIn(page, userConfig);

    const panel = await openTabMenuItem(page, OPENSUBTITLES);
    await expect(
      panel.getByText('17 downloads left today', {exact: true}),
    ).toBeVisible();
    await expect(panel.getByText(QUOTA_TOTAL_PATTERN)).toHaveCount(0);
  });

  test('a quota whose reset time has passed shows no downloads left', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
      credentials: [
        {
          subtitleSource: SubtitleSource.OPENSUBTITLES,
          credentialKind: CredentialKind.ACCOUNT,
          credentialSecret: {...OPENSUBTITLES_STALE_QUOTA_ACCOUNT},
        },
      ],
    });

    await openSignedIn(page, userConfig);

    const panel = await openTabMenuItem(page, OPENSUBTITLES);
    await expect(
      panel.getByText(CredentialStatus.label(CredentialStatus.VALID), {
        exact: true,
      }),
    ).toBeVisible();
    await expect(panel.getByText(/left today/)).toHaveCount(0);
  });

  test('lists no OpenSubtitles when the API leaves it out, and a save keeps its stored account', async ({
    page,
    userConfigs,
  }) => {
    await page.route(getApiUrl(SUBTITLE_SOURCES_PATH), async route => {
      const response = await route.fetch();
      const envelope = await response.json();
      await route.fulfill({
        response,
        json: {
          ...envelope,
          data: envelope.data.filter(
            ({subtitleSource}) =>
              subtitleSource !== SubtitleSource.OPENSUBTITLES,
          ),
        },
      });
    });
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
      credentials: [
        {
          subtitleSource: SubtitleSource.OPENSUBTITLES,
          credentialKind: CredentialKind.ACCOUNT,
          credentialSecret: {...OPENSUBTITLES_VALID_ACCOUNT},
        },
      ],
    });
    await openSignedIn(page, userConfig);

    const tabMenuItems = await openTabMenuItems(page);
    await expect(
      tabMenuItems.getByText(OPENSUBTITLES_V3, {exact: true}),
    ).toBeVisible();
    await expect(
      tabMenuItems.getByText(OPENSUBTITLES, {exact: true}),
    ).toHaveCount(0);
    await closeTabMenuItems(page);
    const panel = await openTabMenuItem(page, THESUBTITLEDB);
    await getSourceSwitch(panel, THESUBTITLEDB).click();
    const patch = await saveAndSettle(page, userConfig);

    const savedValues = patch.postDataJSON();
    expect(savedValues.credentials).toEqual([
      expect.objectContaining({
        credentialId: expect.any(String),
        subtitleSource: SubtitleSource.OPENSUBTITLES,
        credentialKind: CredentialKind.ACCOUNT,
      }),
    ]);
    expect(savedValues.subtitleSourceSwitchStates).toMatchObject({
      [SubtitleSource.OPENSUBTITLES]: true,
      [SubtitleSource.THESUBTITLEDB]: false,
    });
    expect(savedValues.listImprovementSwitchStates).toHaveProperty(
      SubtitleSource.OPENSUBTITLES,
    );
  });

  test.describe('with a 422 on a stored account password', () => {
    test.use({
      allowedConsoleError: getFailedRequestPattern({
        [USER_CONFIG_PATH]: [StatusCodes.UNPROCESSABLE_ENTITY],
      }),
    });

    test('shows the server message under the Password field', async ({
      page,
      userConfigs,
    }) => {
      const userConfig = await userConfigs.create({
        password: PASSWORD,
        languageCodes: STORED_LANGUAGE_CODES,
        credentials: [
          {
            subtitleSource: SubtitleSource.OPENSUBTITLES,
            credentialKind: CredentialKind.ACCOUNT,
            credentialSecret: {...OPENSUBTITLES_VALID_ACCOUNT},
          },
        ],
      });
      await openSignedIn(page, userConfig);
      const panel = await openTabMenuItem(page, OPENSUBTITLES);
      await page.route(
        getApiUrl(getUserConfigPath(userConfig.userConfigId)),
        route =>
          route.request().method() === 'PATCH'
            ? route.fulfill({
                status: StatusCodes.UNPROCESSABLE_ENTITY,
                json: getValidationEnvelope([
                  {
                    field: 'credentials.0.credentialSecret.password',
                    message: STORED_SECRET_MESSAGE,
                  },
                ]),
              })
            : route.fallback(),
      );
      const passwordField = panel.getByLabel('Password', {exact: true});
      await passwordField.fill(`${OPENSUBTITLES_VALID_ACCOUNT.password}-new`);

      await getVisibleSaveButton(page).click();

      await expect(passwordField).toHaveAttribute('aria-invalid', 'true');
      await expect(passwordField).toHaveAccessibleDescription(
        STORED_SECRET_MESSAGE,
      );
    });
  });

  test('a stored OpenSubtitles account takes a new password alone and keeps its username', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
      credentials: [
        {
          subtitleSource: SubtitleSource.OPENSUBTITLES,
          credentialKind: CredentialKind.ACCOUNT,
          credentialSecret: {
            username: OPENSUBTITLES_VALID_ACCOUNT.username,
            password: REJECTED_ACCOUNT.password,
          },
        },
      ],
    });
    await openSignedIn(page, userConfig);
    const panel = await openTabMenuItem(page, OPENSUBTITLES);
    await expect(
      panel.getByText(CredentialStatus.label(CredentialStatus.INVALID), {
        exact: true,
      }),
    ).toBeVisible();

    await panel
      .getByLabel('Password', {exact: true})
      .fill(OPENSUBTITLES_VALID_ACCOUNT.password);
    await saveAndSettle(page, userConfig);

    await expect(
      panel.getByText(CredentialStatus.label(CredentialStatus.VALID), {
        exact: true,
      }),
    ).toBeVisible();
    await expect(
      panel.getByText('17 downloads left today', {exact: true}),
    ).toBeVisible();
  });

  test('more than one OpenSubtitles account adds a total of the downloads left today', async ({
    page,
    userConfigs,
  }) => {
    const userConfig = await userConfigs.create({
      password: PASSWORD,
      languageCodes: STORED_LANGUAGE_CODES,
      credentials: [OPENSUBTITLES_VALID_ACCOUNT, REJECTED_ACCOUNT].map(
        account => ({
          subtitleSource: SubtitleSource.OPENSUBTITLES,
          credentialKind: CredentialKind.ACCOUNT,
          credentialSecret: {...account},
        }),
      ),
    });

    await openSignedIn(page, userConfig);

    const panel = await openTabMenuItem(page, OPENSUBTITLES);
    await expect(
      panel.getByText('17 downloads left today in total', {exact: true}),
    ).toBeVisible();
    await expect(
      panel.getByText(CredentialStatus.label(CredentialStatus.INVALID), {
        exact: true,
      }),
    ).toBeVisible();
  });
});
