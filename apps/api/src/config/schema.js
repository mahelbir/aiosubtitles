import * as path from 'node:path';
import bytes from 'bytes';
import {attempt, trimEnd} from 'es-toolkit';
import {splitTrim} from 'melperjs';
import proxyAddr from 'proxy-addr';
import {z} from 'zod';
import {getCrossFieldCheck, portField} from '@repo/shared/schemas/common.js';
import {DEFAULT_LOCALE} from '@repo/shared/constants/app.js';
import {RateLimitPenalty} from '../lib/rate-limit.js';

const ADDRESS_LIST_MESSAGE =
  'Must list IP addresses, CIDR ranges or named ranges';
const BUNDLED_DB_HOST = 'network-alias-postgres';
const SUBTITLE_SEARCH_DEADLINE_MIN = 1000;
const SUBTITLE_SEARCH_DEADLINE_MAX = 9000;
const SUBTITLE_LIST_DEADLINE_MIN = 1000;
const SUBTITLE_LIST_DEADLINE_MAX = 9500;
const SUBTITLE_SYNC_HOLD_DEADLINE_MIN = 1000;
const SUBTITLE_SYNC_HOLD_DEADLINE_MAX = 14000;
const SUBTITLE_SYNC_CONCURRENCY_MAX = 16;

const BYTE_SIZE_PATTERN = /^\d+(?:(?:\.\d+)?\s*(?:b|kb|mb|gb|tb|pb))?$/i;

const ttlField = z.coerce.number().int().nonnegative();
const positiveIntField = z.coerce.number().int().positive();
const shareField = z.coerce.number().min(0).max(1);
const byteSizeField = z
  .string()
  .trim()
  .regex(BYTE_SIZE_PATTERN, 'Must be a size such as 512mb or 1gb')
  .transform(sizeText => bytes.parse(sizeText))
  .pipe(positiveIntField);

const rateLimitPenaltyField = z.preprocess(
  value => value?.trim() || undefined,
  z.enum(RateLimitPenalty.values).default(RateLimitPenalty.NONE),
);

export const basePathField = z
  .string()
  .trim()
  .overwrite(value => trimEnd(value, '/'))
  .regex(
    /^(\/(?!\.{1,2}(?:\/|$))[\w.~-]+)*$/,
    'Must be empty or a path such as /api',
  );

const isAddressList = list =>
  attempt(() => proxyAddr.compile(list))[0] === null;

const isBundledDb = env => env.DB_HOST === BUNDLED_DB_HOST;

function getDbCredentialCheck(key) {
  return getCrossFieldCheck(
    ['DB_HOST', key],
    env => isBundledDb(env) || env[key] !== '',
    {
      message: 'Required when DB_HOST points to an external database',
      path: [key],
    },
  );
}

function getCandidateStoreCheck() {
  return getCrossFieldCheck(
    ['SUBTITLE_SEARCH_CACHE_TTL', 'SUBTITLE_CANDIDATE_STORE_TTL'],
    env => env.SUBTITLE_CANDIDATE_STORE_TTL >= env.SUBTITLE_SEARCH_CACHE_TTL,
    {
      message: 'Must be at least SUBTITLE_SEARCH_CACHE_TTL',
      path: ['SUBTITLE_CANDIDATE_STORE_TTL'],
    },
  );
}

function getListDeadlineCheck() {
  return getCrossFieldCheck(
    ['SUBTITLE_SEARCH_DEADLINE', 'SUBTITLE_LIST_DEADLINE'],
    env => env.SUBTITLE_LIST_DEADLINE >= env.SUBTITLE_SEARCH_DEADLINE,
    {
      message: 'Must be at least SUBTITLE_SEARCH_DEADLINE',
      path: ['SUBTITLE_LIST_DEADLINE'],
    },
  );
}

function fillBundledDbCredentials(env) {
  if (!isBundledDb(env)) {
    return env;
  }
  return {
    ...env,
    DB_USER: env.DB_USER || env.DB_NAME,
    DB_PASS: env.DB_PASS || env.DB_NAME,
  };
}

