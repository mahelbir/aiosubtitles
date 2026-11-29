import {median, range, sortBy, sumBy} from 'es-toolkit';
import {sortedIndex, sortedLastIndex} from 'es-toolkit/compat';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {selectDialogueCues} from './dialogue-cues.js';
import {IDENTITY_TIMING_MAP, SUBTITLE_SYNC_RATES} from './timing-map.js';

const ACTIVITY_STEP_MS = 100;
const GLOBAL_SEARCH_STEPS = 600_000 / ACTIVITY_STEP_MS;
const PEAK_FLOOR_SHARE = 0.2;
const PEAK_SEPARATION_STEPS = 1000 / ACTIVITY_STEP_MS;
const PEAK_LIMIT = 8;
const BLOCK_DURATION_MS = 300_000;
const BLOCK_SEARCH_STEPS = 90_000 / ACTIVITY_STEP_MS;
const BLOCK_CUE_COUNT_MIN = 5;
const SHIFT_MERGE_MS = 300;
const SWITCH_PENALTY = 3;
const FINE_SEARCH_MS = 500;
const FINE_STEP_MS = 10;
const MATCH_SCORE_MIN = 0.6;
const MATCH_DIFF_MAX_MS = 500;
const MATCH_COUNT_MIN = 5;
const SCORE_EPSILON = 1e-9;
const WORD_BITS = 32;

const NO_ALIGNMENT = {timingMap: IDENTITY_TIMING_MAP, fitScore: 0};

const HALF_WORD_BIT_COUNTS = Uint8Array.from(
  {length: 1 << 16},
  (_, halfWord) => {
    let bitCount = 0;
    for (let rest = halfWord; rest > 0; rest &= rest - 1) {
      bitCount += 1;
    }
    return bitCount;
  },
);

const countBits = words => {
  let bitCount = 0;
  for (const word of words) {
    bitCount +=
      HALF_WORD_BIT_COUNTS[word & 0xffff] + HALF_WORD_BIT_COUNTS[word >>> 16];
  }
  return bitCount;
};

const toActivityBits = (spans, rate) => {
  const bitRanges = spans.map(({startMs, endMs}) => {
    const lowBit = Math.max(0, Math.floor((startMs * rate) / ACTIVITY_STEP_MS));
    return [
      lowBit,
      Math.max(lowBit + 1, Math.ceil((endMs * rate) / ACTIVITY_STEP_MS)),
    ];
  });
  const highestBit = Math.max(0, ...bitRanges.map(([, highBit]) => highBit));
  const words = new Uint32Array(Math.ceil(highestBit / WORD_BITS) + 1);
  for (const [lowBit, highBit] of bitRanges) {
    for (let bit = lowBit; bit < highBit; bit += 1) {
      words[bit >>> 5] |= 1 << (bit & 31);
    }
  }
  return words;
};

const toBitShiftedWords = (movingWords, bitShift) => {
  const shiftedWords = new Uint32Array(movingWords.length + 1);
  for (let word = 0; word < movingWords.length; word += 1) {
    shiftedWords[word] |= movingWords[word] << bitShift;
    if (bitShift > 0) {
      shiftedWords[word + 1] = movingWords[word] >>> (WORD_BITS - bitShift);
    }
  }
  return shiftedWords;
};

const countSharedBits = (referenceWords, shiftedWords, wordShift) => {
  const firstWord = Math.max(0, wordShift);
  const lastWord = Math.min(
    referenceWords.length,
    shiftedWords.length + wordShift,
  );
  let sharedBits = 0;
  for (let word = firstWord; word < lastWord; word += 1) {
    const sharedWord = referenceWords[word] & shiftedWords[word - wordShift];
    sharedBits +=
      HALF_WORD_BIT_COUNTS[sharedWord & 0xffff] +
      HALF_WORD_BIT_COUNTS[sharedWord >>> 16];
  }
  return sharedBits;
};

