import crypto from 'node:crypto';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {SubtitleFileExtension} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {SubtitleAlias} from '../../src/db/models/subtitle-alias.js';
import {
  SubtitleFile,
  SubtitleFileOrigin,
} from '../../src/db/models/subtitle-file.js';
import {SubtitleHashMatch} from '../../src/db/models/subtitle-hash-match.js';
import {SubtitleReferenceComparison} from '../../src/db/models/subtitle-reference-comparison.js';
import {SubtitleSyncMap} from '../../src/db/models/subtitle-sync-map.js';
import {SubtitleVideoBinding} from '../../src/db/models/subtitle-video-binding.js';
import {SubtitleVideoCandidate} from '../../src/db/models/subtitle-video-candidate.js';
import {Subtitle} from '../../src/db/models/subtitle.js';
import {UserConfigCredential} from '../../src/db/models/user-config-credential.js';
import {UserConfig} from '../../src/db/models/user-config.js';
import {sealCredentialSecret} from '../../src/lib/credential-secret.js';
import {hashPassword} from '../../src/lib/crypto.js';
import {SubtitleAliasSource} from '../../src/lib/subtitle-sources/subtitle-alias-source.js';
import {
  SUBTITLE_SYNC_METHOD_VERSION,
  SubtitleSyncVerdict,
} from '../../src/lib/subtitle-sync/subtitle-sync-enums.js';
import {buildSubtitleFileRow} from '../../src/lib/subtitle-store/store-subtitle-file.js';
import {FixtureRecord, FixtureTag} from './fixture-models.js';
import {TURKISH_SRT} from './subtitle-files.js';

export const EMAIL_DOMAIN = 'example.com';
export const DEFAULT_USER_CONFIG_PASSWORD = 'test-password';
export const DEFAULT_LANGUAGE_CODES = ['tur', 'eng'];

let sequence = 0;

function nextName(prefix) {
  sequence += 1;
  return `${prefix}-${sequence}`;
}

export function toEmail(name) {
  return `${name}@${EMAIL_DOMAIN}`;
}

export async function createFixtureTag({rank, ...values} = {}) {
  return FixtureTag.create({label: values.label ?? nextName('tag'), rank});
}

export async function createFixtureRecord({tags = [], ...values} = {}) {
  const record = await FixtureRecord.create({
    name: values.name ?? toEmail(nextName('record')),
    secret: values.secret ?? null,
    disabledAt: values.disabledAt ?? null,
  });
  if (tags.length > 0) {
    await record.addTags(tags.map(tag => tag.id));
  }
  return record;
}

export async function createUserConfig({credentials = [], ...values} = {}) {
  const userConfig = await UserConfig.create({
    passwordHash: hashPassword(values.password ?? DEFAULT_USER_CONFIG_PASSWORD),
    languageCodes: values.languageCodes ?? DEFAULT_LANGUAGE_CODES,
    subtitleSourceSwitchStates: values.subtitleSourceSwitchStates ?? {},
    listImprovementSwitchStates: values.listImprovementSwitchStates ?? {},
    ...(values.subtitleLanguageLimit !== undefined && {
      subtitleLanguageLimit: values.subtitleLanguageLimit,
    }),
    ...(values.subtitleNotePlacements !== undefined && {
      subtitleNotePlacements: values.subtitleNotePlacements,
    }),
    ...(values.shouldKeepAssStyling !== undefined && {
      shouldKeepAssStyling: values.shouldKeepAssStyling,
    }),
    ...(values.isSubtitleSyncEnabled !== undefined && {
      isSubtitleSyncEnabled: values.isSubtitleSyncEnabled,
    }),
    ...(values.subtitleSyncLanguageLimit !== undefined && {
      subtitleSyncLanguageLimit: values.subtitleSyncLanguageLimit,
    }),
    ...(values.subtitleSyncHelperLanguage !== undefined && {
      subtitleSyncHelperLanguage: values.subtitleSyncHelperLanguage,
    }),
  });
  const userConfigCredentials = await Promise.all(
    credentials.map(
      (
        {subtitleSource, credentialKind, credentialSecret},
        credentialPosition,
      ) =>
        UserConfigCredential.create({
          userConfigId: userConfig.id,
          subtitleSource,
          credentialKind,
          credentialSecret: sealCredentialSecret({
            userConfigId: userConfig.id,
            subtitleSource,
            credentialSecret,
          }),
          credentialPosition,
        }),
    ),
  );
  return {userConfig, userConfigCredentials};
}

