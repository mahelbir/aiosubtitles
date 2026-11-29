import {describe, expect, it} from 'vitest';
import {TimingMapKind} from '../src/constants/timing-map.js';
import {timingMapSchema} from '../src/schemas/timing-map.js';

const isValid = timingMap => timingMapSchema.safeParse(timingMap).success;

describe('timingMapSchema', () => {
  it('accepts one map of each kind', () => {
    expect(
      [
        {kind: TimingMapKind.IDENTITY, rate: 1, pieces: []},
        {
          kind: TimingMapKind.SHIFT,
          rate: 1,
          pieces: [{startMs: 0, shiftMs: 5}],
        },
        {
          kind: TimingMapKind.RATIO,
          rate: 25 / 23.976,
          pieces: [{startMs: 0, shiftMs: -40}],
        },
        {
          kind: TimingMapKind.PIECES,
          rate: 1,
          pieces: [
            {startMs: 0, shiftMs: 0},
            {startMs: 1_800_000, shiftMs: 4000},
          ],
        },
      ].map(isValid),
    ).toEqual([true, true, true, true]);
  });

  it('refuses an identity map with a piece', () => {
    expect(
      isValid({
        kind: TimingMapKind.IDENTITY,
        rate: 1,
        pieces: [{startMs: 0, shiftMs: 0}],
      }),
    ).toBe(false);
  });

  it('refuses a pieces map with one piece', () => {
    expect(
      isValid({
        kind: TimingMapKind.PIECES,
        rate: 1,
        pieces: [{startMs: 0, shiftMs: 300}],
      }),
    ).toBe(false);
  });

  it('refuses a shift map with two pieces', () => {
    expect(
      isValid({
        kind: TimingMapKind.SHIFT,
        rate: 1,
        pieces: [
          {startMs: 0, shiftMs: 300},
          {startMs: 1000, shiftMs: 0},
        ],
      }),
    ).toBe(false);
  });

  it('refuses unsorted pieces', () => {
    expect(
      isValid({
        kind: TimingMapKind.PIECES,
        rate: 1,
        pieces: [
          {startMs: 0, shiftMs: 0},
          {startMs: 2000, shiftMs: 100},
          {startMs: 1000, shiftMs: 200},
        ],
      }),
    ).toBe(false);
  });

  it('refuses a first piece that does not start at zero', () => {
    expect(
      isValid({
        kind: TimingMapKind.SHIFT,
        rate: 1,
        pieces: [{startMs: 500, shiftMs: 100}],
      }),
    ).toBe(false);
  });

  it('refuses a rate other than 1 for a shift map', () => {
    expect(
      isValid({
        kind: TimingMapKind.SHIFT,
        rate: 25 / 24,
        pieces: [{startMs: 0, shiftMs: 100}],
      }),
    ).toBe(false);
  });

  it('refuses a ratio map at rate 1', () => {
    expect(
      isValid({
        kind: TimingMapKind.RATIO,
        rate: 1,
        pieces: [{startMs: 0, shiftMs: 100}],
      }),
    ).toBe(false);
  });

  it('refuses adjacent pieces with the same shift', () => {
    expect(
      isValid({
        kind: TimingMapKind.PIECES,
        rate: 1,
        pieces: [
          {startMs: 0, shiftMs: 0},
          {startMs: 1000, shiftMs: 200},
          {startMs: 2000, shiftMs: 200},
        ],
      }),
    ).toBe(false);
  });

  it('refuses an unknown kind', () => {
    expect(isValid({kind: 'stretch', rate: 1, pieces: []})).toBe(false);
  });
});
