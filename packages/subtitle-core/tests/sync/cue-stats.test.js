import {describe, expect, it} from 'vitest';
import {median, quantile, ratio} from '../../src/sync/cue-stats.js';

describe('median', () => {
  it('follows Python statistics.median and drops nulls', () => {
    expect(median([3, 1, 2, 4])).toBe(2.5);
    expect(median([1, 2, 3])).toBe(2);
    expect(median([5, null, 1, null])).toBe(3);
    expect(median([])).toBeNull();
    expect(median([null])).toBeNull();
  });

  it('leaves its input unsorted', () => {
    const values = [3, 1, 2];
    median(values);
    expect(values).toEqual([3, 1, 2]);
  });
});

describe('quantile', () => {
  it('interpolates linearly between the two nearest ranks', () => {
    expect(quantile([1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 0.9)).toBe(9.1);
    expect(quantile([0.1, 0.25, 0.4], 0.9)).toBe(0.37);
    expect(quantile([4, 1, 3, 2], 0)).toBe(1);
    expect(quantile([4, 1, 3, 2], 1)).toBe(4);
    expect(quantile([1, 2, 3], 0.75)).toBe(2.5);
    expect(quantile([7], 0.5)).toBe(7);
    expect(quantile([], 0.5)).toBeNull();
  });

  it('sorts a copy and takes finite values only', () => {
    const values = [3, 1, 2];
    expect(quantile(values, 0.5)).toBe(2);
    expect(values).toEqual([3, 1, 2]);
    expect(() => quantile([1, Infinity], 0.5)).toThrow(RangeError);
    expect(() => quantile([1, NaN], 0.5)).toThrow(RangeError);
    expect(() => quantile([1, null], 0.5)).toThrow(RangeError);
  });
});

describe('ratio', () => {
  it('divides the part by a positive whole and gives 0 otherwise', () => {
    expect(ratio(1, 4)).toBe(0.25);
    expect(ratio(3, 0)).toBe(0);
    expect(ratio(3, -1)).toBe(0);
  });
});
