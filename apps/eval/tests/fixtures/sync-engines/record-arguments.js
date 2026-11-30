import {appendFileSync} from 'node:fs';

export const recordArguments = () => {
  appendFileSync(
    process.env.SUBTITLE_SYNC_FIXTURE_RECORD_PATH,
    `${JSON.stringify(process.argv.slice(2))}\n`,
  );
};

export const sleepWhenAsked = async () => {
  if (process.env.SUBTITLE_SYNC_FIXTURE_SLEEP === 'true') {
    await new Promise(resolve => setTimeout(resolve, 60_000));
  }
};
