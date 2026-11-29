import {maxBy, memoize, range, sortBy} from 'es-toolkit';
import {sortedLastIndex} from 'es-toolkit/compat';
import {ratio} from './cue-stats.js';

const WEIGHTS = Object.freeze({
  precision: 0.72,
  recall: 0.28,
  base: 0.85,
  visibility: 0.15,
});
const COARSE = Object.freeze({binMs: 500, rangeMs: 2000});
const FINE = Object.freeze({binMs: 100, rangeMs: 1000});
const PEAK = Object.freeze({rangeMs: 8000, distanceMs: 3000});

const isAnyBin = () => true;

function observedRunsOf(observedSpans, binMs) {
  const runs = sortBy(
    observedSpans
      .map(span => [
        Math.ceil(span.fromMs / binMs),
        Math.floor(span.toMs / binMs) - 1,
      ])
      .filter(([first, last]) => first <= last),
    [([first]) => first],
  );
  return runs.reduce((merged, [first, last]) => {
    const previous = merged.at(-1);
    if (previous && first <= previous[1] + 1) {
      previous[1] = Math.max(previous[1], last);
    } else {
      merged.push([first, last]);
    }
    return merged;
  }, []);
}

function observedCheckOf(runs) {
  const firsts = runs.map(([first]) => first);
  return bin => {
    const count = sortedLastIndex(firsts, bin);
    return count > 0 && bin <= runs[count - 1][1];
  };
}

function binMapOf(bins) {
  const sorted = Int32Array.from(bins).sort();
  const first = sorted.length > 0 ? sorted[0] : 0;
  const mask = new Uint8Array(
    sorted.length > 0 ? sorted.at(-1) - first + 1 : 0,
  );
  sorted.forEach(bin => {
    mask[bin - first] = 1;
  });
  return {first, mask};
}

function observedBinsOf(cues, {binMs, shiftMs, isObserved}) {
  const bins = new Set();
  for (const cue of cues) {
    const last = Math.ceil((cue.endMs + shiftMs) / binMs) - 1;
    for (
      let bin = Math.floor((cue.startMs + shiftMs) / binMs);
      bin <= last;
      bin += 1
    ) {
      if (isObserved(bin)) {
        bins.add(bin);
      }
    }
  }
  return bins;
}

const overlapMs = (fromMs, toMs, span) =>
  Math.max(0, Math.min(toMs, span.toMs) - Math.max(fromMs, span.fromMs));

function visibilityOf(cues, {shiftMs, observedSpans}) {
  let totalMs = 0;
  let seenMs = 0;
  for (const cue of cues) {
    const fromMs = cue.startMs + shiftMs;
    const toMs = cue.endMs + shiftMs;
    totalMs += toMs - fromMs;
    seenMs += observedSpans.reduce(
      (sum, span) => sum + overlapMs(fromMs, toMs, span),
      0,
    );
  }
  return ratio(seenMs, totalMs);
}

function visibilityMeterOf(cues, observedSpans) {
  const fromMs = Math.min(...cues.map(cue => cue.startMs));
  const toMs = Math.max(...cues.map(cue => cue.endMs));
  const isWhollySeen = shiftMs => {
    const touching = observedSpans.filter(
      span => overlapMs(fromMs + shiftMs, toMs + shiftMs, span) > 0,
    );
    return (
      touching.length === 1 &&
      touching[0].fromMs <= fromMs + shiftMs &&
      toMs + shiftMs <= touching[0].toMs
    );
  };
  return memoize(shiftMs =>
    cues.length > 0 && isWhollySeen(shiftMs)
      ? 1
      : visibilityOf(cues, {shiftMs, observedSpans}),
  );
}

export function activityReferenceOf(referenceCues, observedSpans) {
  const runsAt = memoize(binMs => observedRunsOf(observedSpans, binMs));
  const checkAt = memoize(binMs => observedCheckOf(runsAt(binMs)));
  const binsAt = memoize(binMs =>
    observedBinsOf(referenceCues, {
      binMs,
      shiftMs: 0,
      isObserved: checkAt(binMs),
    }),
  );
  const binMapAt = memoize(binMs => binMapOf(binsAt(binMs)));
  return {
    cues: referenceCues,
    observedSpans,
    runsAt,
    checkAt,
    binsAt,
    binMapAt,
  };
}

function scoreOf(candidateCount, shared, referenceCount, visibility) {
  const precision = ratio(shared, candidateCount);
  const recall = ratio(shared, referenceCount);
  const score =
    (WEIGHTS.precision * precision + WEIGHTS.recall * recall) *
    (WEIGHTS.base + WEIGHTS.visibility * visibility);
  return {score, precision, recall, visibility};
}

