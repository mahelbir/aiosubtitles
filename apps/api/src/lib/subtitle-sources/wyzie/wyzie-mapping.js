import {compact, isNil, uniq} from 'es-toolkit';
import {StatusCodes} from 'http-status-codes';
import {CredentialStatus} from '@repo/shared/constants/credential.js';
import {SubtitleLanguage} from '@repo/shared/constants/subtitle-language.js';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {VideoType} from '@repo/shared/constants/video-type.js';
import {toSubtitleLanguageCode} from '@repo/shared/lib/subtitle-language.js';
import {dropCues} from '@repo/subtitle-core/file-format/drop-cues.js';
import {normalizeCueText} from '@repo/subtitle-core/file-format/normalize-cue-text.js';
import {fromSiteLanguageCode} from '../site-language-codes.js';
import {
  toHitFileExtension,
  toHitReleaseNames,
  toHitSiteFileId,
  toNullableBoolean,
  toSiteCount,
  VIDEO_HASH_PATTERN,
} from '../subtitle-source-contract.js';
import {
  SourceCredentialError,
  SourceRateLimitError,
  SourceUnavailableError,
} from '../subtitle-source-errors.js';
import {
  isSubtitleSourceFileUrl,
  readSubtitleSourceFileName,
  SUBTITLE_SOURCE_RETRY_AFTER_DEFAULT,
  parseSiteFileUrl,
  readSubtitleSourceErrorBody,
  requireSubtitleSourceList,
  toSubtitleSourceStatusError,
} from '../subtitle-source-request.js';
import {
  VideoIdKind,
  parseStremioVideoId,
} from '../../video-catalog/parse-video-id.js';

