import {
  ASS_FILE_FORMATS,
  SubtitleFileExtension,
} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {
  formatAssTime,
  renderSubtitleFile,
} from '@repo/subtitle-core/file-format/render-subtitle.js';
import {
  applyTimingMap,
  applyTimingMapToAssText,
} from '@repo/subtitle-core/sync/timing-map.js';
import {SubtitleSyncVerdict} from './subtitle-sync-enums.js';

export const SUBTITLE_SYNC_NOTICE_TEXT =
  'This subtitle could not be synced to your video.';

const SUBTITLE_SYNC_NOTICE_CUE = Object.freeze({
  startMs: 0,
  endMs: 4000,
  text: SUBTITLE_SYNC_NOTICE_TEXT,
});

const ASS_EVENTS_HEADER = '[events]';
const ASS_SECTION_PATTERN = /^\s*\[[^\]]+\]\s*$/;
const ASS_FORMAT_PATTERN = /^\s*format\s*:(.*)$/i;
const ASS_STYLE_PATTERN = /^\s*style\s*:\s*([^,]*)/i;
const ASS_LINE_BREAK_PATTERN = /\r\n|\r|\n/;
const ASS_DEFAULT_STYLE_NAME = 'Default';
const ASS_DEFAULT_EVENT_FIELD_NAMES = [
  'Layer',
  'Start',
  'End',
  'Style',
  'Name',
  'MarginL',
  'MarginR',
  'MarginV',
  'Effect',
  'Text',
];

export function renderSyncedSubtitleFile({
  parsedSubtitle,
  fileExtension,
  syncMap,
}) {
  const isSourceTextServed =
    fileExtension === SubtitleFileExtension.ASS &&
    ASS_FILE_FORMATS.has(parsedSubtitle.subtitleFileFormat);
  const servedSubtitle =
    syncMap.syncVerdict === SubtitleSyncVerdict.SYNCED
      ? retimeSubtitle(parsedSubtitle, syncMap.timingMap, isSourceTextServed)
      : addSyncNotice(parsedSubtitle, isSourceTextServed);
  return renderSubtitleFile({parsedSubtitle: servedSubtitle, fileExtension});
}

function retimeSubtitle(parsedSubtitle, timingMap, isSourceTextServed) {
  return {
    ...parsedSubtitle,
    cues: applyTimingMap(parsedSubtitle.cues, timingMap),
    sourceText: isSourceTextServed
      ? applyTimingMapToAssText(parsedSubtitle.sourceText, timingMap)
      : parsedSubtitle.sourceText,
  };
}

function addSyncNotice(parsedSubtitle, isSourceTextServed) {
  return {
    ...parsedSubtitle,
    cues: [SUBTITLE_SYNC_NOTICE_CUE, ...parsedSubtitle.cues],
    sourceText: isSourceTextServed
      ? insertAssNotice(parsedSubtitle.sourceText)
      : parsedSubtitle.sourceText,
  };
}

function insertAssNotice(sourceText) {
  const lineBreak = ASS_LINE_BREAK_PATTERN.exec(sourceText)?.[0] ?? '\n';
  const lines = sourceText.split(ASS_LINE_BREAK_PATTERN);
  const styleName =
    lines.map(line => ASS_STYLE_PATTERN.exec(line)?.[1].trim()).find(Boolean) ??
    ASS_DEFAULT_STYLE_NAME;
  const eventsIndex = lines.findIndex(
    line => line.trim().toLowerCase() === ASS_EVENTS_HEADER,
  );
  if (eventsIndex === -1) {
    return [
      sourceText,
      '[Events]',
      toAssFormatLine(ASS_DEFAULT_EVENT_FIELD_NAMES),
      toAssNoticeLine(ASS_DEFAULT_EVENT_FIELD_NAMES, styleName),
      '',
    ].join(lineBreak);
  }
  const formatIndex = findEventFormatIndex(lines, eventsIndex);
  const fieldNames =
    formatIndex === -1
      ? ASS_DEFAULT_EVENT_FIELD_NAMES
      : ASS_FORMAT_PATTERN.exec(lines[formatIndex])[1]
          .split(',')
          .map(fieldName => fieldName.trim());
  const insertedLines =
    formatIndex === -1
      ? [toAssFormatLine(fieldNames), toAssNoticeLine(fieldNames, styleName)]
      : [toAssNoticeLine(fieldNames, styleName)];
  const insertIndex = (formatIndex === -1 ? eventsIndex : formatIndex) + 1;
  return lines.toSpliced(insertIndex, 0, ...insertedLines).join(lineBreak);
}

function findEventFormatIndex(lines, eventsIndex) {
  for (
    let lineIndex = eventsIndex + 1;
    lineIndex < lines.length;
    lineIndex += 1
  ) {
    if (ASS_SECTION_PATTERN.test(lines[lineIndex])) {
      return -1;
    }
    if (ASS_FORMAT_PATTERN.test(lines[lineIndex])) {
      return lineIndex;
    }
  }
  return -1;
}

function toAssFormatLine(fieldNames) {
  return `Format: ${fieldNames.join(', ')}`;
}

function toAssNoticeLine(fieldNames, styleName) {
  const noticeFieldValues = {
    layer: '0',
    marked: 'Marked=0',
    start: formatAssTime(SUBTITLE_SYNC_NOTICE_CUE.startMs),
    end: formatAssTime(SUBTITLE_SYNC_NOTICE_CUE.endMs),
    style: styleName,
    marginl: '0',
    marginr: '0',
    marginv: '0',
    text: SUBTITLE_SYNC_NOTICE_CUE.text,
  };
  return `Dialogue: ${fieldNames
    .map(fieldName => noticeFieldValues[fieldName.toLowerCase()] ?? '')
    .join(',')}`;
}