function sharedScoreOf(
  candidateCues,
  activityReference,
  {binMs, shiftMs},
  visibility,
) {
  const referenceBins = activityReference.binsAt(binMs);
  const candidateBins = observedBinsOf(candidateCues, {
    binMs,
    shiftMs,
    isObserved: activityReference.checkAt(binMs),
  });
  let shared = 0;
  for (const bin of candidateBins) {
    if (referenceBins.has(bin)) {
      shared += 1;
    }
  }
  return scoreOf(candidateBins.size, shared, referenceBins.size, visibility);
}

export function activityScoreAgainst(
  candidateCues,
  activityReference,
  {binMs, shiftMs},
) {
  const visibility = visibilityOf(candidateCues, {
    shiftMs,
    observedSpans: activityReference.observedSpans,
  });
  return sharedScoreOf(
    candidateCues,
    activityReference,
    {binMs, shiftMs},
    visibility,
  );
}

export function activityScore(
  candidateCues,
  referenceCues,
  {binMs, shiftMs, observedSpans},
) {
  return activityScoreAgainst(
    candidateCues,
    activityReferenceOf(referenceCues, observedSpans),
    {binMs, shiftMs},
  );
}

function scannerOf(candidateCues, activityReference, binMs, visibilityAt) {
  const referenceBins = activityReference.binsAt(binMs);
  const referenceMap = activityReference.binMapAt(binMs);
  const observedRuns = activityReference.runsAt(binMs);
  const rawBins = Int32Array.from(
    observedBinsOf(candidateCues, {binMs, shiftMs: 0, isObserved: isAnyBin}),
  ).sort();
  const countWithin = (first, last) =>
    sortedLastIndex(rawBins, last) - sortedLastIndex(rawBins, first - 1);
  return offsetMs => {
    const shiftMs = -offsetMs;
    const visibility = visibilityAt(shiftMs);
    if (offsetMs % binMs !== 0) {
      return {
        offsetMs,
        score: sharedScoreOf(
          candidateCues,
          activityReference,
          {binMs, shiftMs},
          visibility,
        ).score,
      };
    }
    const binShift = shiftMs / binMs;
    let candidateCount = 0;
    for (const [first, last] of observedRuns) {
      candidateCount += countWithin(first - binShift, last - binShift);
    }
    let shared = 0;
    const {first, mask} = referenceMap;
    for (let index = 0; index < rawBins.length; index += 1) {
      const at = rawBins[index] + binShift - first;
      if (at >= 0 && at < mask.length) {
        shared += mask[at];
      }
    }
    return {
      offsetMs,
      score: scoreOf(candidateCount, shared, referenceBins.size, visibility)
        .score,
    };
  };
}

const offsetsAround = (centerMs, rangeMs, stepMs) =>
  range(centerMs - rangeMs, centerMs + rangeMs + stepMs, stepMs);

export function scanPeaks(
  candidateCues,
  activityReference,
  {binMs, rangeMs, centerMs = 0, visibilityAt},
) {
  const meter =
    visibilityAt ??
    visibilityMeterOf(candidateCues, activityReference.observedSpans);
  return offsetsAround(centerMs, rangeMs, binMs).map(
    scannerOf(candidateCues, activityReference, binMs, meter),
  );
}

export const bestPeakOf = peaks =>
  maxBy(sortBy(peaks, [peak => Math.abs(peak.offsetMs)]), peak => peak.score);

export function identityScanAgainst(candidateCues, activityReference) {
  const visibilityAt = visibilityMeterOf(
    candidateCues,
    activityReference.observedSpans,
  );
  const wide = scanPeaks(candidateCues, activityReference, {
    binMs: COARSE.binMs,
    rangeMs: PEAK.rangeMs,
    visibilityAt,
  });
  const coarse = bestPeakOf(
    wide.filter(peak => Math.abs(peak.offsetMs) <= COARSE.rangeMs),
  );
  const fine = bestPeakOf(
    scanPeaks(candidateCues, activityReference, {
      binMs: FINE.binMs,
      rangeMs: FINE.rangeMs,
      centerMs: coarse.offsetMs,
      visibilityAt,
    }),
  );
  const rivalScore = Math.max(
    0,
    ...wide
      .filter(
        peak => Math.abs(peak.offsetMs - coarse.offsetMs) >= PEAK.distanceMs,
      )
      .map(peak => peak.score),
  );
  return {
    coarseBestMs: coarse.offsetMs,
    coarseScore: coarse.score,
    fineBestMs: fine.offsetMs,
    fineScore: fine.score,
    scoreAtZero: wide.find(peak => peak.offsetMs === 0).score,
    peakMargin: coarse.score - rivalScore,
  };
}

export function identityScan(candidateCues, referenceCues, {observedSpans}) {
  return identityScanAgainst(
    candidateCues,
    activityReferenceOf(referenceCues, observedSpans),
  );
}
