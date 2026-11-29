import {sortBy} from 'es-toolkit';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {
  forEachAssDialogue,
  toAssTimeMs,
} from '../file-format/parse-subtitle.js';
import {formatAssTime} from '../file-format/render-subtitle.js';

export const SUBTITLE_SYNC_RATES = [
  1,
  24 / 23.976,
  23.976 / 24,
  25 / 24,
  24 / 25,
  25 / 23.976,
  23.976 / 25,
];

export const IDENTITY_TIMING_MAP = {
  kind: TimingMapKind.IDENTITY,
  rate: 1,
  pieces: [],
};

const LINE_TERMINATOR_PATTERN = /(\r\n|\r|\n)/;
const ASS_START_FIELD_NAME = 'start';
const ASS_END_FIELD_NAME = 'end';

const shiftMsAt = (pieces, startMs) =>
  (pieces.findLast(piece => piece.startMs <= startMs) ?? pieces[0])?.shiftMs ??
  0;

const moveCueTimes = ({startMs, endMs}, {rate, pieces}) => {
  const shiftMs = shiftMsAt(pieces, startMs);
  const movedEndMs = Math.round(endMs * rate + shiftMs);
  if (movedEndMs <= 0) {
    return null;
  }
  return {
    startMs: Math.max(0, Math.round(startMs * rate + shiftMs)),
    endMs: movedEndMs,
  };
};

export const applyTimingMap = (cues, timingMap) =>
  sortBy(
    cues.flatMap(cue => {
      const movedTimes = moveCueTimes(cue, timingMap);
      return movedTimes ? [{...cue, ...movedTimes}] : [];
    }),
    ['startMs', 'endMs'],
  );

const moveAssDialogue = ({eventValue, eventFieldNames}, timingMap) => {
  const fieldValues = eventValue.split(',');
  const startFieldIndex = eventFieldNames.indexOf(ASS_START_FIELD_NAME);
  const endFieldIndex = eventFieldNames.indexOf(ASS_END_FIELD_NAME);
  const startMs = toAssTimeMs(fieldValues[startFieldIndex]);
  const endMs = toAssTimeMs(fieldValues[endFieldIndex]);
  if (startMs === null || endMs === null) {
    return eventValue;
  }
  const movedTimes = moveCueTimes({startMs, endMs}, timingMap);
  if (!movedTimes) {
    return null;
  }
  fieldValues[startFieldIndex] = formatAssTime(movedTimes.startMs);
  fieldValues[endFieldIndex] = formatAssTime(movedTimes.endMs);
  return fieldValues.join(',');
};

export const applyTimingMapToAssText = (sourceText, timingMap) => {
  if (timingMap.kind === TimingMapKind.IDENTITY) {
    return sourceText;
  }
  const textParts = sourceText.split(LINE_TERMINATOR_PATTERN);
  const lines = textParts.filter((_, partIndex) => partIndex % 2 === 0);
  const movedLines = [...lines];
  forEachAssDialogue(lines, assDialogue => {
    const {eventValue, lineIndex} = assDialogue;
    const movedEventValue = moveAssDialogue(assDialogue, timingMap);
    const line = lines[lineIndex];
    movedLines[lineIndex] =
      movedEventValue === null
        ? null
        : line.slice(0, line.length - eventValue.length) + movedEventValue;
  });
  return movedLines
    .flatMap((line, lineIndex) =>
      line === null ? [] : [line, textParts[lineIndex * 2 + 1] ?? ''],
    )
    .join('');
};
