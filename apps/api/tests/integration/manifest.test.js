import {afterEach, describe, expect, it, vi} from 'vitest';
import {StatusCodes} from 'http-status-codes';
import {uuidV4} from '../../src/lib/common.js';
import {hashPassword} from '../../src/lib/crypto.js';
import {userConfigCache} from '../../src/lib/user-config-cache.js';
import {
  UNKNOWN_INSTALL_CODE,
  toInstallParams,
  toInstallPath,
  toManifestPath,
} from '../helpers/addon-requests.js';
import {
  getTestApp,
  getTestAppBasePath,
  getTestAppBaseUrl,
} from '../helpers/app.js';
import {readEnvelope} from '../helpers/assertions.js';
import {createUserConfig} from '../helpers/factories.js';

const STREMIO_ORIGIN = 'https://web.stremio.com';

const MANIFEST_RATE_LIMIT_IP_MAX = 30;

const GENERAL_MANIFEST = {
  id: 'com.mahmuthanelbir.aiosubtitles',
  version: '1.0.0',
  name: 'AIOSubtitles',
  description:
    'AIOSubtitles is the smartest subtitle addon. It brings many subtitle sites into one configurable addon, searches them all at once, and smartly puts the subtitle that fits your video best at the top of each language.',
  logo: `${getTestAppBaseUrl()}/logo.png`,
  resources: ['subtitles'],
  types: ['movie', 'series', 'anime'],
  idPrefixes: ['tt', 'kitsu', 'mal', 'anilist', 'anidb'],
  catalogs: [],
  behaviorHints: {configurable: true, configurationRequired: true},
};

const USER_MANIFEST = {
  ...GENERAL_MANIFEST,
  behaviorHints: {configurable: true, configurationRequired: false},
};

afterEach(() => {
  vi.restoreAllMocks();
});

function toUnknownManifestPath(userConfigId) {
  return toManifestPath({userConfigId, installCode: UNKNOWN_INSTALL_CODE});
}

async function get(url, headers = {}) {
  const app = await getTestApp();
  return app.inject({
    method: 'GET',
    url: getTestAppBasePath() + url,
    headers,
  });
}

describe('the manifest', () => {
  it('serves the general manifest to any origin', async () => {
    const response = await get('/manifest.json', {origin: STREMIO_ORIGIN});

    expect(response.statusCode).toBe(StatusCodes.OK);
    expect(response.headers['access-control-allow-origin']).toBe('*');
    expect(response.json()).toEqual(GENERAL_MANIFEST);
  });

  it('serves a stored configuration a manifest that needs no configuration', async () => {
    const {userConfig} = await createUserConfig();

    const response = await get(toManifestPath(toInstallParams(userConfig)), {
      origin: STREMIO_ORIGIN,
    });

    expect(response.statusCode).toBe(StatusCodes.OK);
    expect(response.headers['access-control-allow-origin']).toBe('*');
    expect(response.json()).toEqual(USER_MANIFEST);
  });

  it('serves an unknown configuration the general manifest', async () => {
    const response = await get(toUnknownManifestPath(uuidV4()));

    expect(response.statusCode).toBe(StatusCodes.OK);
    expect(response.json()).toEqual(GENERAL_MANIFEST);
  });

  it('serves a wrong install code the general manifest', async () => {
    const {userConfig} = await createUserConfig();

    const response = await get(toUnknownManifestPath(userConfig.id));

    expect(response.statusCode).toBe(StatusCodes.OK);
    expect(response.json()).toEqual(GENERAL_MANIFEST);
  });

  it('serves the old install link the general manifest once the password changes', async () => {
    const {userConfig} = await createUserConfig();
    const oldManifestPath = toManifestPath(toInstallParams(userConfig));
    const stored = await get(oldManifestPath);

    await userConfig.update({passwordHash: hashPassword('a-new-password')});

    expect(stored.json()).toEqual(USER_MANIFEST);
    expect((await get(oldManifestPath)).json()).toEqual(GENERAL_MANIFEST);
    expect(
      (await get(toManifestPath(toInstallParams(userConfig)))).json(),
    ).toEqual(USER_MANIFEST);
  });

  it('answers the id-only manifest path of an earlier install with not found', async () => {
    const {userConfig} = await createUserConfig();

    const response = await get(`/addon/${userConfig.id}/manifest.json`);

    expect(response.statusCode).toBe(StatusCodes.NOT_FOUND);
  });

  it('serves a deleted configuration the general manifest', async () => {
    const {userConfig} = await createUserConfig();
    const manifestPath = toManifestPath(toInstallParams(userConfig));
    const stored = await get(manifestPath);
    await userConfig.destroy();

    const deleted = await get(manifestPath);

    expect(stored.json()).toEqual(USER_MANIFEST);
    expect(deleted.statusCode).toBe(StatusCodes.OK);
    expect(deleted.json()).toEqual(GENERAL_MANIFEST);
  });

  it('serves a malformed id the general manifest without asking the cache', async () => {
    const lookup = vi.spyOn(userConfigCache, 'get');

    const response = await get(toUnknownManifestPath('not-a-uuid'));

    expect(response.statusCode).toBe(StatusCodes.OK);
    expect(response.json()).toEqual(GENERAL_MANIFEST);
    expect(lookup).not.toHaveBeenCalled();
  });

  it('answers the general manifest when the configuration lookup fails', async () => {
    vi.spyOn(userConfigCache, 'get').mockRejectedValueOnce(
      new Error('the cache fell over'),
    );

    const response = await get(toUnknownManifestPath(uuidV4()), {
      origin: STREMIO_ORIGIN,
    });

    expect(response.statusCode).toBe(StatusCodes.OK);
    expect(response.headers['access-control-allow-origin']).toBe('*');
    expect(response.json()).toEqual(GENERAL_MANIFEST);
  });

  it('answers a refused window with 429', async () => {
    const responses = [];
    for (let attempt = 0; attempt <= MANIFEST_RATE_LIMIT_IP_MAX; attempt += 1) {
      responses.push(await get('/manifest.json', {origin: STREMIO_ORIGIN}));
    }
    const refused = responses.at(-1);

    expect(responses.at(-2).statusCode).toBe(StatusCodes.OK);
    expect(refused.statusCode).toBe(StatusCodes.TOO_MANY_REQUESTS);
    expect(refused.headers['access-control-allow-origin']).toBe('*');
    expect(readEnvelope(refused).success).toBe(false);
  });

  it("keeps Stremio's configure link beside a user's manifest", async () => {
    const {userConfig} = await createUserConfig();

    const response = await get(
      `${toInstallPath(toInstallParams(userConfig))}/configure`,
    );

    expect(response.statusCode).toBe(StatusCodes.MOVED_TEMPORARILY);
    expect(response.headers.location).toContain(
      `/configure?userConfigId=${userConfig.id}`,
    );
  });
});