const correlate = (referenceWords, movingWords, lowSteps, highSteps) => {
  const bitShiftedWords = range(WORD_BITS).map(bitShift =>
    toBitShiftedWords(movingWords, bitShift),
  );
  return range(lowSteps, highSteps + 1).map(shiftSteps => {
    const bitShift = ((shiftSteps % WORD_BITS) + WORD_BITS) % WORD_BITS;
    return countSharedBits(
      referenceWords,
      bitShiftedWords[bitShift],
      (shiftSteps - bitShift) / WORD_BITS,
    );
  });
};

const indexOfMax = scores =>
  scores.reduce(
    (bestIndex, score, index) =>
      score > scores[bestIndex] ? index : bestIndex,
    0,
  );

const findPeakShifts = (scores, lowSteps) => {
  const bestScore = Math.max(...scores);
  const peakIndexes = [];
  const rankedIndexes = sortBy(range(scores.length), [index => -scores[index]]);
  for (const index of rankedIndexes) {
    if (
      scores[index] < PEAK_FLOOR_SHARE * bestScore ||
      peakIndexes.length >= PEAK_LIMIT
    ) {
      break;
    }
    if (
      peakIndexes.every(
        peakIndex => Math.abs(index - peakIndex) >= PEAK_SEPARATION_STEPS,
      )
    ) {
      peakIndexes.push(index);
    }
  }
  return peakIndexes.map(index => (index + lowSteps) * ACTIVITY_STEP_MS);
};

const toReferenceIndex = referenceSpans => {
  const spans = sortBy(referenceSpans, ['startMs', 'endMs']);
  const starts = spans.map(span => span.startMs);
  const longestMs = Math.max(
    0,
    ...spans.map(span => span.endMs - span.startMs),
  );
  const overlapsOf = (startMs, endMs) => {
    const overlaps = [];
    const lastIndex = sortedLastIndex(starts, endMs);
    for (
      let index = sortedIndex(starts, startMs - longestMs);
      index < lastIndex;
      index += 1
    ) {
      const span = spans[index];
      const overlapMs =
        Math.min(endMs, span.endMs) - Math.max(startMs, span.startMs);
      if (overlapMs > 0) {
        overlaps.push({
          index,
          overlapShare:
            overlapMs / Math.max(endMs - startMs, span.endMs - span.startMs),
        });
      }
    }
    return overlaps;
  };
  return {
    spans,
    scoreOf: (startMs, endMs) =>
      sumBy(overlapsOf(startMs, endMs), overlap => overlap.overlapShare),
    bestOf: (startMs, endMs) =>
      overlapsOf(startMs, endMs).reduce(
        (best, overlap) =>
          overlap.overlapShare > best.overlapShare ? overlap : best,
        {index: null, overlapShare: 0},
      ),
  };
};

const rankRates = (referenceWords, candidateSpans) => {
  const referenceBitCount = countBits(referenceWords);
  return SUBTITLE_SYNC_RATES.map(rate => {
    const movingWords = toActivityBits(candidateSpans, rate);
    const norm = Math.sqrt(
      referenceBitCount * Math.max(1, countBits(movingWords)),
    );
    const curve = correlate(
      referenceWords,
      movingWords,
      -GLOBAL_SEARCH_STEPS,
      GLOBAL_SEARCH_STEPS,
    );
    const bestIndex = indexOfMax(curve);
    return {
      rate,
      shiftMs: (bestIndex - GLOBAL_SEARCH_STEPS) * ACTIVITY_STEP_MS,
      score: curve[bestIndex] / norm,
      curve,
    };
  }).toSorted((left, right) => right.score - left.score);
};

