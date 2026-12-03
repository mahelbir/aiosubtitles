import {afterEach, describe, expect, it, vi} from 'vitest';
import {config} from '../../src/config/index.js';
import {getEnvSchema} from '../../src/config/schema.js';

const schema = getEnvSchema({appPath: '/app'});
const {shape} = schema;

const DB_NAME = 'app';
const DB_CREDENTIALS = {DB_USER: 'owner', DB_PASS: 'secret'};
const EXTERNAL_DB = {DB_HOST: 'db.example.com', ...DB_CREDENTIALS};

const parseEnv = env =>
  schema.safeParse({
    PORT: '3001',
    CORS_ORIGINS: '',
    SECRET_KEY: 'secret-key-of-the-app',
    DB_PORT: '5432',
    DB_NAME,
    REDIS_PORT: '6379',
    ...env,
  });

describe('service keys', () => {
  it('refuses an empty secret key', () => {
    expect(shape.SECRET_KEY.safeParse('').success).toBe(false);
  });
});

describe('the database credentials', () => {
  const bundledHost = shape.DB_HOST.parse(undefined);

  it.each([
    ['left unset', {}],
    ['passed empty', {DB_HOST: bundledHost, DB_USER: '', DB_PASS: ''}],
  ])(
    'fall back to the database name on the bundled server when %s',
    (_, env) => {
      expect(parseEnv(env).data).toMatchObject({
        DB_HOST: bundledHost,
        DB_USER: DB_NAME,
        DB_PASS: DB_NAME,
      });
    },
  );

  it('keep what is given for the bundled server', () => {
    expect(parseEnv(DB_CREDENTIALS).data).toMatchObject(DB_CREDENTIALS);
  });

  it('keep what is given for an external server', () => {
    expect(parseEnv(EXTERNAL_DB).data).toMatchObject(EXTERNAL_DB);
  });

  it.each(['DB_USER', 'DB_PASS'])(
    'are required by an external server, so a missing %s fails the boot',
    key => {
      const {success, error} = parseEnv({...EXTERNAL_DB, [key]: ''});
      expect(success).toBe(false);
      expect(error.issues.map(issue => issue.path)).toEqual([[key]]);
    },
  );
});

describe('the API base path', () => {
  const basePath = shape.API_BASE_PATH;

  it('mounts at the root when left unset or set to a bare slash', () => {
    expect(basePath.parse(undefined)).toBe('');
    expect(basePath.parse('/')).toBe('');
  });

  it('drops the trailing slash, so every path joins it the same way', () => {
    expect(basePath.parse(' /api/ ')).toBe('/api');
    expect(basePath.parse('/v1/api')).toBe('/v1/api');
  });

  it('takes a segment that only starts with a dot', () => {
    expect(basePath.parse('/.well-known')).toBe('/.well-known');
  });

  it.each(['api', '/a b', '/a//b', '/api?x=1', '/..', '/./api', '/api/..'])(
    'refuses %j, so a bad path fails the boot',
    value => {
      expect(basePath.safeParse(value).success).toBe(false);
    },
  );
});

describe('the rate limit allow-list', () => {
  const allowList = shape.RATE_LIMIT_ALLOW_LIST;

  it('trusts nobody when left unset', () => {
    expect(allowList.parse(undefined)).toEqual([]);
  });

  it('takes exact addresses and CIDR ranges of either family', () => {
    expect(
      allowList.parse(' 10.9.9.9 , 198.51.100.0/24,2001:db8::1,2001:db8::/48'),
    ).toEqual(['10.9.9.9', '198.51.100.0/24', '2001:db8::1', '2001:db8::/48']);
  });

  it('takes the named ranges the proxy trust setting knows', () => {
    expect(allowList.parse('loopback,uniquelocal')).toEqual([
      'loopback',
      'uniquelocal',
    ]);
  });

  it.each(['10.9.9.9,example.com', '10.9.9.300', '10.0.0.0/33', '::1/129'])(
    'refuses %j, so a bad entry fails the boot',
    value => {
      expect(allowList.safeParse(value).success).toBe(false);
    },
  );
});

