import {decodeSubtitleBytes} from '@repo/subtitle-core/file-format/decode-text.js';
import {joinSubtitleParts} from '@repo/subtitle-core/file-format/join-subtitle-parts.js';
import {parseSubtitleText} from '@repo/subtitle-core/file-format/parse-subtitle.js';
import {renderSrtText} from '@repo/subtitle-core/file-format/render-subtitle.js';

const JOINED_FILE_NAME_HINT = 'joined-parts.srt';

export function hasSiteParts({sitePartFileIds}) {
  return sitePartFileIds.length > 0;
}

export function joinSitePartEntries({
  partEntries,
  expectedLanguageCode,
  fallbackFrameRate,
}) {
  const partCueLists = partEntries.map(
    ({fileBytes, fileNameHint}) =>
      parseSubtitleText({
        text: decodeSubtitleBytes(fileBytes, {
          languageCodeHint: expectedLanguageCode,
        }).text,
        fileNameHint,
        fallbackFrameRate,
      }).cues,
  );
  if (partCueLists.some(partCues => partCues.length === 0)) {
    return null;
  }
  return {
    fileBytes: Buffer.from(renderSrtText(joinSubtitleParts(partCueLists))),
    fileNameHint: JOINED_FILE_NAME_HINT,
  };
}