const findShiftHypotheses = (referenceWords, candidateSpans, bestRate) => {
  const {rate, shiftMs, curve} = bestRate;
  const shiftHypotheses = findPeakShifts(curve, -GLOBAL_SEARCH_STEPS);
  const blockSpans = Map.groupBy(candidateSpans, ({startMs}) =>
    Math.floor((startMs * rate + shiftMs) / BLOCK_DURATION_MS),
  );
  const centerSteps = Math.round(shiftMs / ACTIVITY_STEP_MS);
  const lowSteps = centerSteps - BLOCK_SEARCH_STEPS;
  for (const spans of blockSpans.values()) {
    if (spans.length < BLOCK_CUE_COUNT_MIN) {
      continue;
    }
    const scores = correlate(
      referenceWords,
      toActivityBits(spans, rate),
      lowSteps,
      centerSteps + BLOCK_SEARCH_STEPS,
    );
    const bestIndex = indexOfMax(scores);
    if (scores[bestIndex] > 0) {
      shiftHypotheses.push((bestIndex + lowSteps) * ACTIVITY_STEP_MS);
    }
  }
  return shiftHypotheses.reduce(
    (mergedShifts, hypothesisMs) =>
      mergedShifts.every(
        mergedMs => Math.abs(hypothesisMs - mergedMs) > SHIFT_MERGE_MS,
      )
        ? [...mergedShifts, hypothesisMs]
        : mergedShifts,
    [],
  );
};

const findViterbiPath = (scoreTable, switchPenalty) => {
  const stateCount = scoreTable[0].length;
  let totals = [...scoreTable[0]];
  const backPointers = [];
  for (const scoreRow of scoreTable.slice(1)) {
    const bestState = indexOfMax(totals);
    const switchTotal = totals[bestState] - switchPenalty;
    const pointers = [];
    totals = range(stateCount).map(state => {
      const isSwitch = switchTotal > totals[state];
      pointers.push(isSwitch ? bestState : state);
      return (isSwitch ? switchTotal : totals[state]) + scoreRow[state];
    });
    backPointers.push(pointers);
  }
  let state = indexOfMax(totals);
  const path = [state];
  for (const pointers of backPointers.toReversed()) {
    state = pointers[state];
    path.push(state);
  }
  return path.toReversed();
};

const matchOneToOne = (referenceIndex, mappedSpans) => {
  const forwardMatches = mappedSpans.flatMap(({startMs, endMs}, position) => {
    const {index, overlapShare} = referenceIndex.bestOf(startMs, endMs);
    return index !== null && overlapShare >= MATCH_SCORE_MIN
      ? [{position, index, overlapShare}]
      : [];
  });
  const owners = new Map();
  for (const forwardMatch of forwardMatches) {
    const owner = owners.get(forwardMatch.index);
    if (!owner || forwardMatch.overlapShare > owner.overlapShare) {
      owners.set(forwardMatch.index, forwardMatch);
    }
  }
  return forwardMatches.filter(
    forwardMatch => owners.get(forwardMatch.index) === forwardMatch,
  );
};

const moveSpans = (spans, rate, shiftMs) =>
  spans.map(({startMs, endMs}) => ({
    startMs: startMs * rate + shiftMs,
    endMs: endMs * rate + shiftMs,
  }));

const scoreSpans = (referenceIndex, mappedSpans) =>
  sumBy(mappedSpans, ({startMs, endMs}) =>
    referenceIndex.scoreOf(startMs, endMs),
  );

const fineTuneShift = (referenceIndex, spans, rate, shiftMs) => {
  const fineSteps = FINE_SEARCH_MS / FINE_STEP_MS;
  let bestDeltaMs = 0;
  let bestTotal = -1;
  for (const fineStep of sortBy(range(-fineSteps, fineSteps + 1), [Math.abs])) {
    const deltaMs = fineStep * FINE_STEP_MS;
    const total = scoreSpans(
      referenceIndex,
      moveSpans(spans, rate, shiftMs + deltaMs),
    );
    if (total > bestTotal + SCORE_EPSILON) {
      bestDeltaMs = deltaMs;
      bestTotal = total;
    }
  }
  const tunedShiftMs = shiftMs + bestDeltaMs;
  const mappedSpans = moveSpans(spans, rate, tunedShiftMs);
  const startDiffs = matchOneToOne(referenceIndex, mappedSpans)
    .map(
      ({position, index}) =>
        referenceIndex.spans[index].startMs - mappedSpans[position].startMs,
    )
    .filter(diffMs => Math.abs(diffMs) <= MATCH_DIFF_MAX_MS);
  return startDiffs.length >= MATCH_COUNT_MIN
    ? tunedShiftMs + median(startDiffs)
    : tunedShiftMs;
};

