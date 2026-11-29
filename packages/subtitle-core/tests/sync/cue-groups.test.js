import {range} from 'es-toolkit';
import {assert, test} from 'vitest';
import {
  alignCueGroups,
  cueGroupCost,
  cueGroupStatsOf,
  robustShiftMs,
} from '../../src/sync/cue-groups.js';
import {cueOf as cue, cuesOf, delayed} from '../helpers/sync-cues.js';

const close = (actual, expected) =>
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} ≉ ${expected}`);
const shapes = result =>
  result.pairs.map(pair => [pair.candidate.length, pair.reference.length]);
const track = range(0, 30)
  .filter(k => k < 10 || k > 14)
  .map(k => [k * 2000, k * 2000 + 1000]);
const cues = cuesOf([...track.slice(0, -1), [58000, 60000]]);

test('identical tracks: all pairs 1:1, cost 0, coverage 1, residuals 0', () => {
  const result = alignCueGroups(cues, cues);
  assert.deepEqual(
    shapes(result),
    cues.map(() => [1, 1]),
  );
  assert.deepEqual(
    result.pairs.map(pair => pair.cost),
    cues.map(() => 0),
  );
  assert.deepEqual(result.skipped, {candidate: [], reference: []});
  const stats = cueGroupStatsOf(result, {
    candidateCount: cues.length,
    sliceCount: 6,
  });
  assert.strictEqual(stats.coverage, 1);
  assert.strictEqual(stats.meanGroupCost, 0);
  assert.strictEqual(stats.residualP50Ms, 0);
  assert.strictEqual(stats.residualP90Ms, 0);
});

test('one side 75× denser than the other → every sparse line lands in one pair with its own line, nothing lost', () => {
  const dense = cuesOf(range(0, 1500).map(k => [k * 2000, k * 2000 + 1000]));
  const sparse = dense.filter((_, index) => index % 75 === 37);
  const forward = alignCueGroups(dense, sparse);
  assert.deepEqual(
    forward.pairs.map(pair => pair.reference),
    sparse.map(line => [line]),
  );
  assert.ok(
    forward.pairs.every((pair, k) => pair.candidate.includes(sparse[k])),
  );
  assert.strictEqual(
    forward.pairs.flatMap(pair => pair.candidate).length +
      forward.skipped.candidate.length,
    1500,
  );
  assert.deepEqual(forward.skipped.reference, []);
  const backward = alignCueGroups(sparse, dense);
  assert.deepEqual(
    backward.pairs.map(pair => pair.candidate),
    sparse.map(line => [line]),
  );
  assert.strictEqual(
    backward.pairs.flatMap(pair => pair.reference).length +
      backward.skipped.reference.length,
    1500,
  );
  assert.deepEqual(backward.skipped.candidate, []);
  assert.deepEqual(
    alignCueGroups(dense, sparse.slice(0, 1)).pairs.map(pair => pair.reference),
    [[sparse[0]]],
  );
});

test('a split line pairs 1:2 with +0.10 per extra line', () => {
  const candidate = cuesOf([[0, 2000]]);
  const reference = cuesOf([
    [0, 1000],
    [1000, 2000],
  ]);
  const result = alignCueGroups(candidate, reference);
  assert.deepEqual(shapes(result), [[1, 2]]);
  close(result.pairs[0].cost, 0.1);
});

test('the extra-line charge decides between two 1:1 groups and one 2:2 group', () => {
  const candidate = cuesOf([
    [0, 1000],
    [2000, 3000],
  ]);
  assert.deepEqual(
    shapes(
      alignCueGroups(
        candidate,
        cuesOf([
          [0, 1200],
          [1800, 3000],
        ]),
      ),
    ),
    [
      [1, 1],
      [1, 1],
    ],
  );
  const merged = alignCueGroups(
    candidate,
    cuesOf([
      [0, 1500],
      [1500, 3000],
    ]),
  );
  assert.deepEqual(shapes(merged), [[2, 2]]);
  close(merged.pairs[0].cost, 0.2);
});

test('group cost = 0.34·|Δstart|/1.25 + 0.34·|Δend|/1.25 + 0.18·|Δmid|/1.5 + 0.14·|Δdur|/2.0 (s), capped at 8', () => {
  close(
    cueGroupCost([cue(0, 2000)], [cue(1250, 3250)]),
    0.34 + 0.34 + (0.18 * 1.25) / 1.5,
  );
  close(
    cueGroupCost([cue(0, 1000)], [cue(0, 3000)]),
    (0.34 * 2) / 1.25 + (0.18 * 1) / 1.5 + (0.14 * 2) / 2,
  );
  close(
    cueGroupCost(
      [cue(0, 1000), cue(1500, 2500)],
      [cue(0, 1200), cue(1100, 2500)],
    ),
    0,
  );
  assert.strictEqual(cueGroupCost([cue(0, 1000)], [cue(60000, 61000)]), 8);
});

test('skip penalties: reference 1.35, candidate 1.85; band ±28 lines', () => {
  assert.deepEqual(
    shapes(alignCueGroups(cuesOf([[0, 1000]]), cuesOf([[4800, 5800]]))),
    [[1, 1]],
  );
  const unpaired = alignCueGroups(cuesOf([[0, 1000]]), cuesOf([[4850, 5850]]));
  assert.deepEqual(unpaired.pairs, []);
  assert.deepEqual(
    [unpaired.skipped.candidate.length, unpaired.skipped.reference.length],
    [1, 1],
  );

  const single = cuesOf([[0, 1000]]);
  assert.deepEqual(
    shapes(
      alignCueGroups(
        single,
        cuesOf([
          [0, 1000],
          [3000, 4000],
        ]),
      ),
    ),
    [[1, 2]],
  );
  const referenceSkipped = alignCueGroups(
    single,
    cuesOf([
      [0, 1000],
      [3200, 4200],
    ]),
  );
  assert.deepEqual(shapes(referenceSkipped), [[1, 1]]);
  assert.deepEqual(
    referenceSkipped.skipped.reference.map(line => line.startMs),
    [3200],
  );
  assert.deepEqual(
    shapes(
      alignCueGroups(
        cuesOf([
          [0, 1000],
          [4200, 5200],
        ]),
        single,
      ),
    ),
    [[2, 1]],
  );
  const candidateSkipped = alignCueGroups(
    cuesOf([
      [0, 1000],
      [4500, 5500],
    ]),
    single,
  );
  assert.deepEqual(shapes(candidateSkipped), [[1, 1]]);
  assert.deepEqual(
    candidateSkipped.skipped.candidate.map(line => line.startMs),
    [4500],
  );

  const real = range(0, 40).map(k => [100000 + k * 6000, 101500 + k * 6000]);
  const shiftedBy = extra =>
    alignCueGroups(
      cuesOf([
        ...real,
        ...range(0, extra).map(k => [900000 + k * 6000, 901000 + k * 6000]),
      ]),
      cuesOf([
        ...range(0, extra).map(k => [k * 2000, k * 2000 + 1000]),
        ...real,
      ]),
    );
  const inside = shiftedBy(28).pairs.filter(pair => pair.cost === 0);
  assert.strictEqual(inside.length, 40);
  assert.strictEqual(
    shiftedBy(29).pairs.filter(pair => pair.cost === 0).length,
    0,
  );
  assert.strictEqual(
    alignCueGroups(cuesOf(real), cuesOf(real), {bandLines: 1}).pairs.length,
    40,
  );
});

test('an empty side pairs nothing and skips every line', () => {
  assert.deepEqual(alignCueGroups([], cues), {
    pairs: [],
    skipped: {candidate: [], reference: cues},
  });
  assert.deepEqual(alignCueGroups(cues, []), {
    pairs: [],
    skipped: {candidate: cues, reference: []},
  });
});

const residualPairs = residuals =>
  residuals.map((residualMs, k) => ({
    candidate: [cue(k * 5000 + residualMs, k * 5000 + residualMs + 1000)],
    reference: [cue(k * 5000, k * 5000 + 1000)],
    cost: 0,
  }));

test('robust shift: 3 rounds excluding |r − median| > max(300, 3·1.4826·MAD); fewer than 10 pairs → null', () => {
  assert.strictEqual(robustShiftMs(residualPairs(Array(9).fill(500))), null);
  assert.strictEqual(
    robustShiftMs(alignCueGroups(delayed(cues, 300), cues).pairs),
    300,
  );
  close(robustShiftMs(residualPairs([...Array(12).fill(500), 800])), 6800 / 13);
  assert.strictEqual(
    robustShiftMs(residualPairs([...Array(12).fill(500), 801])),
    500,
  );
  const spread = [...Array(6).fill(-200), 0, ...Array(6).fill(200), -5000];
  close(robustShiftMs(residualPairs([...spread, 880])), 880 / 14);
  assert.strictEqual(robustShiftMs(residualPairs([...spread, 900])), 0);
});

test('6 time slices over the reference span; a slice without reference lines is skipped', () => {
  const stats = cueGroupStatsOf(alignCueGroups(cues, cues), {
    candidateCount: cues.length,
    sliceCount: 6,
  });
  assert.deepEqual(
    stats.slices,
    Array(5).fill({coverage: 1, cost: 0, medianResidualMs: 0}),
  );
});

test('slices and residuals use absolute residuals; a slice the candidate misses has coverage 0', () => {
  const shifted = cueGroupStatsOf(alignCueGroups(delayed(cues, -200), cues), {
    candidateCount: cues.length,
    sliceCount: 6,
  });
  assert.deepEqual([shifted.residualP50Ms, shifted.residualP90Ms], [200, 200]);
  assert.deepEqual(
    shifted.slices.map(slice => slice.medianResidualMs),
    Array(5).fill(200),
  );

  const candidate = cues.filter(line => line.startMs < 50000);
  const missing = cueGroupStatsOf(alignCueGroups(candidate, cues), {
    candidateCount: candidate.length,
    sliceCount: 6,
  });
  assert.strictEqual(missing.coverage, 1);
  assert.deepEqual(missing.slices.at(-1), {
    coverage: 0,
    cost: 8,
    medianResidualMs: null,
  });
  assert.deepEqual(
    missing.slices.slice(0, 3),
    Array(3).fill({coverage: 1, cost: 0, medianResidualMs: 0}),
  );
});

test('no pairs → coverage 0, mean group cost 8, residuals null', () => {
  const stats = cueGroupStatsOf(
    alignCueGroups(cuesOf([[0, 1000]]), cuesOf([[60000, 61000]])),
    {candidateCount: 1, sliceCount: 6},
  );
  assert.deepEqual(
    {
      coverage: stats.coverage,
      meanGroupCost: stats.meanGroupCost,
      residualP50Ms: stats.residualP50Ms,
      residualP90Ms: stats.residualP90Ms,
    },
    {coverage: 0, meanGroupCost: 8, residualP50Ms: null, residualP90Ms: null},
  );
});
