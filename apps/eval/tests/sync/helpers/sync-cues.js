import {mulberry32} from '../../../src/metrics/mulberry32.js';

const CUE_DURATION_MS = 1500;
const FIRST_START_MS = 10_000;
const GAP_MIN_MS = 4000;
const GAP_SPREAD_MS = 5000;

const WORDS = [
  'gemi',
  'liman',
  'fırtına',
  'kaptan',
  'yelken',
  'güverte',
  'deniz',
  'rüzgar',
];

export const buildTruthPairs = (count, seed = 7) => {
  const random = mulberry32(seed);
  const truthPairs = [];
  let startMs = FIRST_START_MS;
  for (let index = 0; index < count; index += 1) {
    truthPairs.push([startMs, startMs + CUE_DURATION_MS]);
    startMs += GAP_MIN_MS + Math.floor(random() * GAP_SPREAD_MS);
  }
  return truthPairs;
};

export const toSpokenCues = truthPairs =>
  truthPairs.map(([startMs, endMs], index) => ({
    startMs,
    endMs,
    text: `${WORDS[index % WORDS.length]} ${WORDS[(index * 3 + 1) % WORDS.length]} ${index}`,
  }));

export const shiftCues = (cues, shiftMs) =>
  cues.map(cue => ({
    ...cue,
    startMs: cue.startMs + shiftMs,
    endMs: cue.endMs + shiftMs,
  }));