const WYZIE_API_URL = 'https://sub.wyzie.io';
const WYZIE_API_HOSTNAME = new URL(WYZIE_API_URL).hostname;
const SEARCH_PATH = '/search';
const SOURCES_PATH = '/sources';
const USAGE_PATH = '/usage';
const DEFAULT_CODENAMES = ['charlie', 'xray'];
const HEBREW_CODENAME = 'oscar';
const EXCLUDED_CODENAMES = new Set(['quebec']);
const TRANSLATION_CODENAME = 'ai';
const TRANSLATION_PATH = '/translate';
const TRANSLATION_DOWNLOAD_TIMEOUT = 90000;
const RECIPE_PARAM_NAMES = [
  'id',
  'kitsu',
  'season',
  'episode',
  'language',
  'source',
];
const SITE_FILE_ID_SEPARATOR = ':';
const FILE_PATH_PREFIX = '/c/';
const MACHINE_TRANSLATED_FLAG = 'machine_translated';
const HASH_MATCH_REASON = 'hash';
const REFUSAL_STATUSES = [StatusCodes.PAYMENT_REQUIRED, StatusCodes.FORBIDDEN];
const FREE_PLAN_PATTERN = /free plan/i;
const KEY_ON_HOLD_PATTERN = /on hold/i;
const WYZIE_LANGUAGE_CODES = new Map([
  [SubtitleLanguage.POB, 'pt-br'],
  [SubtitleLanguage.SPL, 'ea'],
]);
const UPSELL_CUE_END_MS = 6000;
const UPSELL_TEXT_PATTERN = /you['’]re on the free plan/i;

function toWyzieLanguageCode(languageCode) {
  if (WYZIE_LANGUAGE_CODES.has(languageCode)) {
    return WYZIE_LANGUAGE_CODES.get(languageCode);
  }
  const iso6391 = SubtitleLanguage.raw(languageCode)?.iso6391;
  return iso6391 && toSubtitleLanguageCode(iso6391) === languageCode
    ? iso6391
    : null;
}

function toWyzieLanguageCodes(languageCodes) {
  return uniq(compact(languageCodes.map(toWyzieLanguageCode)));
}

function toSearchTarget({
  videoId,
  videoType,
  imdbId,
  kitsuId,
  catalogSeason,
  catalogEpisode,
  kitsuEpisode,
}) {
  if (
    !isNil(kitsuId) &&
    parseStremioVideoId(videoId).videoIdKind !== VideoIdKind.IMDB
  ) {
    return {
      kitsu: kitsuId,
      ...(isNil(kitsuEpisode) ? {} : {episode: String(kitsuEpisode)}),
    };
  }
  if (!imdbId) {
    return null;
  }
  if (videoType === VideoType.MOVIE) {
    return {id: imdbId};
  }
  if (!Number.isInteger(catalogSeason) || !Number.isInteger(catalogEpisode)) {
    return null;
  }
  return {
    id: imdbId,
    season: String(catalogSeason),
    episode: String(catalogEpisode),
  };
}

function toSiteUrl(sitePath, searchParams) {
  const siteUrl = new URL(sitePath, WYZIE_API_URL);
  siteUrl.search = new URLSearchParams(searchParams).toString();
  return siteUrl.href;
}

function buildRequest(siteUrl, credential, requestOptions = {}) {
  return {
    subtitleSource: SubtitleSource.WYZIE,
    url: siteUrl,
    method: 'GET',
    headers: {},
    responseType: 'json',
    acceptedStatuses: REFUSAL_STATUSES,
    credentialId: credential?.credentialId ?? null,
    ...requestOptions,
  };
}

function toUnavailableError(causeMessage) {
  return new SourceUnavailableError({
    subtitleSource: SubtitleSource.WYZIE,
    cause: new Error(causeMessage),
  });
}

function readRefusalMessage(response) {
  const message = readSubtitleSourceErrorBody(response).bodyJson?.message;
  return typeof message === 'string' ? message : '';
}

function isUnreadableRefusal(response) {
  return (
    response.status === StatusCodes.FORBIDDEN &&
    readRefusalMessage(response) === ''
  );
}

function isRefusal({status}) {
  return REFUSAL_STATUSES.includes(status);
}

function isFreePlanRefusal(response) {
  return (
    response.status === StatusCodes.FORBIDDEN &&
    FREE_PLAN_PATTERN.test(readRefusalMessage(response))
  );
}

function isLimitRefusal(response) {
  return (
    response.status === StatusCodes.PAYMENT_REQUIRED ||
    KEY_ON_HOLD_PATTERN.test(readRefusalMessage(response))
  );
}

function toRefusalError(response, credential) {
  if (isFreePlanRefusal(response)) {
    return toUnavailableError('Source outside the key plan.');
  }
  if (isLimitRefusal(response)) {
    return new SourceRateLimitError({
      subtitleSource: SubtitleSource.WYZIE,
      retryAfterMs: SUBTITLE_SOURCE_RETRY_AFTER_DEFAULT,
      credentialId: credential?.credentialId ?? null,
    });
  }
  if (isUnreadableRefusal(response)) {
    return toUnavailableError('Refusal without a Wyzie error body.');
  }
  return new SourceCredentialError({
    subtitleSource: SubtitleSource.WYZIE,
    credentialId: credential?.credentialId ?? null,
  });
}

function listSearchCodenames(searchQuery, availableCodenames) {
  const codenames = [
    ...DEFAULT_CODENAMES,
    ...(searchQuery.languageCodes.includes(SubtitleLanguage.HEB)
      ? [HEBREW_CODENAME]
      : []),
  ];
  return availableCodenames === null
    ? codenames
    : codenames.filter(codename => availableCodenames.includes(codename));
}

function buildSearchRequest(searchQuery, credential, codenames) {
  const searchTarget = toSearchTarget(searchQuery);
  const wyzieLanguageCodes = toWyzieLanguageCodes(searchQuery.languageCodes);
  if (
    !credential ||
    codenames.length === 0 ||
    searchTarget === null ||
    wyzieLanguageCodes.length === 0
  ) {
    return null;
  }
  return buildRequest(
    toSiteUrl(SEARCH_PATH, {
      ...searchTarget,
      language: wyzieLanguageCodes.join(','),
      source: codenames.join(','),
      key: credential.apiKey,
      ...(VIDEO_HASH_PATTERN.test(searchQuery.videoHash ?? '')
        ? {hash: searchQuery.videoHash}
        : {}),
    }),
    credential,
  );
}

function toSiteFileId(siteSubtitle) {
  const siteId = toHitSiteFileId(siteSubtitle?.id);
  return siteId === null
    ? null
    : toHitSiteFileId(
        `${siteSubtitle.source}${SITE_FILE_ID_SEPARATOR}${siteId}`,
      );
}

function isTranslationRow(siteSubtitle) {
  return (
    siteSubtitle?.ai === true || siteSubtitle?.source === TRANSLATION_CODENAME
  );
}

function isAskedRow(siteSubtitle, codenames) {
  return (
    !isTranslationRow(siteSubtitle) &&
    typeof siteSubtitle?.source === 'string' &&
    codenames.includes(siteSubtitle.source) &&
    !EXCLUDED_CODENAMES.has(siteSubtitle.source)
  );
}

function toTranslationSiteFileId(
  {id, kitsu, season, episode},
  wyzieLanguageCode,
) {
  return toHitSiteFileId(
    compact([
      TRANSLATION_CODENAME,
      ...(isNil(kitsu) ? [id] : ['kitsu', kitsu]),
      season,
      episode,
      wyzieLanguageCode,
    ]).join(SITE_FILE_ID_SEPARATOR),
  );
}

function isTranslationSiteFileId(siteFileId) {
  return siteFileId.startsWith(
    `${TRANSLATION_CODENAME}${SITE_FILE_ID_SEPARATOR}`,
  );
}

function toRecipeCodename(siteSubtitle, codenames) {
  return isTranslationRow(siteSubtitle) &&
    !codenames.includes(siteSubtitle.source)
    ? codenames[0]
    : siteSubtitle.source;
}

function toReleaseNames({releases, release, fileName}) {
  return toHitReleaseNames(
    [...(Array.isArray(releases) ? releases : []), release, fileName].filter(
      releaseName => typeof releaseName === 'string',
    ),
  );
}

function hasHashMatch(siteSubtitle, videoHash) {
  return (
    VIDEO_HASH_PATTERN.test(videoHash ?? '') &&
    Array.isArray(siteSubtitle.match?.reasons) &&
    siteSubtitle.match.reasons.includes(HASH_MATCH_REASON)
  );
}

function buildRecipeUrl(searchTarget, wyzieLanguageCode, codename) {
  return toSiteUrl(SEARCH_PATH, {
    ...searchTarget,
    language: wyzieLanguageCode,
    source: codename,
  });
}

function hasMachineTranslatedFlag({quality}) {
  return (
    Array.isArray(quality?.flags) &&
    quality.flags.includes(MACHINE_TRANSLATED_FLAG)
  );
}

function toSearchHit(siteSubtitle, {searchQuery, searchTarget, codenames}) {
  const languageCode = fromSiteLanguageCode(siteSubtitle.language);
  const wyzieLanguageCode = languageCode && toWyzieLanguageCode(languageCode);
  const isTranslation = isTranslationRow(siteSubtitle);
  const siteFileId =
    isTranslation && wyzieLanguageCode
      ? toTranslationSiteFileId(searchTarget, wyzieLanguageCode)
      : toSiteFileId(siteSubtitle);
  if (siteFileId === null || !wyzieLanguageCode) {
    return null;
  }
  return {
    subtitleSource: SubtitleSource.WYZIE,
    siteFileId,
    languageCode,
    releaseNames: toReleaseNames(siteSubtitle),
    fileExtension: toHitFileExtension(siteSubtitle.format),
    isSitePack: false,
    isHearingImpaired: toNullableBoolean(siteSubtitle.isHearingImpaired),
    isForced: null,
    isMachineTranslated:
      isTranslation || hasMachineTranslatedFlag(siteSubtitle),
    isUploaderTrusted: null,
    isQuotaCostly: true,
    siteDownloadCount: toSiteCount(siteSubtitle.downloadCount),
    siteFps: null,
    siteFileUrl: buildRecipeUrl(
      searchTarget,
      wyzieLanguageCode,
      toRecipeCodename(siteSubtitle, codenames),
    ),
    siteCueCount: null,
    siteDurationMs: null,
    hashMatchVideoHashes: hasHashMatch(siteSubtitle, searchQuery.videoHash)
      ? [searchQuery.videoHash]
      : [],
    subtitleAliases: [],
  };
}

function toSearchHits(response, {searchQuery, credential, codenames}) {
  if (
    response.status === StatusCodes.NOT_FOUND ||
    isFreePlanRefusal(response)
  ) {
    return [];
  }
  if (isRefusal(response)) {
    throw toRefusalError(response, credential);
  }
  const searchTarget = toSearchTarget(searchQuery);
  const siteSubtitles = requireSubtitleSourceList(response.body, {
    subtitleSource: SubtitleSource.WYZIE,
  });
  if (searchTarget === null) {
    return [];
  }
  return compact(
    siteSubtitles
      .filter(
        siteSubtitle =>
          isTranslationRow(siteSubtitle) || isAskedRow(siteSubtitle, codenames),
      )
      .map(siteSubtitle =>
        toSearchHit(siteSubtitle, {searchQuery, searchTarget, codenames}),
      ),
  );
}

function readRecipeParams(siteFileUrl) {
  if (typeof siteFileUrl !== 'string' || !URL.canParse(siteFileUrl)) {
    return null;
  }
  const recipeUrl = new URL(siteFileUrl);
  if (
    recipeUrl.origin !== WYZIE_API_URL ||
    recipeUrl.pathname !== SEARCH_PATH
  ) {
    return null;
  }
  return Object.fromEntries(
    RECIPE_PARAM_NAMES.filter(paramName =>
      recipeUrl.searchParams.has(paramName),
    ).map(paramName => [paramName, recipeUrl.searchParams.get(paramName)]),
  );
}

function buildDownloadSearchRequest({siteFileUrl}, credential) {
  const recipeParams = readRecipeParams(siteFileUrl);
  if (recipeParams === null || !credential) {
    throw toUnavailableError('No Wyzie search recipe.');
  }
  return buildRequest(
    toSiteUrl(SEARCH_PATH, {...recipeParams, key: credential.apiKey}),
    credential,
  );
}

function readRecipeLanguageCode({siteFileUrl}) {
  return fromSiteLanguageCode(readRecipeParams(siteFileUrl)?.language);
}

function parseWyzieUrl(siteUrl, pathPrefix) {
  return isSubtitleSourceFileUrl(siteUrl)
    ? parseSiteFileUrl(siteUrl, {
        isSiteHostname: hostname => hostname === WYZIE_API_HOSTNAME,
        pathPrefix,
      })
    : null;
}

function isWyzieFileUrl(siteUrl) {
  return parseWyzieUrl(siteUrl, FILE_PATH_PREFIX) !== null;
}

function isWyzieTranslationUrl(siteUrl) {
  return (
    parseWyzieUrl(siteUrl, TRANSLATION_PATH)?.pathname === TRANSLATION_PATH
  );
}

function findFileUrl(siteSubtitles, {siteFileId}) {
  const [codename] = siteFileId.split(SITE_FILE_ID_SEPARATOR);
  const siteSubtitle = siteSubtitles.find(
    candidate =>
      isAskedRow(candidate, [codename]) &&
      toSiteFileId(candidate) === siteFileId,
  );
  return isWyzieFileUrl(siteSubtitle?.url) ? siteSubtitle.url : null;
}

function findTranslationUrl(siteSubtitles, subtitleRef) {
  const recipeLanguageCode = readRecipeLanguageCode(subtitleRef);
  const siteSubtitle = siteSubtitles.find(
    candidate =>
      isTranslationRow(candidate) &&
      fromSiteLanguageCode(candidate.language) === recipeLanguageCode,
  );
  return isWyzieTranslationUrl(siteSubtitle?.url) ? siteSubtitle.url : null;
}

function findDownloadUrl(response, subtitleRef, {credential}) {
  if (isRefusal(response) && !isFreePlanRefusal(response)) {
    throw toRefusalError(response, credential);
  }
  const siteSubtitles = Array.isArray(response.body) ? response.body : [];
  const downloadUrl = isTranslationSiteFileId(subtitleRef.siteFileId)
    ? findTranslationUrl(siteSubtitles, subtitleRef)
    : findFileUrl(siteSubtitles, subtitleRef);
  if (downloadUrl === null) {
    throw toUnavailableError('Row missing from the Wyzie re-search.');
  }
  return downloadUrl;
}

function buildDownloadRequest(downloadUrl, credential) {
  return buildRequest(downloadUrl, credential, {
    responseType: 'bytes',
    ...(isWyzieTranslationUrl(downloadUrl)
      ? {timeoutMs: TRANSLATION_DOWNLOAD_TIMEOUT}
      : {}),
  });
}

function canDownloadInBackground({siteFileId}) {
  return !isTranslationSiteFileId(siteFileId);
}

function toFileLinkError(error) {
  return error instanceof SourceCredentialError
    ? toUnavailableError('Wyzie refused the file link.')
    : error;
}

function isUpsellCue({startMs, text}) {
  return (
    startMs < UPSELL_CUE_END_MS &&
    UPSELL_TEXT_PATTERN.test(normalizeCueText(text))
  );
}

function dropUpsellCues(fileBytes, {languageCodeHint = null} = {}) {
  return dropCues({
    bytes: fileBytes,
    isCueDropped: isUpsellCue,
    languageCodeHint,
  });
}

function toDownload(response, credential, {languageCode = null} = {}) {
  if (isRefusal(response)) {
    throw toRefusalError(response, credential);
  }
  if (response.status === StatusCodes.NOT_FOUND) {
    throw toSubtitleSourceStatusError(response, {
      subtitleSource: SubtitleSource.WYZIE,
    });
  }
  return {
    fileBytes: dropUpsellCues(response.body, {languageCodeHint: languageCode}),
    fileNameHint: readSubtitleSourceFileName(response.headers),
    extractedEntryPath: null,
  };
}

function buildCredentialCheckRequest(credential) {
  return buildRequest(
    toSiteUrl(SOURCES_PATH, {key: credential.apiKey}),
    credential,
  );
}

function toKeyScope({body}) {
  const isKeyValid = body?.key?.valid;
  if (typeof isKeyValid !== 'boolean') {
    return {isKeyValid: null, availableCodenames: null};
  }
  return {
    isKeyValid,
    availableCodenames: Array.isArray(body.available)
      ? body.available.filter(codename => typeof codename === 'string')
      : null,
  };
}

function toCredentialCheck(response, credential) {
  if (isRefusal(response)) {
    throw toRefusalError(response, credential);
  }
  const {isKeyValid} = toKeyScope(response);
  if (isKeyValid === null) {
    throw toUnavailableError('Wyzie could not verify the key.');
  }
  return {
    credentialStatus: isKeyValid
      ? CredentialStatus.VALID
      : CredentialStatus.INVALID,
    quotaRemainingCount: null,
    quotaAllowedCount: null,
    quotaResetAt: null,
  };
}

function buildQuotaRequest(credential) {
  return buildRequest(
    toSiteUrl(USAGE_PATH, {key: credential.apiKey}),
    credential,
  );
}

function toQuotaResetAt(resetAtSeconds) {
  return Number.isFinite(resetAtSeconds)
    ? new Date(resetAtSeconds * 1000).toISOString()
    : null;
}

function toRefusalStatus(response) {
  if (isFreePlanRefusal(response) || isUnreadableRefusal(response)) {
    throw toRefusalError(response, null);
  }
  return isLimitRefusal(response)
    ? CredentialStatus.LIMITED
    : CredentialStatus.INVALID;
}

function toQuota(response) {
  if (isRefusal(response)) {
    return {
      credentialStatus: toRefusalStatus(response),
      quotaRemainingCount: null,
      quotaAllowedCount: null,
      quotaResetAt: null,
    };
  }
  const usage = response.body ?? {};
  return {
    credentialStatus:
      usage.held === true ? CredentialStatus.LIMITED : CredentialStatus.VALID,
    quotaRemainingCount: toSiteCount(usage.balance),
    quotaAllowedCount: toSiteCount(usage.daily_limit),
    quotaResetAt: toQuotaResetAt(usage.reset_at),
  };
}

export const wyzieMapping = {
  listSearchCodenames,
  buildSearchRequest,
  toSearchHits,
  buildDownloadSearchRequest,
  readRecipeLanguageCode,
  findDownloadUrl,
  buildDownloadRequest,
  canDownloadInBackground,
  toFileLinkError,
  dropUpsellCues,
  toDownload,
  buildCredentialCheckRequest,
  toKeyScope,
  toCredentialCheck,
  buildQuotaRequest,
  toQuota,
};
