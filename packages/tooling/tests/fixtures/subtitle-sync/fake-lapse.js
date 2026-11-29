#!/usr/bin/env node
import {readFileSync} from 'node:fs';
import {recordArguments, sleepWhenAsked} from './record-arguments.js';

const SRT_BLOCK_SEPARATOR_PATTERN = /\n[ \t]*\n/;

recordArguments();
await sleepWhenAsked();
const [, candidatePath] = process.argv.slice(2);
const cueCount = readFileSync(candidatePath, 'utf8')
  .trim()
  .split(SRT_BLOCK_SEPARATOR_PATTERN).length;
const report = JSON.parse(process.env.SUBTITLE_SYNC_FIXTURE_REPORT);
process.stdout.write('{"progress":"listening"}\n');
process.stdout.write(`${JSON.stringify({cues: cueCount, ...report})}\n`);
process.exitCode = Number(process.env.SUBTITLE_SYNC_FIXTURE_EXIT_CODE ?? 0);