describe('the per-route rate limit keys', () => {
  it('fall back to their defaults when left unset', () => {
    expect(parseEnv({}).data).toMatchObject({
      RATE_LIMIT_SUBTITLE_LIST_IP_MAX: 60,
      RATE_LIMIT_SUBTITLE_LIST_USER_CONFIG_MAX: 30,
      RATE_LIMIT_SUBTITLE_FILE_IP_MAX: 60,
      RATE_LIMIT_SUBTITLE_FILE_USER_CONFIG_MAX: 30,
      RATE_LIMIT_USER_CONFIG_PASSWORD_WINDOW: 900000,
      RATE_LIMIT_USER_CONFIG_PASSWORD_IP_MAX: 20,
      RATE_LIMIT_USER_CONFIG_PASSWORD_USER_CONFIG_MAX: 5,
    });
  });

  it('reach the config object under their camelCase names', () => {
    expect(Object.keys(config)).toEqual(
      expect.arrayContaining([
        'rateLimitSubtitleListIpMax',
        'rateLimitSubtitleListUserConfigMax',
        'rateLimitSubtitleFileIpMax',
        'rateLimitSubtitleFileUserConfigMax',
        'rateLimitUserConfigPasswordWindow',
        'rateLimitUserConfigPasswordIpMax',
        'rateLimitUserConfigPasswordUserConfigMax',
      ]),
    );
  });

  describe('when each key holds a value of its own', () => {
    const distinctEnv = {
      RATE_LIMIT_SUBTITLE_LIST_IP_MAX: '1007',
      RATE_LIMIT_SUBTITLE_LIST_USER_CONFIG_MAX: '1008',
      RATE_LIMIT_SUBTITLE_FILE_IP_MAX: '1009',
      RATE_LIMIT_SUBTITLE_FILE_USER_CONFIG_MAX: '1010',
      RATE_LIMIT_USER_CONFIG_PASSWORD_WINDOW: '1011',
      RATE_LIMIT_USER_CONFIG_PASSWORD_IP_MAX: '1012',
      RATE_LIMIT_USER_CONFIG_PASSWORD_USER_CONFIG_MAX: '1013',
    };

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.resetModules();
    });

    it('map each one to its own camelCase name', async () => {
      for (const [envKey, envValue] of Object.entries(distinctEnv)) {
        vi.stubEnv(envKey, envValue);
      }
      vi.resetModules();

      const {config: distinctConfig} =
        await import('../../src/config/index.js');

      expect(distinctConfig).toMatchObject({
        rateLimitSubtitleListIpMax: 1007,
        rateLimitSubtitleListUserConfigMax: 1008,
        rateLimitSubtitleFileIpMax: 1009,
        rateLimitSubtitleFileUserConfigMax: 1010,
        rateLimitUserConfigPasswordWindow: 1011,
        rateLimitUserConfigPasswordIpMax: 1012,
        rateLimitUserConfigPasswordUserConfigMax: 1013,
      });
    });
  });
});

