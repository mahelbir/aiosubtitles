import {mean, sumBy} from 'es-toolkit';
import {median, quantile} from './cue-stats.js';

const SHAPES = Object.freeze([
  [1, 1],
  [1, 2],
  [2, 1],
  [1, 3],
  [3, 1],
  [2, 2],
]);
const SKIP = Object.freeze({reference: 1.35, candidate: 1.85});
const EXTRA_LINE_COST = 0.1;
const GROUP_COST_CAP = 8;
const ROBUST = Object.freeze({
  rounds: 3,
  minPairs: 10,
  floorMs: 300,
  madScale: 3 * 1.4826,
});
const STEP = Object.freeze({none: -1, skipReference: -2, skipCandidate: -3});

function spanOf(cues) {
  return spanAt(cues, 0, cues.length);
}

function spanAt(cues, from, count) {
  let startMs = Infinity;
  let endMs = -Infinity;
  for (let index = from; index < from + count; index += 1) {
    startMs = Math.min(startMs, cues[index].startMs);
    endMs = Math.max(endMs, cues[index].endMs);
  }
  return {startMs, endMs};
}

export function cueGroupCost(candidateGroup, referenceGroup) {
  return spanCost(spanOf(candidateGroup), spanOf(referenceGroup));
}

const deltaSeconds = (a, b) => Math.abs(a - b) / 1000;

function spanCostOf(
  candidateStartMs,
  candidateEndMs,
  referenceStartMs,
  referenceEndMs,
) {
  const cost =
    (0.34 * deltaSeconds(candidateStartMs, referenceStartMs)) / 1.25 +
    (0.34 * deltaSeconds(candidateEndMs, referenceEndMs)) / 1.25 +
    (0.18 *
      deltaSeconds(
        candidateStartMs + candidateEndMs,
        referenceStartMs + referenceEndMs,
      )) /
      2 /
      1.5 +
    (0.14 *
      deltaSeconds(
        Math.max(1, candidateEndMs - candidateStartMs),
        Math.max(1, referenceEndMs - referenceStartMs),
      )) /
      2.0;
  return Math.min(GROUP_COST_CAP, cost);
}

function spanCost(candidate, reference) {
  return spanCostOf(
    candidate.startMs,
    candidate.endMs,
    reference.startMs,
    reference.endMs,
  );
}

const MAX_GROUP_LINES = Math.max(...SHAPES.flat());

function groupSpansOf(cues) {
  return Array.from({length: MAX_GROUP_LINES}, (_, size) => {
    const lines = size + 1;
    const starts = new Float64Array(cues.length);
    const ends = new Float64Array(cues.length);
    for (let index = 0; index + lines <= cues.length; index += 1) {
      const span = spanAt(cues, index, lines);
      starts[index] = span.startMs;
      ends[index] = span.endMs;
    }
    return {starts, ends};
  });
}

function bandOf(candidateCount, referenceCount, bandLines) {
  const halfWidth = Math.max(
    bandLines,
    Math.ceil(candidateCount / referenceCount),
  );
  const lows = new Int32Array(candidateCount + 1);
  const highs = new Int32Array(candidateCount + 1);
  for (let i = 0; i <= candidateCount; i += 1) {
    lows[i] = Math.max(
      0,
      Math.ceil(((i - halfWidth) * referenceCount) / candidateCount),
    );
    highs[i] = Math.min(
      referenceCount,
      Math.floor(((i + halfWidth) * referenceCount) / candidateCount),
    );
  }
  const width = Math.max(1, ...highs.map((high, i) => high - lows[i] + 1));
  const cells = (candidateCount + 1) * width;
  return {
    lows,
    highs,
    width,
    costs: new Float64Array(cells).fill(Infinity),
    steps: new Int8Array(cells).fill(STEP.none),
  };
}

const SHAPE_LINES = Object.freeze({
  candidate: SHAPES.map(([lines]) => lines),
  reference: SHAPES.map(([, lines]) => lines),
});

