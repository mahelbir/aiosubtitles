#!/usr/bin/env node
import {readFileSync, writeFileSync} from 'node:fs';
import {parseSubtitleText} from '@repo/subtitle-core/file-format/parse-subtitle.js';
import {renderSrtText} from '@repo/subtitle-core/file-format/render-subtitle.js';

const SHIFT_MS = 1500;

const [, candidatePath, outputPath] = process.argv.slice(2);
const {cues} = parseSubtitleText({text: readFileSync(candidatePath, 'utf8')});
writeFileSync(
  outputPath,
  renderSrtText(
    cues.map(cue => ({
      ...cue,
      startMs: cue.startMs + SHIFT_MS,
      endMs: cue.endMs + SHIFT_MS,
    })),
  ),
);
