import {isNil, uniq} from 'es-toolkit';
import {z} from 'zod';
import {CredentialKind, CredentialStatus} from '../constants/credential.js';
import {
  CredentialRequirement,
  SubtitleSource,
} from '../constants/subtitle-source.js';
import {SubtitleLanguage} from '../constants/subtitle-language.js';
import {
  SUBTITLE_NOTE_PLACEMENT_DEFAULT,
  SubtitleNote,
  SubtitleNotePlacement,
} from '../constants/subtitle-note.js';
import {
  CREDENTIAL_SECRET_LENGTH_MAX,
  IS_SUBTITLE_SYNC_ENABLED_DEFAULT,
  SHOULD_KEEP_ASS_STYLING_DEFAULT,
  SUBTITLE_LANGUAGE_LIMIT_DEFAULT,
  SUBTITLE_LANGUAGE_LIMIT_MAX,
  SUBTITLE_LANGUAGE_LIMIT_MIN,
  SUBTITLE_SYNC_HELPER_LANGUAGE_DEFAULT,
  SUBTITLE_SYNC_LANGUAGE_LIMIT_DEFAULT,
  SUBTITLE_SYNC_LANGUAGE_LIMIT_MAX,
  SUBTITLE_SYNC_LANGUAGE_LIMIT_MIN,
  USER_CONFIG_LANGUAGE_CODES_MAX,
  USER_CONFIG_LANGUAGE_CODES_MIN,
  USER_CONFIG_PASSWORD_LENGTH_MAX,
  USER_CONFIG_PASSWORD_LENGTH_MIN,
} from '../constants/user-config.js';
import {readAccessToken} from '../lib/access-token.js';
import {getCredentialSecretParts} from '../lib/credential-secret-parts.js';
import {
  LIST_IMPROVEMENT_SUBTITLE_SOURCES,
  omitDefaultListImprovementStates,
} from '../lib/list-improvement-switch.js';
import {toPatchSchema} from '../lib/schema.js';
import {
  baseUrlField,
  getCrossFieldCheck,
  getCrossFieldIssueCheck,
  getEnumField,
  getUuidField,
  isoDateTimeField,
  jwtField,
} from './common.js';

const SUBTITLE_LANGUAGE_LIMIT_MESSAGE = `Subtitles per language must be between ${SUBTITLE_LANGUAGE_LIMIT_MIN} and ${SUBTITLE_LANGUAGE_LIMIT_MAX}`;

const SUBTITLE_SYNC_LANGUAGE_LIMIT_MESSAGE = `Synced subtitles per language must be between ${SUBTITLE_SYNC_LANGUAGE_LIMIT_MIN} and ${SUBTITLE_SYNC_LANGUAGE_LIMIT_MAX}`;

const CREDENTIAL_SECRET_PART_MESSAGES = Object.freeze({
  apiKey: 'Enter the API key',
  username: 'Enter the username',
  password: 'Enter the password',
  accessToken: 'Enter the access token',
});

const KEPT_CREDENTIAL_SECRET_PARTS = ['username'];

export const CHANGED_ACCOUNT_SECRET_MESSAGE =
  'Enter both the username and the password';

const UNREAD_ACCESS_TOKEN_MESSAGE = 'Paste your install link or its token';

const subtitleSourceField = z.enum(SubtitleSource.values);

const credentialKindField = z.enum(CredentialKind.values);

const credentialSecretPartNameField = z.enum(
  uniq(CredentialKind.values.flatMap(getCredentialSecretParts)),
);

const uuidField = getUuidField();

const enteredPasswordField = z.string().min(1);

const credentialSecretPartField = z
  .string()
  .overwrite(credentialSecretPart =>
    credentialSecretPart.trim() === '' ? '' : credentialSecretPart,
  )
  .max(CREDENTIAL_SECRET_LENGTH_MAX);

export const userConfigPasswordField = z
  .string()
  .min(
    USER_CONFIG_PASSWORD_LENGTH_MIN,
    `Password must be at least ${USER_CONFIG_PASSWORD_LENGTH_MIN} characters`,
  )
  .max(
    USER_CONFIG_PASSWORD_LENGTH_MAX,
    `Password must be at most ${USER_CONFIG_PASSWORD_LENGTH_MAX} characters`,
  );

const subtitleLanguageField = getEnumField(
  SubtitleLanguage,
  'Choose a language from the list',
);