export function alignCueGroups(
  candidateCues,
  referenceCues,
  {bandLines = 28} = {},
) {
  const candidateCount = candidateCues.length;
  const referenceCount = referenceCues.length;
  if (candidateCount === 0 || referenceCount === 0) {
    return {
      pairs: [],
      skipped: {candidate: [...candidateCues], reference: [...referenceCues]},
    };
  }
  const {lows, highs, width, costs, steps} = bandOf(
    candidateCount,
    referenceCount,
    bandLines,
  );
  const cellOf = (i, j) => i * width + j - lows[i];
  const isInBand = (i, j) =>
    i <= candidateCount && j >= lows[i] && j <= highs[i];
  const relax = (i, j, cost, step) => {
    if (!isInBand(i, j)) {
      return;
    }
    const cell = cellOf(i, j);
    if (cost < costs[cell]) {
      costs[cell] = cost;
      steps[cell] = step;
    }
  };
  const candidateSpans = groupSpansOf(candidateCues);
  const referenceSpans = groupSpansOf(referenceCues);
  const costAt = (i, j, candidateLines, referenceLines) => {
    const candidate = candidateSpans[candidateLines - 1];
    const reference = referenceSpans[referenceLines - 1];
    return (
      spanCostOf(
        candidate.starts[i],
        candidate.ends[i],
        reference.starts[j],
        reference.ends[j],
      ) +
      EXTRA_LINE_COST * (candidateLines + referenceLines - 2)
    );
  };

  relax(0, 0, 0, STEP.none);
  for (let i = 0; i <= candidateCount; i += 1) {
    for (let j = lows[i]; j <= highs[i]; j += 1) {
      const cost = costs[cellOf(i, j)];
      if (cost === Infinity) {
        continue;
      }
      if (j < referenceCount) {
        relax(i, j + 1, cost + SKIP.reference, STEP.skipReference);
      }
      if (i < candidateCount) {
        relax(i + 1, j, cost + SKIP.candidate, STEP.skipCandidate);
      }
      for (let index = 0; index < SHAPES.length; index += 1) {
        const candidateLines = SHAPE_LINES.candidate[index];
        const referenceLines = SHAPE_LINES.reference[index];
        if (
          i + candidateLines > candidateCount ||
          j + referenceLines > referenceCount
        ) {
          continue;
        }
        if (!isInBand(i + candidateLines, j + referenceLines)) {
          continue;
        }
        relax(
          i + candidateLines,
          j + referenceLines,
          cost + costAt(i, j, candidateLines, referenceLines),
          index,
        );
      }
    }
  }

  const pairs = [];
  const skipped = {candidate: [], reference: []};
  let i = candidateCount;
  let j = referenceCount;
  while (i > 0 || j > 0) {
    const step = steps[cellOf(i, j)];
    if (step === STEP.none) {
      skipped.candidate.push(...candidateCues.slice(0, i).reverse());
      skipped.reference.push(...referenceCues.slice(0, j).reverse());
      break;
    }
    if (step === STEP.skipReference) {
      j -= 1;
      skipped.reference.push(referenceCues[j]);
    } else if (step === STEP.skipCandidate) {
      i -= 1;
      skipped.candidate.push(candidateCues[i]);
    } else {
      const [candidateLines, referenceLines] = SHAPES[step];
      i -= candidateLines;
      j -= referenceLines;
      pairs.push({
        candidate: candidateCues.slice(i, i + candidateLines),
        reference: referenceCues.slice(j, j + referenceLines),
        cost: costAt(i, j, candidateLines, referenceLines),
      });
    }
  }
  return {
    pairs: pairs.reverse(),
    skipped: {
      candidate: skipped.candidate.reverse(),
      reference: skipped.reference.reverse(),
    },
  };
}

const residualMsOf = pair =>
  spanOf(pair.candidate).startMs - spanOf(pair.reference).startMs;

function inliersOf(residuals) {
  const center = median(residuals);
  const deviation = median(
    residuals.map(residual => Math.abs(residual - center)),
  );
  const limit = Math.max(ROBUST.floorMs, ROBUST.madScale * deviation);
  return residuals.filter(residual => Math.abs(residual - center) <= limit);
}

export function robustShiftMs(pairs) {
  if (pairs.length < ROBUST.minPairs) {
    return null;
  }
  let kept = pairs.map(residualMsOf);
  for (let round = 0; round < ROBUST.rounds; round += 1) {
    const next = inliersOf(kept);
    if (next.length < ROBUST.minPairs) {
      break;
    }
    kept = next;
  }
  return mean(kept);
}

const meanCostOf = pairs =>
  pairs.length > 0 ? mean(pairs.map(pair => pair.cost)) : GROUP_COST_CAP;
const absoluteResidualsOf = pairs =>
  pairs.map(pair => Math.abs(residualMsOf(pair)));

function slicerOf(referenceCues, sliceCount) {
  const span = spanOf(referenceCues);
  const widthMs = (span.endMs - span.startMs) / sliceCount;
  return timeMs =>
    widthMs > 0
      ? Math.min(
          sliceCount - 1,
          Math.max(0, Math.floor((timeMs - span.startMs) / widthMs)),
        )
      : 0;
}

function slicesOf({pairs, skipped}, sliceCount) {
  const referenceCues = [
    ...pairs.flatMap(pair => pair.reference),
    ...skipped.reference,
  ];
  const sliceOf = slicerOf(referenceCues, sliceCount);
  const matched = pairs.flatMap(pair => pair.candidate);
  const candidateCues = [...matched, ...skipped.candidate];
  return Array.from({length: sliceCount}, (_, slice) => slice)
    .filter(slice =>
      referenceCues.some(line => sliceOf(line.startMs) === slice),
    )
    .map(slice => {
      const isInSlice = line => sliceOf(line.startMs) === slice;
      const slicePairs = pairs.filter(
        pair => sliceOf(spanOf(pair.reference).startMs) === slice,
      );
      const candidateLines = candidateCues.filter(isInSlice).length;
      return {
        coverage:
          candidateLines > 0
            ? matched.filter(isInSlice).length / candidateLines
            : 0,
        cost: meanCostOf(slicePairs),
        medianResidualMs: median(absoluteResidualsOf(slicePairs)),
      };
    });
}

export function cueGroupStatsOf(
  cueGroupAlignment,
  {candidateCount, sliceCount},
) {
  const {pairs} = cueGroupAlignment;
  const matchedLines = sumBy(pairs, pair => pair.candidate.length);
  const residuals = absoluteResidualsOf(pairs);
  return {
    coverage: candidateCount > 0 ? matchedLines / candidateCount : 0,
    meanGroupCost: meanCostOf(pairs),
    slices: slicesOf(cueGroupAlignment, sliceCount),
    residualP50Ms: quantile(residuals, 0.5),
    residualP90Ms: quantile(residuals, 0.9),
  };
}
