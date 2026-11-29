#!/usr/bin/env node
import {readFileSync, writeFileSync} from 'node:fs';
import {parseSubtitleText} from '@repo/subtitle-core/file-format/parse-subtitle.js';
import {renderSrtText} from '@repo/subtitle-core/file-format/render-subtitle.js';
import {recordArguments, sleepWhenAsked} from './record-arguments.js';

const JUMP_AT_MS = 30_000;

const movers = {
  shift: timeMs => timeMs + 1500,
  pieces: (timeMs, startMs) => timeMs + (startMs < JUMP_AT_MS ? 1000 : 3000),
  ratio: timeMs => Math.round((timeMs * 25) / 24) + 200,
  unlabelled: timeMs => timeMs,
};

recordArguments();
await sleepWhenAsked();
const behaviour = process.env.SUBTITLE_SYNC_FIXTURE_BEHAVIOUR;
if (behaviour === 'fail') {
  process.exit(1);
}
const [, candidatePath, outputPath] = process.argv.slice(2);
const move = movers[behaviour];
const {cues} = parseSubtitleText({text: readFileSync(candidatePath, 'utf8')});
writeFileSync(
  outputPath,
  renderSrtText(
    cues.map(cue => ({
      ...cue,
      startMs: move(cue.startMs, cue.startMs),
      endMs: move(cue.endMs, cue.startMs),
      text: behaviour === 'unlabelled' ? 'Hello' : cue.text,
    })),
  ),
);
