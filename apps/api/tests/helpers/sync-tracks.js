import {renderSrtText} from '@repo/subtitle-core/file-format/render-subtitle.js';

const TRACK_LINES = [
  'Bu akşam eve erken dönmem gerekiyor',
  'Annem yemeği çoktan hazırlamış olmalı',
  'Yarın sabah toplantıya geç kalmayalım',
  'Kapıyı kapatmayı unutma lütfen',
  'Hava bugün oldukça soğuk görünüyor',
  'Çocuklar bahçede oyun oynuyorlar',
  'Kitabı masanın üstüne bıraktım',
  'Bu yolu daha önce hiç görmemiştim',
  'Telefonun şarjı neredeyse bitti',
  'Kahve içmek ister misin benimle',
  'Şehrin ışıkları uzaktan görünüyor',
  'Üşüdüğünü söyleme ceketini giy',
];

const TRACK_FIRST_START_MS = 5000;

function createSeededDraw(seed) {
  let drawState = seed >>> 0;
  return (lowMs, highMs) => {
    drawState = (Math.imul(drawState, 1664525) + 1013904223) >>> 0;
    return (
      lowMs +
      10 * Math.floor((drawState / 2 ** 32) * ((highMs - lowMs) / 10 + 1))
    );
  };
}

export function buildDialogueTrack({
  seed = 7,
  cueCount = 240,
  gapMs = [300, 4000],
} = {}) {
  const draw = createSeededDraw(seed);
  const cues = [];
  let startMs = TRACK_FIRST_START_MS;
  for (let cueIndex = 0; cueIndex < cueCount; cueIndex += 1) {
    const endMs = startMs + draw(800, 3500);
    cues.push({
      startMs,
      endMs,
      text: `${TRACK_LINES[cueIndex % TRACK_LINES.length]} ${cueIndex + 1}.`,
    });
    startMs = endMs + draw(...gapMs);
  }
  return cues;
}

export function delayCues(cues, delayMs) {
  return cues.map(cue => ({
    ...cue,
    startMs: cue.startMs + delayMs,
    endMs: cue.endMs + delayMs,
  }));
}

export function toTrackSrt(cues) {
  return renderSrtText(cues);
}
