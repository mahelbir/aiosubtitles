import {describe, expect, it} from 'vitest';
import {
  isRetimedWrong,
  matchRetimedLines,
  scoreRetimedCues,
  summarizeLineErrors,
  toTruthCues,
} from '../../src/sync/score-retimed.js';
import {buildTruthPairs, shiftCues, toSpokenCues} from './helpers/sync-cues.js';

const TRUTH_PAIRS = buildTruthPairs(120);
const TRUTH_CUES = toTruthCues(TRUTH_PAIRS);
const EXACT_CUES = toSpokenCues(TRUTH_PAIRS);

const toMatches = errors =>
  errors.map((errorMs, index) => ({truthStartMs: index * 10_000, errorMs}));

describe('toTruthCues', () => {
  it('turns truth pairs into cues with no text', () => {
    expect(toTruthCues([[1000, 2500]])).toEqual([
      {startMs: 1000, endMs: 2500, text: ''},
    ]);
  });
});

describe('scoreRetimedCues', () => {
  it('scores a retimed copy of the truth 100 % within 150 ms', () => {
    const {matches, isWrong} = scoreRetimedCues({
      retimedCues: EXACT_CUES,
      truthCues: TRUTH_CUES,
    });
    expect(matches).toHaveLength(TRUTH_PAIRS.length);
    expect(summarizeLineErrors(matches)).toMatchObject({
      matchedLineCount: TRUTH_PAIRS.length,
      within150Share: 1,
      within350Share: 1,
      medianErrorMs: 0,
      p90ErrorMs: 0,
      over1sShare: 0,
    });
    expect(isWrong).toBe(false);
  });

  it('scores a 2 s shift 0 % within 350 ms and counts it as wrong', () => {
    const {matches, isWrong} = scoreRetimedCues({
      retimedCues: shiftCues(EXACT_CUES, 2000),
      truthCues: TRUTH_CUES,
    });
    expect(summarizeLineErrors(matches)).toMatchObject({
      within150Share: 0,
      within350Share: 0,
      medianErrorMs: 2000,
      over1sShare: 1,
    });
    expect(isWrong).toBe(true);
  });

  it('measures a 250 ms shift as a 250 ms error on every line', () => {
    const matches = matchRetimedLines(shiftCues(EXACT_CUES, 250), TRUTH_CUES);
    expect(matches.every(match => match.errorMs === 250)).toBe(true);
    expect(summarizeLineErrors(matches)).toMatchObject({
      within150Share: 0,
      within350Share: 1,
    });
  });

  it('leaves out candidate cues the dialogue filter drops', () => {
    const musicCues = EXACT_CUES.map(cue => ({...cue, text: '♪ ♪ ♪'}));
    expect(matchRetimedLines(musicCues, TRUTH_CUES)).toEqual([]);
  });
});

describe('summarizeLineErrors', () => {
  it('gives null shares and errors for no matched line', () => {
    expect(summarizeLineErrors([])).toEqual({
      matchedLineCount: 0,
      within150Share: null,
      within350Share: null,
      medianErrorMs: null,
      p90ErrorMs: null,
      over1sShare: null,
    });
  });

  it('measures errors by their absolute value', () => {
    expect(summarizeLineErrors(toMatches([-400, 100, 1200, -1100]))).toEqual({
      matchedLineCount: 4,
      within150Share: 0.25,
      within350Share: 0.25,
      medianErrorMs: 750,
      p90ErrorMs: 1170,
      over1sShare: 0.5,
    });
  });
});

describe('isRetimedWrong', () => {
  it('counts a result with no matched line as wrong', () => {
    expect(isRetimedWrong([])).toBe(true);
  });

  it('keeps a result with 5 % of lines over 1 s', () => {
    const errors = Array.from({length: 100}, (_, index) =>
      index % 20 === 0 ? 1500 : 0,
    );
    expect(isRetimedWrong(toMatches(errors))).toBe(false);
  });

  it('counts a result with more than 5 % of lines over 1 s as wrong', () => {
    const errors = Array.from({length: 100}, (_, index) =>
      index < 6 ? 1500 : 0,
    );
    expect(isRetimedWrong(toMatches(errors))).toBe(true);
  });

  it('counts a 5-minute region of 10 lines with a median over 500 ms as wrong', () => {
    const matches = Array.from({length: 400}, (_, index) => ({
      truthStartMs: index * 10_000,
      errorMs: index >= 200 && index < 230 ? 600 : 0,
    }));
    expect(isRetimedWrong(matches)).toBe(true);
  });

  it('counts a leading cluster of 10 off lines inside a busy window as wrong', () => {
    const matches = Array.from({length: 300}, (_, index) => ({
      truthStartMs: index * 1000,
      errorMs: index < 10 ? 600 : 0,
    }));
    expect(isRetimedWrong(matches)).toBe(true);
  });

  it('counts a cluster of 10 off lines that ends a window as wrong', () => {
    const matches = Array.from({length: 300}, (_, index) => ({
      truthStartMs: index * 1000,
      errorMs: index >= 150 && index < 160 ? 600 : 0,
    }));
    expect(isRetimedWrong(matches)).toBe(true);
  });

  it('keeps 5 neighbouring off lines, which no 10-line region holds a majority of', () => {
    const matches = Array.from({length: 300}, (_, index) => ({
      truthStartMs: index * 1000,
      errorMs: index >= 100 && index < 105 ? 600 : 0,
    }));
    expect(isRetimedWrong(matches)).toBe(false);
  });

  it('keeps a region whose off lines spread over more than 5 minutes', () => {
    const matches = Array.from({length: 400}, (_, index) => ({
      truthStartMs: index * 10_000,
      errorMs: index % 4 === 0 ? 600 : 0,
    }));
    expect(isRetimedWrong(matches)).toBe(false);
  });
});