export const languageCodesField = z
  .array(subtitleLanguageField)
  .min(USER_CONFIG_LANGUAGE_CODES_MIN, 'Choose at least one language')
  .max(
    USER_CONFIG_LANGUAGE_CODES_MAX,
    `Choose at most ${USER_CONFIG_LANGUAGE_CODES_MAX} languages`,
  )
  .refine(
    languageCodes => new Set(languageCodes).size === languageCodes.length,
    'Each language can be added once',
  );

export const subtitleLanguageLimitField = z
  .int()
  .min(SUBTITLE_LANGUAGE_LIMIT_MIN, SUBTITLE_LANGUAGE_LIMIT_MESSAGE)
  .max(SUBTITLE_LANGUAGE_LIMIT_MAX, SUBTITLE_LANGUAGE_LIMIT_MESSAGE)
  .default(SUBTITLE_LANGUAGE_LIMIT_DEFAULT);

export const subtitleSourceSwitchStatesField = z.partialRecord(
  subtitleSourceField,
  z.boolean(),
);

const listImprovementSubtitleSourceField = z.enum(
  LIST_IMPROVEMENT_SUBTITLE_SOURCES,
);

export const listImprovementSwitchStatesField = z
  .partialRecord(listImprovementSubtitleSourceField, z.boolean())
  .overwrite(omitDefaultListImprovementStates)
  .default({});

const subtitleNoteField = z.enum(SubtitleNote.values);

const subtitleNotePlacementField = z.enum(SubtitleNotePlacement.values);

export const subtitleNotePlacementsField = z
  .strictObject(
    Object.fromEntries(
      SubtitleNote.values.map(subtitleNote => [
        subtitleNote,
        subtitleNotePlacementField.default(SUBTITLE_NOTE_PLACEMENT_DEFAULT),
      ]),
    ),
  )
  .prefault({});

export const shouldKeepAssStylingField = z
  .boolean()
  .default(SHOULD_KEEP_ASS_STYLING_DEFAULT);

export const isSubtitleSyncEnabledField = z
  .boolean()
  .default(IS_SUBTITLE_SYNC_ENABLED_DEFAULT);

export const subtitleSyncLanguageLimitField = z
  .int()
  .min(SUBTITLE_SYNC_LANGUAGE_LIMIT_MIN, SUBTITLE_SYNC_LANGUAGE_LIMIT_MESSAGE)
  .max(SUBTITLE_SYNC_LANGUAGE_LIMIT_MAX, SUBTITLE_SYNC_LANGUAGE_LIMIT_MESSAGE)
  .default(SUBTITLE_SYNC_LANGUAGE_LIMIT_DEFAULT);

export const subtitleSyncHelperLanguageField = subtitleLanguageField
  .nullable()
  .default(SUBTITLE_SYNC_HELPER_LANGUAGE_DEFAULT);

export function getSubtitleSyncLanguageLimitCheck() {
  return getCrossFieldCheck(
    [
      'isSubtitleSyncEnabled',
      'subtitleSyncLanguageLimit',
      'subtitleLanguageLimit',
    ],
    ({
      isSubtitleSyncEnabled,
      subtitleSyncLanguageLimit,
      subtitleLanguageLimit,
    }) =>
      isSubtitleSyncEnabled === false ||
      subtitleSyncLanguageLimit === undefined ||
      subtitleLanguageLimit === undefined ||
      subtitleSyncLanguageLimit <= subtitleLanguageLimit,
    {
      message:
        'Synced subtitles per language cannot be more than subtitles per language',
      path: ['subtitleSyncLanguageLimit'],
    },
  );
}

function toCredentialSecretField(credentialKind, getPartField) {
  return z.strictObject(
    Object.fromEntries(
      getCredentialSecretParts(credentialKind).map(credentialSecretPart => [
        credentialSecretPart,
        getPartField(credentialSecretPart),
      ]),
    ),
  );
}

export function getCredentialSecretField(credentialKind) {
  return toCredentialSecretField(credentialKind, credentialSecretPart =>
    credentialSecretPartField.min(
      1,
      CREDENTIAL_SECRET_PART_MESSAGES[credentialSecretPart],
    ),
  );
}

function getBlankableCredentialSecretField(credentialKind) {
  return toCredentialSecretField(
    credentialKind,
    () => credentialSecretPartField,
  );
}

function isCredentialKindTaken(subtitleSource, credentialKind) {
  return (
    SubtitleSource.has(subtitleSource) &&
    SubtitleSource.item(subtitleSource).credentialKinds.includes(credentialKind)
  );
}

export function getCredentialKindCheck() {
  return getCrossFieldCheck(
    ['subtitleSource', 'credentialKind'],
    ({subtitleSource, credentialKind}) =>
      isCredentialKindTaken(subtitleSource, credentialKind),
    {
      message: 'This source does not take this kind of credential',
      path: ['credentialKind'],
    },
  );
}

