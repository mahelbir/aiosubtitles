import {sortBy} from 'es-toolkit';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {
  forEachAssDialogue,
  readAssEventTimes,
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

const toTimingMapPieces = pieces => {
  const timingMapPieces = [];
  for (const [pieceIndex, {startMs, shiftMs}] of pieces.entries()) {
    const piece = {
      startMs: pieceIndex === 0 ? 0 : startMs,
      shiftMs: Math.round(shiftMs) || 0,
    };
    while (timingMapPieces.at(-1)?.startMs >= piece.startMs) {
      timingMapPieces.pop();
    }
    if (timingMapPieces.at(-1)?.shiftMs !== piece.shiftMs) {
      timingMapPieces.push(piece);
    }
  }
  return timingMapPieces;
};

export const toTimingMap = ({rate, pieces}) => {
  const timingMapPieces = toTimingMapPieces(pieces);
  if (timingMapPieces.length > 1) {
    return {kind: TimingMapKind.PIECES, rate, pieces: timingMapPieces};
  }
  const [{shiftMs} = {shiftMs: 0}] = timingMapPieces;
  if (rate !== 1) {
    return {kind: TimingMapKind.RATIO, rate, pieces: [{startMs: 0, shiftMs}]};
  }
  return shiftMs === 0
    ? IDENTITY_TIMING_MAP
    : {kind: TimingMapKind.SHIFT, rate, pieces: timingMapPieces};
};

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
  const assEventTimes = readAssEventTimes(eventValue, eventFieldNames);
  if (!assEventTimes) {
    return eventValue;
  }
  const {fieldValues, startFieldIndex, endFieldIndex, startMs, endMs} =
    assEventTimes;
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