describe('the subtitle service keys', () => {
  it('fall back to their defaults when left unset', () => {
    expect(parseEnv({}).data).toMatchObject({
      SUBTITLE_SEARCH_DEADLINE: 7000,
      SUBTITLE_LIST_DEADLINE: 9500,
      SUBTITLE_SEARCH_CACHE_TTL: 3600,
      SUBTITLE_BACKGROUND_RATE_SHARE: 0.5,
      SUBTITLE_BACKGROUND_QUOTA_SHARE: 0.5,
      SUBTITLE_BACKGROUND_CANDIDATE_MAX: 3,
      SUBTITLE_CANDIDATE_STORE_TTL: 2592000,
      SUBTITLE_FILE_STORE_TTL: 2592000,
      SUBTITLE_FILE_STORE_SIZE_MAX: 1073741824,
      SUBTITLE_SYNC_HOLD_DEADLINE: 13000,
      SUBTITLE_SYNC_CONCURRENCY: 4,
      USER_CONFIG_CACHE_TTL: 60,
      USER_CONFIG_SESSION_TTL: 1800,
    });
  });

  it.each([
    ['SUBTITLE_SYNC_HOLD_DEADLINE', '999'],
    ['SUBTITLE_SYNC_HOLD_DEADLINE', '14001'],
    ['SUBTITLE_SYNC_HOLD_DEADLINE', '2500.5'],
    ['SUBTITLE_SYNC_CONCURRENCY', '0'],
    ['SUBTITLE_SYNC_CONCURRENCY', '17'],
  ])('refuse %s=%s, so the boot fails', (envKey, envValue) => {
    const {success, error} = parseEnv({[envKey]: envValue});
    expect(success).toBe(false);
    expect(error.issues.map(issue => issue.path)).toEqual([[envKey]]);
  });

  it.each([
    ['SUBTITLE_SYNC_HOLD_DEADLINE', '1000', 1000],
    ['SUBTITLE_SYNC_HOLD_DEADLINE', '14000', 14000],
    ['SUBTITLE_SYNC_CONCURRENCY', '1', 1],
    ['SUBTITLE_SYNC_CONCURRENCY', '16', 16],
  ])('take %s=%s at an end of its range', (envKey, envValue, parsedValue) => {
    expect(parseEnv({[envKey]: envValue}).data).toMatchObject({
      [envKey]: parsedValue,
    });
  });

  it.each([
    ['512mb', 536870912],
    ['2GB', 2147483648],
    ['1.5kb', 1536],
    ['4096', 4096],
  ])('read a file store size cap of %s as %i bytes', (sizeText, sizeBytes) => {
    expect(
      parseEnv({SUBTITLE_FILE_STORE_SIZE_MAX: sizeText}).data,
    ).toMatchObject({SUBTITLE_FILE_STORE_SIZE_MAX: sizeBytes});
  });

  it.each([
    ['SUBTITLE_FILE_STORE_SIZE_MAX', '0'],
    ['SUBTITLE_FILE_STORE_SIZE_MAX', '1k'],
    ['SUBTITLE_FILE_STORE_SIZE_MAX', '1.5'],
    ['SUBTITLE_FILE_STORE_SIZE_MAX', 'lots'],
    ['SUBTITLE_FILE_STORE_TTL', '0'],
    ['SUBTITLE_CANDIDATE_STORE_TTL', '0'],
  ])('refuse %s set to %s, so the boot fails', (envKey, envValue) => {
    const {success, error} = parseEnv({[envKey]: envValue});
    expect(success).toBe(false);
    expect(error.issues.map(issue => issue.path)).toEqual([[envKey]]);
  });

  it.each(['9001', '999'])(
    'refuse a search deadline of %s ms, so the boot fails',
    deadline => {
      const {success, error} = parseEnv({SUBTITLE_SEARCH_DEADLINE: deadline});
      expect(success).toBe(false);
      expect(error.issues.map(issue => issue.path)).toEqual([
        ['SUBTITLE_SEARCH_DEADLINE'],
      ]);
    },
  );

  it('take a search deadline at either end of its range', () => {
    expect(parseEnv({SUBTITLE_SEARCH_DEADLINE: '1000'}).data).toMatchObject({
      SUBTITLE_SEARCH_DEADLINE: 1000,
    });
    expect(parseEnv({SUBTITLE_SEARCH_DEADLINE: '9000'}).data).toMatchObject({
      SUBTITLE_SEARCH_DEADLINE: 9000,
    });
  });

  it.each(['999', '9501', '9000.5'])(
    'refuse a list deadline of %s ms, so the boot fails',
    deadline => {
      const {success, error} = parseEnv({SUBTITLE_LIST_DEADLINE: deadline});
      expect(success).toBe(false);
      expect(error.issues.map(issue => issue.path)).toEqual([
        ['SUBTITLE_LIST_DEADLINE'],
      ]);
    },
  );

  it('take a list deadline at either end of its range', () => {
    expect(
      parseEnv({
        SUBTITLE_SEARCH_DEADLINE: '1000',
        SUBTITLE_LIST_DEADLINE: '1000',
      }).data,
    ).toMatchObject({SUBTITLE_LIST_DEADLINE: 1000});
    expect(parseEnv({SUBTITLE_LIST_DEADLINE: '9500'}).data).toMatchObject({
      SUBTITLE_LIST_DEADLINE: 9500,
    });
  });

  it('refuse a list deadline that ends before the search deadline', () => {
    const {success, error} = parseEnv({
      SUBTITLE_SEARCH_DEADLINE: '8000',
      SUBTITLE_LIST_DEADLINE: '7999',
    });
    expect(success).toBe(false);
    expect(error.issues).toEqual([
      expect.objectContaining({
        path: ['SUBTITLE_LIST_DEADLINE'],
        message: 'Must be at least SUBTITLE_SEARCH_DEADLINE',
      }),
    ]);
  });

  it('take a list deadline as long as the search deadline', () => {
    expect(
      parseEnv({
        SUBTITLE_SEARCH_DEADLINE: '8000',
        SUBTITLE_LIST_DEADLINE: '8000',
      }).data,
    ).toMatchObject({
      SUBTITLE_SEARCH_DEADLINE: 8000,
      SUBTITLE_LIST_DEADLINE: 8000,
    });
  });

  it('refuse a candidate store that ends before the search cache', () => {
    const {success, error} = parseEnv({
      SUBTITLE_SEARCH_CACHE_TTL: '7200',
      SUBTITLE_CANDIDATE_STORE_TTL: '3600',
    });
    expect(success).toBe(false);
    expect(error.issues.map(issue => issue.path)).toEqual([
      ['SUBTITLE_CANDIDATE_STORE_TTL'],
    ]);
  });

  it('take a search cache of zero seconds, which turns it off', () => {
    expect(parseEnv({SUBTITLE_SEARCH_CACHE_TTL: '0'}).data).toMatchObject({
      SUBTITLE_SEARCH_CACHE_TTL: 0,
    });
  });

  it('take a candidate store as long as the search cache', () => {
    expect(
      parseEnv({
        SUBTITLE_SEARCH_CACHE_TTL: '3600',
        SUBTITLE_CANDIDATE_STORE_TTL: '3600',
      }).data,
    ).toMatchObject({
      SUBTITLE_SEARCH_CACHE_TTL: 3600,
      SUBTITLE_CANDIDATE_STORE_TTL: 3600,
    });
  });

  it('read no retired search cache key, keeping the default', () => {
    const retiredEnv = {
      SUBTITLE_SEARCH_CACHE_FRESH_TTL: '60',
      SUBTITLE_SEARCH_CACHE_STALE_TTL: '120',
    };
    const {data} = parseEnv(retiredEnv);

    expect(data).toMatchObject({SUBTITLE_SEARCH_CACHE_TTL: 3600});
    for (const retiredKey of Object.keys(retiredEnv)) {
      expect(data).not.toHaveProperty(retiredKey);
    }
  });

  it.each([
    'SUBTITLE_BACKGROUND_RATE_SHARE',
    'SUBTITLE_BACKGROUND_QUOTA_SHARE',
  ])('refuse a %s above one', envKey => {
    const {success, error} = parseEnv({[envKey]: '1.5'});
    expect(success).toBe(false);
    expect(error.issues.map(issue => issue.path)).toEqual([[envKey]]);
  });

  it('know no shared Community Subtitles token', () => {
    expect(
      parseEnv({STREMIO_COMMUNITY_SUBTITLES_TOKEN: 'shared-token'}).data,
    ).not.toHaveProperty('STREMIO_COMMUNITY_SUBTITLES_TOKEN');
    expect(config).not.toHaveProperty('stremioCommunitySubtitlesToken');
  });

  it('know no OpenSubtitles app key, which lives in the settings file', () => {
    expect(
      parseEnv({OPENSUBTITLES_API_KEY: 'env-opensubtitles-key'}).data,
    ).not.toHaveProperty('OPENSUBTITLES_API_KEY');
    expect(config).not.toHaveProperty('opensubtitlesApiKey');
  });

  it('read no retired background key, keeping the defaults', () => {
    const retiredEnv = {
      OPENSUBTITLES_QUOTA_CANDIDATE_MAX: '9',
      OPENSUBTITLES_QUOTA_VIEWER_SHARE: '0.12',
      SUBTITLE_SOURCE_BACKGROUND_SHARE: '0.13',
      LIST_IMPROVEMENT_VIEWER_SHARE: '0.14',
      LIST_IMPROVEMENT_CANDIDATE_MAX: '8',
    };
    const {data} = parseEnv(retiredEnv);

    expect(data).toMatchObject({
      SUBTITLE_BACKGROUND_RATE_SHARE: 0.5,
      SUBTITLE_BACKGROUND_QUOTA_SHARE: 0.5,
      SUBTITLE_BACKGROUND_CANDIDATE_MAX: 3,
    });
    for (const retiredKey of Object.keys(retiredEnv)) {
      expect(data).not.toHaveProperty(retiredKey);
    }
  });

  it('reach the config object under their camelCase names', () => {
    expect(Object.keys(config)).toEqual(
      expect.arrayContaining([
        'subtitleSearchDeadline',
        'subtitleListDeadline',
        'subtitleSearchCacheTtl',
        'subtitleBackgroundRateShare',
        'subtitleBackgroundQuotaShare',
        'subtitleBackgroundCandidateMax',
        'subtitleCandidateStoreTtl',
        'subtitleFileStoreTtl',
        'subtitleFileStoreSizeMax',
        'subtitleSyncHoldDeadline',
        'subtitleSyncConcurrency',
        'userConfigCacheTtl',
        'userConfigSessionTtl',
      ]),
    );
  });

  describe('when each key holds a value of its own', () => {
    const distinctEnv = {
      SUBTITLE_SEARCH_DEADLINE: '1001',
      SUBTITLE_LIST_DEADLINE: '1003',
      SUBTITLE_SEARCH_CACHE_TTL: '1002',
      SUBTITLE_BACKGROUND_RATE_SHARE: '0.11',
      SUBTITLE_BACKGROUND_QUOTA_SHARE: '0.12',
      SUBTITLE_BACKGROUND_CANDIDATE_MAX: '1006',
      SUBTITLE_CANDIDATE_STORE_TTL: '1009',
      SUBTITLE_FILE_STORE_TTL: '1007',
      SUBTITLE_FILE_STORE_SIZE_MAX: '1008',
      SUBTITLE_SYNC_HOLD_DEADLINE: '1010',
      SUBTITLE_SYNC_CONCURRENCY: '11',
      USER_CONFIG_CACHE_TTL: '1004',
      USER_CONFIG_SESSION_TTL: '1005',
    };

    afterEach(() => {
      vi.unstubAllEnvs();
      vi.resetModules();
    });

    it('map each one to its own camelCase name', async () => {
      for (const [envKey, envValue] of Object.entries(distinctEnv)) {
        vi.stubEnv(envKey, envValue);
      }
      vi.resetModules();

      const {config: distinctConfig} =
        await import('../../src/config/index.js');

      expect(distinctConfig).toMatchObject({
        subtitleSearchDeadline: 1001,
        subtitleListDeadline: 1003,
        subtitleSearchCacheTtl: 1002,
        subtitleBackgroundRateShare: 0.11,
        subtitleBackgroundQuotaShare: 0.12,
        subtitleBackgroundCandidateMax: 1006,
        subtitleCandidateStoreTtl: 1009,
        subtitleFileStoreTtl: 1007,
        subtitleFileStoreSizeMax: 1008,
        subtitleSyncHoldDeadline: 1010,
        subtitleSyncConcurrency: 11,
        userConfigCacheTtl: 1004,
        userConfigSessionTtl: 1005,
      });
    });
  });
});