export function getCredentialLimitCheck() {
  return z.superRefine((credentials, context) => {
    const credentialCounts = new Map();
    for (const [index, credential] of credentials.entries()) {
      const {subtitleSource, credentialKind} = credential;
      if (!isCredentialKindTaken(subtitleSource, credentialKind)) {
        continue;
      }
      const credentialCount = (credentialCounts.get(subtitleSource) ?? 0) + 1;
      credentialCounts.set(subtitleSource, credentialCount);
      if (
        credentialCount ===
        SubtitleSource.item(subtitleSource).credentialLimit + 1
      ) {
        context.addIssue({
          code: 'custom',
          input: credentials,
          message: 'Too many credentials for this source',
          path: [index, 'subtitleSource'],
        });
      }
    }
  });
}

function readEnteredAccessToken({subtitleSource, credentialSecret}) {
  const accessTokenInput = credentialSecret?.accessToken;
  return typeof accessTokenInput === 'string' && accessTokenInput !== ''
    ? readAccessToken(subtitleSource, accessTokenInput)
    : undefined;
}

function getAccessTokenCheck() {
  return getCrossFieldIssueCheck(
    ['subtitleSource', 'credentialSecret'],
    credential =>
      readEnteredAccessToken(credential) === null
        ? [
            {
              message: UNREAD_ACCESS_TOKEN_MESSAGE,
              path: ['credentialSecret', 'accessToken'],
            },
          ]
        : [],
  );
}

function getAccessTokenOverwrite() {
  return z.overwrite(credential => {
    const accessToken = readEnteredAccessToken(credential);
    return isNil(accessToken)
      ? credential
      : {
          ...credential,
          credentialSecret: {...credential.credentialSecret, accessToken},
        };
  });
}

function getStoredCredentialSecretCheck(credentialKind) {
  const credentialSecretParts = getCredentialSecretParts(credentialKind);
  return getCrossFieldIssueCheck(
    ['credentialId', 'credentialSecret'],
    ({credentialId, credentialSecret}) => {
      const blankCredentialSecretParts = credentialSecretParts.filter(
        credentialSecretPart => credentialSecret[credentialSecretPart] === '',
      );
      const toIssue = (credentialSecretPart, message) => ({
        message:
          message ?? CREDENTIAL_SECRET_PART_MESSAGES[credentialSecretPart],
        path: ['credentialSecret', credentialSecretPart],
      });
      if (credentialId === undefined) {
        return blankCredentialSecretParts.map(credentialSecretPart =>
          toIssue(credentialSecretPart),
        );
      }
      if (blankCredentialSecretParts.length === credentialSecretParts.length) {
        return [];
      }
      const isChangingKeptPart = KEPT_CREDENTIAL_SECRET_PARTS.some(
        credentialSecretPart =>
          credentialSecretParts.includes(credentialSecretPart) &&
          credentialSecret[credentialSecretPart] !== '',
      );
      return blankCredentialSecretParts
        .filter(
          credentialSecretPart =>
            !KEPT_CREDENTIAL_SECRET_PARTS.includes(credentialSecretPart),
        )
        .map(credentialSecretPart =>
          toIssue(
            credentialSecretPart,
            isChangingKeptPart ? CHANGED_ACCOUNT_SECRET_MESSAGE : undefined,
          ),
        );
    },
  );
}

function getCredentialIdCheck() {
  return getCrossFieldIssueCheck(['credentials'], ({credentials = []}) => {
    const credentialIds = new Set();
    return credentials.flatMap(({credentialId}, index) => {
      if (credentialId === undefined) {
        return [];
      }
      if (credentialIds.has(credentialId)) {
        return [
          {
            message: 'Each credential can be added once',
            path: ['credentials', index, 'credentialId'],
          },
        ];
      }
      credentialIds.add(credentialId);
      return [];
    });
  });
}

function getCredentialListField(getCredentialOption) {
  return z
    .array(
      z.discriminatedUnion(
        'credentialKind',
        CredentialKind.values.map(getCredentialOption),
      ),
    )
    .check(getCredentialLimitCheck());
}

function getNewCredentialListField(toCredentialObject) {
  return getCredentialListField(credentialKind =>
    toCredentialObject({
      subtitleSource: subtitleSourceField,
      credentialKind: z.literal(credentialKind),
      credentialSecret: getCredentialSecretField(credentialKind),
    }).check(
      getCredentialKindCheck(),
      getAccessTokenCheck(),
      getAccessTokenOverwrite(),
    ),
  );
}

