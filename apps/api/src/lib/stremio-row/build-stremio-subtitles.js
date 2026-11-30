import {countBy} from 'es-toolkit';
import {SubtitleSource} from '@repo/shared/constants/subtitle-source.js';
import {SubtitleFileExtension} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {SubtitleSyncState} from '../subtitle-sync/subtitle-sync-enums.js';
import {buildSubtitleId} from './build-subtitle-id.js';
import {
  buildSubtitleLabel,
  getPresentReleaseName,
} from './build-subtitle-label.js';
import {buildSubtitleSyncUrl, buildSubtitleUrl} from './build-subtitle-url.js';

const getIdParts = ({row, syncState}) => ({
  syncState,
  subtitleSourceName: SubtitleSource.label(row.subtitleSource),
  releaseName: row.releaseNames[0] ?? null,
  urlCode: row.urlCode,
});

const toStremioSubtitle = ({row, syncState, url, id}) => {
  const subtitleFileName = getPresentReleaseName(row.subtitleFileName);
  return {
    id,
    url,
    lang: row.languageCode,
    label: buildSubtitleLabel({
      syncState,
      confidenceWord: syncState === null ? row.confidenceWord : null,
      subtitleSourceName: SubtitleSource.label(row.subtitleSource),
      noteFlags: row,
      releaseName: subtitleFileName,
    }),
    ...(subtitleFileName === null ? {} : {subtitleFileName}),
  };
};

export const buildStremioSubtitles = ({
  rankedRows,
  baseUrl,
  userConfigId,
  installCode,
  videoId,
  shouldKeepAssStyling,
  syncReference = null,
  syncStates = new Map(),
}) => {
  const listedRows = rankedRows
    .map(row => {
      const syncState = row.isSyncSlot
        ? (syncStates.get(row.urlCode) ?? SubtitleSyncState.SYNCING)
        : null;
      const fileUrlParts = {
        baseUrl,
        userConfigId,
        installCode,
        videoId,
        urlCode: row.urlCode,
        fileExtension: shouldKeepAssStyling
          ? row.fileExtension
          : SubtitleFileExtension.SRT,
      };
      return {
        row,
        syncState,
        url:
          syncState === null
            ? buildSubtitleUrl(fileUrlParts)
            : buildSubtitleSyncUrl({
                ...fileUrlParts,
                referenceUrlCode: syncReference.urlCode,
              }),
        shortId: buildSubtitleId(getIdParts({row, syncState})),
      };
    })
    .filter(({url}) => url !== null);
  const shortIdCounts = countBy(listedRows, ({shortId}) => shortId);
  return listedRows.map(({row, syncState, url, shortId}) =>
    toStremioSubtitle({
      row,
      syncState,
      url,
      id:
        shortIdCounts[shortId] > 1
          ? buildSubtitleId({
              ...getIdParts({row, syncState}),
              isFullUrlCode: true,
            })
          : shortId,
    }),
  );
};
