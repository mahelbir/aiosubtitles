import {describe, expect, it} from 'vitest';
import {
  isDegradedFit,
  summarizeDegradedFits,
} from '../../src/sync/sync-aggregates.js';

const toMatches = (lineCount, offLineCount) =>
  Array.from({length: lineCount}, (_, index) => ({
    truthStartMs: index * 10_000,
    errorMs: index < offLineCount ? 2000 : 0,
  }));

const toFitsJob = (originalWithin350Share, matches) => ({
  originalWithin350Share,
  matches,
});

describe('isDegradedFit', () => {
  it('flags a fit whose ±350 ms share drops by more than 2 points', () => {
    expect(isDegradedFit(toFitsJob(1, toMatches(100, 3)))).toBe(true);
  });

  it('keeps a fit whose share drops by 2 points or less', () => {
    expect(isDegradedFit(toFitsJob(1, toMatches(100, 2)))).toBe(false);
  });

  it('keeps a fit that re-timing improved', () => {
    expect(isDegradedFit(toFitsJob(0.5, toMatches(100, 0)))).toBe(false);
  });
});

describe('summarizeDegradedFits', () => {
  it('leaves out fits with a 0/0 share before or after re-timing', () => {
    expect(
      summarizeDegradedFits([
        toFitsJob(1, toMatches(100, 10)),
        toFitsJob(1, toMatches(100, 0)),
        toFitsJob(1, []),
        toFitsJob(null, toMatches(100, 50)),
      ]),
    ).toEqual({fitsJobCount: 2, degradedFitCount: 1});
  });
});