export function getEnvSchema({appPath}) {
  const schema = z.object({
    NODE_ENV: z
      .enum(['development', 'test', 'production'])
      .default('development'),
    PORT: portField,
    HOST: z.string().trim().default('0.0.0.0'),
    API_BASE_PATH: basePathField.default(''),

    LOG_LEVEL: z
      .enum(['fatal', 'error', 'warn', 'info', 'debug', 'trace'])
      .default('error'),
    REQUEST_TIMEOUT: z.coerce.number().int().nonnegative().default(120000),

    CORS_ORIGINS: z.string().transform(value => splitTrim(value, ',')),
    TRUST_PROXY: z
      .string()
      .trim()
      .default('false')
      .transform(value => {
        if (value === 'true' || value === 'false') {
          return value === 'true';
        }
        return /^\d+$/.test(value) ? Number(value) : splitTrim(value, ',');
      })
      .refine(
        value => !Array.isArray(value) || isAddressList(value),
        ADDRESS_LIST_MESSAGE,
      ),
    CLIENT_IP_HEADER: z
      .string()
      .default('')
      .transform(value => value.trim().toLowerCase()),
    CLIENT_IPV6_SUBNET: z.coerce.number().int().min(1).max(128).default(64),

    LOCALE: z.string().trim().default(DEFAULT_LOCALE),

    STORAGE_PATH: z
      .string()
      .trim()
      .refine(path.isAbsolute, 'Must be an absolute path')
      .default(path.join(appPath, 'storage')),

    SECRET_KEY: z.string().min(16),
    BCRYPT_STRENGTH: z.coerce.number().int().min(4).max(31).default(12),

    RATE_LIMIT_WINDOW: z.coerce.number().int().nonnegative().default(60000),
    RATE_LIMIT_IP_MAX: z.coerce.number().int().positive().default(3000),
    RATE_LIMIT_IP_PENALTY: rateLimitPenaltyField,
    RATE_LIMIT_ALLOW_LIST: z
      .string()
      .default('')
      .transform(value => splitTrim(value, ','))
      .refine(isAddressList, ADDRESS_LIST_MESSAGE),
    RATE_LIMIT_HEADERS: z.stringbool().default(false),
    RATE_LIMIT_SUBTITLE_LIST_IP_MAX: positiveIntField.default(60),
    RATE_LIMIT_SUBTITLE_LIST_USER_CONFIG_MAX: positiveIntField.default(30),
    RATE_LIMIT_SUBTITLE_FILE_IP_MAX: positiveIntField.default(60),
    RATE_LIMIT_SUBTITLE_FILE_USER_CONFIG_MAX: positiveIntField.default(30),
    RATE_LIMIT_USER_CONFIG_PASSWORD_WINDOW: positiveIntField.default(900000),
    RATE_LIMIT_USER_CONFIG_PASSWORD_IP_MAX: positiveIntField.default(20),
    RATE_LIMIT_USER_CONFIG_PASSWORD_USER_CONFIG_MAX:
      positiveIntField.default(5),

    DB_HOST: z.string().trim().default(BUNDLED_DB_HOST),
    DB_PORT: portField,
    DB_NAME: z.string().trim().min(1),
    DB_USER: z.string().default(''),
    DB_PASS: z.string().default(''),
    DB_POOL_MIN: z.coerce.number().int().positive().default(5),
    DB_POOL_MAX: z.coerce.number().int().positive().default(20),
    DB_POOL_ACQUIRE: z.coerce.number().int().positive().default(10000),

    REDIS_HOST: z.string().trim().default('network-alias-redis'),
    REDIS_PORT: portField,
    REDIS_USER: z.string().default(''),
    REDIS_PASS: z.string().default(''),
    REDIS_DB: z.coerce.number().int().nonnegative().default(0),
    REDIS_MAXMEMORY: z
      .string()
      .trim()
      .regex(/^\d+(?:[kmg]b?)?$/i, 'Must be a size such as 512mb or 1gb')
      .default('512mb'),

    SUBTITLE_SEARCH_DEADLINE: z.coerce
      .number()
      .int()
      .min(SUBTITLE_SEARCH_DEADLINE_MIN)
      .max(SUBTITLE_SEARCH_DEADLINE_MAX)
      .default(7000),
    SUBTITLE_LIST_DEADLINE: z.coerce
      .number()
      .int()
      .min(SUBTITLE_LIST_DEADLINE_MIN)
      .max(SUBTITLE_LIST_DEADLINE_MAX)
      .default(9500),
    SUBTITLE_SEARCH_CACHE_TTL: ttlField.default(3600),
    SUBTITLE_BACKGROUND_RATE_SHARE: shareField.default(0.5),
    SUBTITLE_BACKGROUND_QUOTA_SHARE: shareField.default(0.5),
    SUBTITLE_BACKGROUND_CANDIDATE_MAX: positiveIntField.default(3),
    SUBTITLE_CANDIDATE_STORE_TTL: positiveIntField.default(2592000),
    SUBTITLE_FILE_STORE_TTL: positiveIntField.default(2592000),
    SUBTITLE_FILE_STORE_SIZE_MAX: byteSizeField.prefault('1gb'),
    SUBTITLE_SYNC_HOLD_DEADLINE: z.coerce
      .number()
      .int()
      .min(SUBTITLE_SYNC_HOLD_DEADLINE_MIN)
      .max(SUBTITLE_SYNC_HOLD_DEADLINE_MAX)
      .default(13000),
    SUBTITLE_SYNC_CONCURRENCY: positiveIntField
      .max(SUBTITLE_SYNC_CONCURRENCY_MAX)
      .default(4),
    USER_CONFIG_CACHE_TTL: ttlField.default(60),
    USER_CONFIG_SESSION_TTL: positiveIntField.default(1800),
  });

  return schema
    .check(
      getDbCredentialCheck('DB_USER'),
      getDbCredentialCheck('DB_PASS'),
      getCandidateStoreCheck(),
      getListDeadlineCheck(),
    )
    .overwrite(fillBundledDbCredentials);
}