describe('the Valkey memory cap', () => {
  const redisMaxmemory = shape.REDIS_MAXMEMORY;

  it('caps the bundled server at 512 MB when left unset', () => {
    expect(redisMaxmemory.parse(undefined)).toBe('512mb');
  });

  it.each(['1gb', '256MB', '100000000', '2g'])(
    'takes %j, a size Valkey reads',
    size => {
      expect(redisMaxmemory.safeParse(size).success).toBe(true);
    },
  );

  it.each(['', 'lots', '1.5gb', '-1gb', '1tb'])(
    'refuses %j, so the boot fails',
    size => {
      expect(redisMaxmemory.safeParse(size).success).toBe(false);
    },
  );
});

describe('the proxy trust setting', () => {
  const trustProxy = shape.TRUST_PROXY;

  it('keeps the boolean and hop-count forms', () => {
    expect(trustProxy.parse(undefined)).toBe(false);
    expect(trustProxy.parse('true')).toBe(true);
    expect(trustProxy.parse('1')).toBe(1);
  });

  it('takes a list of addresses, ranges and named ranges', () => {
    expect(trustProxy.parse('10.0.0.1, 172.16.0.0/12,loopback')).toEqual([
      '10.0.0.1',
      '172.16.0.0/12',
      'loopback',
    ]);
  });

  it('refuses a list with an entry that is no address, so the boot fails', () => {
    expect(trustProxy.safeParse('10.0.0.1,proxy.internal').success).toBe(false);
  });
});
