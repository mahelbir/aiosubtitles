const DIALOGUE_DURATION_MIN_MS = 200;
const DIALOGUE_DURATION_MAX_MS = 15_000;
const DIALOGUE_LETTER_COUNT_MIN = 3;
const MARKUP_PATTERN = /<[^>]*>|\{[^}]*\}/g;
const BRACKETED_PATTERN = /\[[^\]]*\]|\([^)]*\)/g;
const MUSIC_NOTE_PATTERN = /[♪♫]/;
const LETTER_PATTERN = /\p{L}/gu;
const LETTER_OR_DIGIT_PATTERN = /[\p{L}\p{N}]/u;

const isDialogueDuration = ({startMs, endMs}) =>
  endMs - startMs >= DIALOGUE_DURATION_MIN_MS &&
  endMs - startMs <= DIALOGUE_DURATION_MAX_MS;

const countLetters = text => text.match(LETTER_PATTERN)?.length ?? 0;

const isSpoken = ({text}) => {
  const plainText = text.replace(MARKUP_PATTERN, '');
  return (
    !MUSIC_NOTE_PATTERN.test(plainText) &&
    LETTER_OR_DIGIT_PATTERN.test(plainText.replace(BRACKETED_PATTERN, '')) &&
    countLetters(plainText) >= DIALOGUE_LETTER_COUNT_MIN
  );
};

export const selectDialogueCues = (cues, {hasText}) =>
  cues.filter(cue => isDialogueDuration(cue) && (!hasText || isSpoken(cue)));