const createCredentialListField = getNewCredentialListField(z.object);

export const strictCredentialListField = getNewCredentialListField(
  z.strictObject,
);

const updateCredentialListField = getCredentialListField(credentialKind =>
  z
    .object({
      credentialId: uuidField.optional(),
      subtitleSource: subtitleSourceField,
      credentialKind: z.literal(credentialKind),
      credentialSecret: getBlankableCredentialSecretField(credentialKind),
    })
    .check(
      getCredentialKindCheck(),
      getStoredCredentialSecretCheck(credentialKind),
      getAccessTokenCheck(),
      getAccessTokenOverwrite(),
    ),
);

export const userConfigPreferenceFields = {
  languageCodes: languageCodesField,
  subtitleLanguageLimit: subtitleLanguageLimitField,
  subtitleSourceSwitchStates: subtitleSourceSwitchStatesField,
  listImprovementSwitchStates: listImprovementSwitchStatesField,
  subtitleNotePlacements: subtitleNotePlacementsField,
  shouldKeepAssStyling: shouldKeepAssStylingField,
  isSubtitleSyncEnabled: isSubtitleSyncEnabledField,
  subtitleSyncLanguageLimit: subtitleSyncLanguageLimitField,
  subtitleSyncHelperLanguage: subtitleSyncHelperLanguageField,
};

const newUserConfigFields = {
  ...userConfigPreferenceFields,
  credentials: createCredentialListField,
};

export const newUserConfigSchema = z
  .strictObject(newUserConfigFields)
  .check(getSubtitleSyncLanguageLimitCheck());

export const createUserConfigSchema = z
  .strictObject({password: userConfigPasswordField, ...newUserConfigFields})
  .check(getSubtitleSyncLanguageLimitCheck());

export const updateUserConfigSchema = toPatchSchema(
  z.object({
    ...userConfigPreferenceFields,
    credentials: updateCredentialListField,
  }),
).check(getCredentialIdCheck(), getSubtitleSyncLanguageLimitCheck());

export const createUserConfigSessionSchema = z.object({
  password: enteredPasswordField,
});

export const changeUserConfigPasswordSchema = z.object({
  currentPassword: enteredPasswordField,
  newPassword: userConfigPasswordField,
});

export const deleteUserConfigSchema = z.object({
  password: enteredPasswordField,
});

export const maskedCredentialSchema = z.object({
  credentialId: uuidField,
  subtitleSource: subtitleSourceField,
  credentialKind: credentialKindField,
  credentialSecret: z
    .partialRecord(credentialSecretPartNameField, z.string())
    .nullable(),
  credentialStatus: z.enum(CredentialStatus.values),
  credentialCheckedAt: isoDateTimeField.nullable(),
  quotaRemainingCount: z.int().nonnegative().nullable(),
  quotaResetAt: isoDateTimeField.nullable(),
});

export const userConfigSessionSchema = z.object({
  sessionToken: jwtField,
});

export const createdUserConfigSchema = userConfigSessionSchema.extend({
  userConfigId: uuidField,
  manifestUrl: baseUrlField,
});

export const userConfigSchema = z.object({
  userConfigId: uuidField,
  manifestUrl: baseUrlField,
  languageCodes: languageCodesField,
  subtitleLanguageLimit: subtitleLanguageLimitField.unwrap(),
  subtitleSourceSwitchStates: z.record(subtitleSourceField, z.boolean()),
  listImprovementSwitchStates: z.record(
    listImprovementSubtitleSourceField,
    z.boolean(),
  ),
  subtitleNotePlacements: z.record(
    subtitleNoteField,
    subtitleNotePlacementField,
  ),
  shouldKeepAssStyling: z.boolean(),
  isSubtitleSyncEnabled: z.boolean(),
  subtitleSyncLanguageLimit: subtitleSyncLanguageLimitField.unwrap(),
  subtitleSyncHelperLanguage: subtitleSyncHelperLanguageField.unwrap(),
  credentials: z.array(maskedCredentialSchema),
});

export const subtitleSyncSettingsSchema = userConfigSchema
  .pick({
    isSubtitleSyncEnabled: true,
    subtitleSyncLanguageLimit: true,
    subtitleLanguageLimit: true,
    subtitleSyncHelperLanguage: true,
  })
  .check(getSubtitleSyncLanguageLimitCheck());

export const subtitleSourceOptionSchema = z.object({
  subtitleSource: subtitleSourceField,
  label: z.string(),
  credentialRequirement: z.enum(CredentialRequirement.values),
  credentialKinds: z.array(credentialKindField),
  credentialLimit: z.int().nonnegative(),
});
