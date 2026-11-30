import {maxBy, minBy} from 'es-toolkit';

export const SUBTITLE_PART_GAP_MS = 1000;

const shiftCues = (cues, shiftMs) =>
  cues.map(cue => ({
    ...cue,
    startMs: cue.startMs + shiftMs,
    endMs: cue.endMs + shiftMs,
  }));

export const joinSubtitleParts = partCueLists =>
  partCueLists.reduce((joinedCues, partCues) => {
    if (joinedCues.length === 0 || partCues.length === 0) {
      return [...joinedCues, ...partCues];
    }
    const shiftMs =
      maxBy(joinedCues, ({endMs}) => endMs).endMs +
      SUBTITLE_PART_GAP_MS -
      minBy(partCues, ({startMs}) => startMs).startMs;
    return [...joinedCues, ...shiftCues(partCues, shiftMs)];
  }, []);