const toSegments = path =>
  path.reduce((segments, state, index) => {
    const lastSegment = segments.at(-1);
    if (lastSegment?.state === state) {
      lastSegment.toIndex = index;
    } else {
      segments.push({state, fromIndex: index, toIndex: index});
    }
    return segments;
  }, []);

const toTimingMapPieces = (segments, candidateSpans) =>
  segments.reduce((pieces, segment, segmentIndex) => {
    const piece = {
      startMs:
        segmentIndex === 0 ? 0 : candidateSpans[segment.fromIndex].startMs,
      shiftMs: Math.round(segment.shiftMs) || 0,
    };
    const lastPiece = pieces.at(-1);
    if (lastPiece && piece.startMs <= lastPiece.startMs) {
      lastPiece.shiftMs = piece.shiftMs;
    } else if (lastPiece?.shiftMs !== piece.shiftMs) {
      pieces.push(piece);
    }
    return pieces;
  }, []);

const toTimingMap = (rate, pieces) => {
  if (pieces.length > 1) {
    return {kind: TimingMapKind.PIECES, rate, pieces};
  }
  if (rate !== 1) {
    return {kind: TimingMapKind.RATIO, rate, pieces};
  }
  return pieces[0].shiftMs === 0
    ? IDENTITY_TIMING_MAP
    : {kind: TimingMapKind.SHIFT, rate, pieces};
};

const toSpans = cues =>
  cues
    .filter(({startMs, endMs}) => endMs > startMs)
    .map(({startMs, endMs}) => ({startMs, endMs}));

export const alignCues = ({candidateCues, referenceCues, hasReferenceText}) => {
  const referenceSpans = toSpans(
    selectDialogueCues(referenceCues, {hasText: hasReferenceText}),
  );
  const candidateSpans = sortBy(
    toSpans(selectDialogueCues(candidateCues, {hasText: true})),
    ['startMs'],
  );
  if (referenceSpans.length === 0 || candidateSpans.length === 0) {
    return NO_ALIGNMENT;
  }
  const referenceIndex = toReferenceIndex(referenceSpans);
  const referenceWords = toActivityBits(referenceSpans, 1);
  const [bestRate] = rankRates(referenceWords, candidateSpans);
  if (bestRate.score === 0) {
    return NO_ALIGNMENT;
  }
  const {rate} = bestRate;
  const shiftHypotheses = findShiftHypotheses(
    referenceWords,
    candidateSpans,
    bestRate,
  );
  const path =
    shiftHypotheses.length > 1
      ? findViterbiPath(
          candidateSpans.map(({startMs, endMs}) =>
            shiftHypotheses.map(shiftMs =>
              referenceIndex.scoreOf(
                startMs * rate + shiftMs,
                endMs * rate + shiftMs,
              ),
            ),
          ),
          SWITCH_PENALTY,
        )
      : candidateSpans.map(() => 0);
  const segments = toSegments(path).map(segment => ({
    ...segment,
    shiftMs: fineTuneShift(
      referenceIndex,
      candidateSpans.slice(segment.fromIndex, segment.toIndex + 1),
      rate,
      shiftHypotheses[segment.state],
    ),
  }));
  const fitTotal = sumBy(segments, ({fromIndex, toIndex, shiftMs}) =>
    scoreSpans(
      referenceIndex,
      moveSpans(candidateSpans.slice(fromIndex, toIndex + 1), rate, shiftMs),
    ),
  );
  return {
    timingMap: toTimingMap(rate, toTimingMapPieces(segments, candidateSpans)),
    fitScore:
      fitTotal /
      Math.max(1, Math.min(referenceSpans.length, candidateSpans.length)),
  };
};

export const alignCuesEngine = async ({
  candidateCues,
  referenceCues,
  hasReferenceText,
  signal,
}) => {
  signal?.throwIfAborted();
  return alignCues({candidateCues, referenceCues, hasReferenceText}).timingMap;
};
