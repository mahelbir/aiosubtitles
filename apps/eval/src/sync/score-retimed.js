import {sortBy} from 'es-toolkit';
import {alignCueGroups} from '@repo/subtitle-core/sync/cue-groups.js';
import {median, quantile} from '@repo/subtitle-core/sync/cue-stats.js';
import {selectDialogueCues} from '@repo/subtitle-core/sync/dialogue-cues.js';
import {countMatching, divideOrNull} from '../metrics/metric-math.js';

export const SYNC_LINE_BOUNDS_MS = Object.freeze({
  strict: 150,
  primary: 350,
  over: 1000,
});

const WRONG_RULE = Object.freeze({
  lineShare: 0.05,
  regionMs: 300_000,
  regionLineCount: 10,
  regionMedianMs: 500,
});
const BAND_LINES = 28;
export const P90_SHARE = 0.9;

export const toTruthCues = truthPairs =>
  truthPairs.map(([startMs, endMs]) => ({startMs, endMs, text: ''}));

const toPairLines = ({candidate, reference}) => {
  const isOneToOne = candidate.length === reference.length;
  return candidate.map((cue, index) => {
    const truthCue = reference[Math.min(index, reference.length - 1)];
    return {
      truthStartMs: truthCue.startMs,
      errorMs: isOneToOne
        ? cue.startMs - truthCue.startMs
        : candidate[0].startMs - reference[0].startMs,
    };
  });
};

export const matchRetimedLines = (retimedCues, truthCues) => {
  const {pairs} = alignCueGroups(
    selectDialogueCues(retimedCues, {hasText: true}),
    selectDialogueCues(truthCues, {hasText: false}),
    {bandLines: BAND_LINES},
  );
  return pairs.flatMap(toPairLines);
};

const toLineErrors = matches => matches.map(({errorMs}) => Math.abs(errorMs));

const shareOf = (lineErrors, isCounted) =>
  divideOrNull(countMatching(lineErrors, isCounted), lineErrors.length);

const hasWrongRegion = matches => {
  const orderedMatches = sortBy(matches, ['truthStartMs']);
  let endIndex = 0;
  for (
    let startIndex = 0;
    startIndex < orderedMatches.length;
    startIndex += 1
  ) {
    endIndex = Math.max(endIndex, startIndex);
    const regionEndMs =
      orderedMatches[startIndex].truthStartMs + WRONG_RULE.regionMs;
    while (
      endIndex < orderedMatches.length &&
      orderedMatches[endIndex].truthStartMs < regionEndMs
    ) {
      endIndex += 1;
    }
    const region = orderedMatches.slice(startIndex, endIndex);
    if (
      region.length >= WRONG_RULE.regionLineCount &&
      median(toLineErrors(region)) > WRONG_RULE.regionMedianMs
    ) {
      return true;
    }
  }
  return false;
};

export const isRetimedWrong = matches =>
  matches.length === 0 ||
  shareOf(
    toLineErrors(matches),
    lineError => lineError > SYNC_LINE_BOUNDS_MS.over,
  ) > WRONG_RULE.lineShare ||
  hasWrongRegion(matches);

export const summarizeLineErrors = matches => {
  const lineErrors = toLineErrors(matches);
  return {
    matchedLineCount: lineErrors.length,
    within150Share: shareOf(
      lineErrors,
      lineError => lineError <= SYNC_LINE_BOUNDS_MS.strict,
    ),
    within350Share: shareOf(
      lineErrors,
      lineError => lineError <= SYNC_LINE_BOUNDS_MS.primary,
    ),
    medianErrorMs: median(lineErrors),
    p90ErrorMs: quantile(lineErrors, P90_SHARE),
    over1sShare: shareOf(
      lineErrors,
      lineError => lineError > SYNC_LINE_BOUNDS_MS.over,
    ),
  };
};

export const scoreRetimedCues = ({retimedCues, truthCues}) => {
  const matches = matchRetimedLines(retimedCues, truthCues);
  return {matches, isWrong: isRetimedWrong(matches)};
};
