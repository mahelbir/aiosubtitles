import {Enum} from 'enum-plus';
import {StatusCodes} from 'http-status-codes';

export const SubtitleNotice = Enum({
  OPENSUBTITLES_ACCOUNT: {
    value: 'opensubtitles-account',
    label: 'Add an OpenSubtitles account to see {hiddenSubtitleCount} more',
    noticeFileText: 'Add an OpenSubtitles account to see more subtitles.',
  },
  OPENSUBTITLES_ACCOUNT_FIX: {
    value: 'opensubtitles-account-fix',
    label: 'Fix your OpenSubtitles account to see {hiddenSubtitleCount} more',
    noticeFileText: 'Fix your OpenSubtitles account to see more subtitles.',
  },
});

export const SubtitleMessage = Enum({
  RATE_LIMITED: {
    value: 'rate-limited',
    statusCode: StatusCodes.TOO_MANY_REQUESTS,
  },
  SUBTITLE_NOT_FOUND: {
    value: 'subtitle-not-found',
    statusCode: StatusCodes.NOT_FOUND,
  },
  USER_CONFIG_DELETED: {
    value: 'user-config-deleted',
    statusCode: StatusCodes.GONE,
  },
  SUBTITLE_DOWNLOAD_FAILED: {
    value: 'subtitle-download-failed',
    statusCode: StatusCodes.FAILED_DEPENDENCY,
  },
  SUBTITLE_SYNC_PENDING: {
    value: 'subtitle-sync-pending',
    statusCode: StatusCodes.CONFLICT,
  },
});
