export const cueOf = (startMs, endMs, overrides = {}) => ({
  startMs,
  endMs,
  text: 'Merhaba dünya',
  ...overrides,
});

export const cuesOf = spans =>
  spans.map(([startMs, endMs]) => cueOf(startMs, endMs));

const seededDrawOf = seed => {
  let drawState = seed >>> 0;
  return (lowMs, highMs) => {
    drawState = (Math.imul(drawState, 1_664_525) + 1_013_904_223) >>> 0;
    return (
      lowMs +
      10 * Math.floor((drawState / 2 ** 32) * ((highMs - lowMs) / 10 + 1))
    );
  };
};

export const dialogueTrackOf = ({
  seed,
  cueCount,
  firstStartMs = 5000,
  durationMs = [800, 3500],
  gapMs = [300, 4000],
}) => {
  const draw = seededDrawOf(seed);
  const cues = [];
  let startMs = firstStartMs;
  for (let cueIndex = 0; cueIndex < cueCount; cueIndex += 1) {
    const endMs = startMs + draw(...durationMs);
    cues.push(cueOf(startMs, endMs, {text: `Line number ${cueIndex + 1}`}));
    startMs = endMs + draw(...gapMs);
  }
  return cues;
};

export const delayed = (cues, delayMs) =>
  cues.map(cue => ({
    ...cue,
    startMs: cue.startMs + delayMs,
    endMs: cue.endMs + delayMs,
  }));
