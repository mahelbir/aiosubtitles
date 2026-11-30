import {describe, expect, it} from 'vitest';
import {StatusCodes} from 'http-status-codes';
import {
  SubtitleMessage,
  SubtitleNotice,
} from '../../../src/lib/stremio-row/stremio-row-enums.js';

const KEBAB_CASE_PATTERN = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const MPV_RETRIED_STATUS_CODES = [
  StatusCodes.REQUEST_TIMEOUT,
  StatusCodes.TOO_MANY_REQUESTS,
  StatusCodes.INTERNAL_SERVER_ERROR,
  StatusCodes.BAD_GATEWAY,
  StatusCodes.SERVICE_UNAVAILABLE,
  StatusCodes.GATEWAY_TIMEOUT,
];

const enumMembers = [
  [
    'SubtitleNotice',
    SubtitleNotice,
    ['OPENSUBTITLES_ACCOUNT', 'OPENSUBTITLES_ACCOUNT_FIX'],
  ],
  [
    'SubtitleMessage',
    SubtitleMessage,
    [
      'RATE_LIMITED',
      'SUBTITLE_NOT_FOUND',
      'USER_CONFIG_DELETED',
      'SUBTITLE_DOWNLOAD_FAILED',
      'SUBTITLE_SYNC_PENDING',
    ],
  ],
];

const toStoredValue = memberName =>
  memberName.toLowerCase().replaceAll('_', '-');

describe('stremio-row enums', () => {
  it.each(enumMembers)(
    '%s lists exactly its members',
    (enumName, subject, memberNames) => {
      expect(subject.keys).toEqual(memberNames);
    },
  );

  it.each(enumMembers)(
    '%s stores each member as its lower-case kebab-case form',
    (enumName, subject, memberNames) => {
      expect(subject.values).toEqual(memberNames.map(toStoredValue));
      expect(
        subject.values.every(storedValue =>
          KEBAB_CASE_PATTERN.test(storedValue),
        ),
      ).toBe(true);
    },
  );

  it('labels the OpenSubtitles account notice with its hidden subtitle count placeholder', () => {
    expect(SubtitleNotice.label('OPENSUBTITLES_ACCOUNT')).toBe(
      'Add an OpenSubtitles account to see {hiddenSubtitleCount} more',
    );
  });

  it('labels the OpenSubtitles account fix notice with its hidden subtitle count placeholder', () => {
    expect(SubtitleNotice.label('OPENSUBTITLES_ACCOUNT_FIX')).toBe(
      'Fix your OpenSubtitles account to see {hiddenSubtitleCount} more',
    );
  });

  it.each([
    ['RATE_LIMITED', 'Too many requests, try again in a minute.'],
    ['SUBTITLE_NOT_FOUND', 'Subtitle not found.'],
    ['USER_CONFIG_DELETED', 'This configuration was deleted.'],
    [
      'SUBTITLE_DOWNLOAD_FAILED',
      'This subtitle could not be downloaded. Please try another one.',
    ],
    ['SUBTITLE_SYNC_PENDING', 'This subtitle is still being synced.'],
  ])(
    'labels the %s subtitle message with its spec text',
    (memberName, messageText) => {
      expect(SubtitleMessage.label(memberName)).toBe(messageText);
    },
  );

  it.each([
    ['RATE_LIMITED', StatusCodes.TOO_MANY_REQUESTS],
    ['SUBTITLE_NOT_FOUND', StatusCodes.NOT_FOUND],
    ['USER_CONFIG_DELETED', StatusCodes.GONE],
    ['SUBTITLE_DOWNLOAD_FAILED', StatusCodes.FAILED_DEPENDENCY],
    ['SUBTITLE_SYNC_PENDING', StatusCodes.CONFLICT],
  ])(
    'answers the %s subtitle message with status %i',
    (memberName, statusCode) => {
      expect(SubtitleMessage.item(memberName).statusCode).toBe(statusCode);
    },
  );

  it('answers no subtitle message with a status a player retries', () => {
    expect(
      [...SubtitleMessage.values]
        .map(
          subtitleMessage => SubtitleMessage.item(subtitleMessage).statusCode,
        )
        .filter(statusCode => MPV_RETRIED_STATUS_CODES.includes(statusCode)),
    ).toEqual([StatusCodes.TOO_MANY_REQUESTS]);
  });
});
