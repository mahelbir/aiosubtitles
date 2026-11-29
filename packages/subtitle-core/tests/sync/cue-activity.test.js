import {assert, test} from 'vitest';
import {activityScore, identityScan} from '../../src/sync/cue-activity.js';
import {cuesOf, delayed} from '../helpers/sync-cues.js';

const whole = [{fromMs: 0, toMs: 600000}];
const cues = cuesOf([
  [10000, 11300],
  [12100, 12600],
  [14000, 16200],
  [17500, 17900],
  [19300, 21800],
  [23000, 23400],
  [25600, 27100],
  [28000, 28700],
  [31200, 33900],
  [35000, 35600],
  [37700, 38200],
  [40100, 42900],
  [44000, 44300],
  [46600, 48100],
  [50200, 51000],
]);

const scoreOf = (precision, recall, visibility) =>
  (0.72 * precision + 0.28 * recall) * (0.85 + 0.15 * visibility);

test('identical tracks score 1 with precision, recall and visibility 1', () => {
  assert.deepEqual(
    activityScore(cues, cues, {binMs: 500, shiftMs: 0, observedSpans: whole}),
    {score: 1, precision: 1, recall: 1, visibility: 1},
  );
});

test('score = (0.72·p + 0.28·r)·(0.85 + 0.15·v); half the candidate outside spans → visibility 0.5', () => {
  const candidate = cuesOf([
    [1000, 2000],
    [6000, 7000],
  ]);
  const reference = cuesOf([[1000, 3000]]);
  const result = activityScore(candidate, reference, {
    binMs: 500,
    shiftMs: 0,
    observedSpans: [{fromMs: 0, toMs: 5000}],
  });
  assert.deepEqual(result, {
    score: scoreOf(1, 0.5, 0.5),
    precision: 1,
    recall: 0.5,
    visibility: 0.5,
  });
});

test('a bin counts only when it lies wholly inside an observed span; visibility is in milliseconds', () => {
  const candidate = cuesOf([[1000, 2500]]);
  const reference = cuesOf([[1000, 2000]]);
  const result = activityScore(candidate, reference, {
    binMs: 500,
    shiftMs: 0,
    observedSpans: [{fromMs: 0, toMs: 2250}],
  });
  assert.deepEqual(result, {
    score: scoreOf(1, 1, 1250 / 1500),
    precision: 1,
    recall: 1,
    visibility: 1250 / 1500,
  });
});

test('the shift moves candidate cues by +shiftMs; a cue ending on a bin edge sets no further bin', () => {
  const candidate = cuesOf([[1500, 2000]]);
  const reference = cuesOf([[1000, 1500]]);
  const options = {binMs: 500, observedSpans: whole};
  assert.strictEqual(
    activityScore(candidate, reference, {...options, shiftMs: 0}).score,
    0,
  );
  assert.strictEqual(
    activityScore(candidate, reference, {...options, shiftMs: -500}).score,
    1,
  );
  assert.strictEqual(
    activityScore(candidate, reference, {...options, shiftMs: 500}).score,
    0,
  );
});

test('scan: coarse 500 ms × shifts −2000..2000, fine 100 ms × ±1000 around the coarse best', () => {
  assert.strictEqual(
    identityScan(delayed(cues, 300), cues, {observedSpans: whole}).fineBestMs,
    300,
  );
  const exact = identityScan(delayed(cues, 1500), cues, {observedSpans: whole});
  assert.deepEqual(
    [exact.coarseBestMs, exact.coarseScore, exact.fineBestMs, exact.fineScore],
    [1500, 1, 1500, 1],
  );
  const beyondCoarse = identityScan(delayed(cues, 2600), cues, {
    observedSpans: whole,
  });
  assert.deepEqual(
    [
      beyondCoarse.coarseBestMs,
      beyondCoarse.fineBestMs,
      beyondCoarse.fineScore,
    ],
    [2000, 2600, 1],
  );
  const beyondFine = identityScan(delayed(cues, 3500), cues, {
    observedSpans: whole,
  });
  assert.ok(beyondFine.fineBestMs <= 3000);
  assert.ok(beyondFine.fineScore < 1);
});

test('scan reports the activity score at zero shift with 500 ms bins', () => {
  const candidate = delayed(cues, 300);
  const result = identityScan(candidate, cues, {observedSpans: whole});
  assert.strictEqual(
    result.scoreAtZero,
    activityScore(candidate, cues, {
      binMs: 500,
      shiftMs: 0,
      observedSpans: whole,
    }).score,
  );
  assert.ok(result.scoreAtZero < 1);
});

test('equal scores pick the shift nearest zero', () => {
  const result = identityScan(
    cuesOf([[10000, 10100]]),
    cuesOf([[10000, 10500]]),
    {observedSpans: whole},
  );
  assert.strictEqual(result.coarseBestMs, 0);
  assert.strictEqual(result.fineBestMs, 0);
});

test('peakMargin = best 500 ms score − best score at shifts in ±8000 that are ≥3000 ms from the best (R16)', () => {
  const near = cuesOf([
    [10000, 11000],
    [17500, 18500],
  ]);
  assert.strictEqual(
    identityScan(near, near, {observedSpans: whole}).peakMargin,
    0.5,
  );
  const far = cuesOf([
    [10000, 11000],
    [19500, 20500],
  ]);
  assert.strictEqual(
    identityScan(far, far, {observedSpans: whole}).peakMargin,
    1,
  );
  const periodic = cuesOf(
    Array.from({length: 10}, (_, i) => [i * 4000, i * 4000 + 1500]),
  );
  assert.strictEqual(
    identityScan(periodic, periodic, {
      observedSpans: [{fromMs: 8000, toMs: 28000}],
    }).peakMargin,
    0,
  );
});

test('empty sides and unobserved candidates give finite zeros, never NaN', () => {
  const zero = {score: 0, precision: 0, recall: 0, visibility: 0};
  const options = {binMs: 500, shiftMs: 0, observedSpans: whole};
  assert.deepEqual(activityScore([], cues, options), zero);
  assert.deepEqual(activityScore(cues, [], options), {...zero, visibility: 1});
  assert.deepEqual(
    activityScore(cues, cues, {...options, observedSpans: []}),
    zero,
  );
  assert.deepEqual(activityScore(cuesOf([[1000, 1000]]), cues, options), zero);
  for (const result of [
    identityScan([], cues, {observedSpans: whole}),
    identityScan(cues, cues, {observedSpans: []}),
  ]) {
    assert.ok(
      Object.values(result).every(Number.isFinite),
      JSON.stringify(result),
    );
    assert.strictEqual(result.coarseScore, 0);
    assert.strictEqual(result.peakMargin, 0);
  }
});
