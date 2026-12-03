import {orderBy} from 'es-toolkit';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {isListImprovementOn} from '@repo/shared/lib/list-improvement-switch.js';
import {
  ScoringSignal,
  SignalState,
} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {extractCandidateSignals} from '@repo/subtitle-core/scoring/extract-signals.js';
import {config} from '../../config/index.js';
import {isListImprovementAllowed} from '../subtitle-source-credentials.js';
import {downloadSubtitleFile} from '../subtitle-store/download-subtitle-file.js';
import {hasFreeDownloadPath} from '../subtitle-store/read-video-candidates.js';
import {scoreVideoCandidate} from '../subtitle-store/score-video-candidate.js';

export function orderByNameScore({candidates, videoContext}) {
  const scoredCandidates = candidates.flatMap(candidate => {
    const {totalScore, hardRejectReason} = scoreVideoCandidate({
      candidate,
      videoContext,
    });
    return hardRejectReason === null
      ? [
          {
            candidate,
            totalScore,
            hasCueShapeMatch:
              extractCandidateSignals({candidate, video: videoContext})[
                ScoringSignal.CUE_SHAPE
              ].signalState === SignalState.MATCH,
          },
        ]
      : [];
  });
  return orderBy(
    scoredCandidates,
    ['totalScore', 'hasCueShapeMatch'],
    ['desc', 'desc'],
  ).map(({candidate}) => candidate);
}

export function isBackgroundDownloadAllowed({
  client,
  cachedUserConfig,
  candidate,
}) {
  const canDownloadQuotaCostly =
    candidate.isQuotaCostly !== true ||
    client.canUseSharedCredential === true ||
    isListImprovementOn({
      listImprovementSwitchStates: cachedUserConfig.listImprovementSwitchStates,
      subtitleSource: client.subtitleSource,
    });
  return (
    canDownloadQuotaCostly && canClientDownloadInBackground({client, candidate})
  );
}

export function isBackgroundSyncDownloadAllowed({
  client,
  cachedUserConfig,
  candidate,
}) {
  return (
    Boolean(client) &&
    (client.subtitleSource !== SubtitleSource.OPENSUBTITLES ||
      hasFreeDownloadPath(candidate)) &&
    isListImprovementAllowed({
      cachedUserConfig,
      subtitleSource: client.subtitleSource,
    }) &&
    isBackgroundDownloadAllowed({client, cachedUserConfig, candidate})
  );
}

export function canClientDownloadInBackground({client, candidate}) {
  return client?.canDownloadInBackground?.(candidate) ?? true;
}

export function isCandidateStored({fileFacts}) {
  return fileFacts !== null;
}

export function limitPerLanguage(orderedCandidates, storedCandidates = []) {
  const languageCounts = new Map();
  for (const {languageCode} of storedCandidates) {
    languageCounts.set(
      languageCode,
      (languageCounts.get(languageCode) ?? 0) + 1,
    );
  }
  return orderedCandidates.filter(({languageCode}) => {
    const languageCount = languageCounts.get(languageCode) ?? 0;
    languageCounts.set(languageCode, languageCount + 1);
    return languageCount < config.subtitleBackgroundCandidateMax;
  });
}

export function downloadCandidate({
  candidate,
  videoContext,
  cachedUserConfig,
  subtitleSourceRegistry,
  canSpendCredential,
}) {
  return downloadSubtitleFile({
    subtitle: toDownloadSubtitle(candidate),
    videoContext,
    cachedUserConfig,
    isBackground: true,
    subtitleSourceRegistry,
    canSpendCredential,
  });
}

export function isDownloadStored(subtitleDownload) {
  return !subtitleDownload.subtitleMessage && !subtitleDownload.isBudgetRefused;
}

function toDownloadSubtitle(candidate) {
  return {
    id: candidate.subtitleId,
    urlCode: candidate.urlCode,
    subtitleSource: candidate.subtitleSource,
    siteFileId: candidate.siteFileId,
    archiveEntryPath: candidate.archiveEntryPath,
    fileExtension: candidate.fileExtension,
    siteLanguageCode: candidate.languageCode,
    siteFps: candidate.siteFps,
    siteFileUrl: candidate.siteFileUrl,
    isSitePack: candidate.isSitePack,
    sitePartFileIds: candidate.sitePartFileIds,
  };
}
