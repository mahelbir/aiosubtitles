import {getAddonInstallUrl} from '../addon-url.js';
import {SubtitleNotice} from './stremio-row-enums.js';

export const buildNoticeRow = ({
  baseUrl,
  userConfigId,
  installCode,
  subtitleNotice,
  languageCode,
  hiddenSubtitleCount,
}) => ({
  id: `notice-${subtitleNotice}`,
  url: `${getAddonInstallUrl({baseUrl, userConfigId, installCode})}/subtitle-notices/${subtitleNotice}.srt`,
  lang: languageCode,
  label: SubtitleNotice.label(subtitleNotice).replace(
    '{hiddenSubtitleCount}',
    String(hiddenSubtitleCount),
  ),
});