export function toUrlCode(name) {
  return crypto.createHash('sha256').update(name).digest('hex');
}

function toSubtitleValues(values) {
  const seenAt = new Date();
  return {
    urlCode: toUrlCode(nextName('subtitle')),
    subtitleSource: SubtitleSource.OPENSUBTITLES,
    siteFileId: nextName('site-file'),
    fileExtension: SubtitleFileExtension.SRT,
    siteLanguageCode: 'tur',
    releaseNames: [],
    siteMetadataUpdatedAt: seenAt,
    firstSeenAt: seenAt,
    ...values,
  };
}

export async function createSubtitle(values = {}) {
  return Subtitle.create(toSubtitleValues(values));
}

export async function createSubtitles(subtitleCount, values = {}) {
  return Subtitle.bulkCreate(
    Array.from({length: subtitleCount}, () => toSubtitleValues(values)),
  );
}

async function buildFixtureFileRow(fileText) {
  const {subtitleFileRow} = await buildSubtitleFileRow({
    subtitleId: null,
    fileBytes: Buffer.from(fileText),
    fileNameHint: 'subtitle.srt',
    fileOrigin: SubtitleFileOrigin.DIRECT,
    expectedLanguageCode: 'tur',
    fallbackFrameRate: null,
  });
  return subtitleFileRow;
}

export async function createSubtitleFile(
  subtitle,
  {fileText = TURKISH_SRT, ...values} = {},
) {
  return SubtitleFile.create({
    ...(await buildFixtureFileRow(fileText)),
    subtitleId: subtitle.id,
    ...values,
  });
}

export async function createSubtitleFiles(
  subtitles,
  {fileText = TURKISH_SRT, ...values} = {},
) {
  const subtitleFileRow = await buildFixtureFileRow(fileText);
  return SubtitleFile.bulkCreate(
    subtitles.map(({id}) => ({...subtitleFileRow, subtitleId: id, ...values})),
  );
}

export function createVideoCandidate(subtitle, values = {}) {
  const seenAt = new Date();
  return SubtitleVideoCandidate.create({
    videoId: nextName('tt'),
    subtitleId: subtitle.id,
    candidateFirstSeenAt: seenAt,
    candidateLastSeenAt: seenAt,
    ...values,
  });
}

export function createSubtitleLinks(subtitle) {
  const linkedAt = new Date();
  return Promise.all([
    SubtitleAlias.create({
      subtitleId: subtitle.id,
      aliasSource: SubtitleAliasSource.WYZIE,
      aliasSiteFileId: nextName('wyzie-site-file'),
    }),
    SubtitleHashMatch.create({
      subtitleId: subtitle.id,
      videoHash: '0123456789abcdef',
      matchSeenAt: linkedAt,
    }),
    SubtitleVideoBinding.create({
      subtitleId: subtitle.id,
      videoId: nextName('tt'),
      boundArchiveEntryPath: 'episode-1.srt',
      boundAt: linkedAt,
    }),
  ]);
}

export function createSubtitleSyncMap(
  candidateSubtitle,
  referenceSubtitle,
  values = {},
) {
  return SubtitleSyncMap.create({
    candidateSubtitleId: candidateSubtitle.id,
    referenceSubtitleId: referenceSubtitle.id,
    syncMethodVersion: SUBTITLE_SYNC_METHOD_VERSION,
    syncVerdict: SubtitleSyncVerdict.SYNCED,
    timingMap: {
      kind: TimingMapKind.SHIFT,
      rate: 1,
      pieces: [{startMs: 0, shiftMs: 2000}],
    },
    syncCoverage: 0.95,
    syncResidualP90Ms: 120,
    syncedAt: new Date(),
    ...values,
  });
}

export function createReferenceComparison(
  candidateSubtitle,
  referenceSubtitle,
) {
  return SubtitleReferenceComparison.create({
    candidateSubtitleId: candidateSubtitle.id,
    referenceSubtitleId: referenceSubtitle.id,
    isSameTimeFamily: false,
    matchedCueShare: 0.1,
    comparisonMethodVersion: 1,
    comparedAt: new Date(),
  });
}
