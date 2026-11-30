import {buildFileFacts} from '@repo/subtitle-core/file-format/file-facts.js';
import {joinSubtitleParts} from '@repo/subtitle-core/file-format/join-subtitle-parts.js';
import {renderSrtText} from '@repo/subtitle-core/file-format/render-subtitle.js';
import {isServableSubtitleFile} from './store-subtitle-file.js';

const JOINED_FILE_NAME_HINT = 'joined-parts.srt';

export function hasSiteParts({sitePartFileIds}) {
  return sitePartFileIds.length > 0;
}

export function joinSitePartEntries({
  partEntries,
  expectedLanguageCode,
  fallbackFrameRate,
}) {
  const partFiles = partEntries.map(({fileBytes, fileNameHint}) =>
    buildFileFacts({
      bytes: fileBytes,
      fileNameHint,
      expectedLanguageCode,
      fallbackFrameRate,
    }),
  );
  if (!partFiles.every(({fileFacts}) => isServableSubtitleFile(fileFacts))) {
    return null;
  }
  return {
    fileBytes: Buffer.from(
      renderSrtText(
        joinSubtitleParts(
          partFiles.map(({parsedSubtitle}) => parsedSubtitle.cues),
        ),
      ),
    ),
    fileNameHint: JOINED_FILE_NAME_HINT,
  };
}
