#!/usr/bin/env node
import {recordArguments, sleepWhenAsked} from './record-arguments.js';

recordArguments();
await sleepWhenAsked();
process.stdout.write('{"progress":"listening"}\n');
process.stdout.write(`${process.env.SUBTITLE_SYNC_FIXTURE_REPORT}\n`);
process.exitCode = Number(process.env.SUBTITLE_SYNC_FIXTURE_EXIT_CODE ?? 0);
