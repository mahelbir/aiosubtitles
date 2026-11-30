import {Enum} from 'enum-plus';

export const SUBTITLE_SYNC_METHOD_VERSION = 1;

export const SubtitleSyncVerdict = Enum({
  SYNCED: {value: 'synced'},
  UNSYNCED: {value: 'unsynced'},
});

export const SubtitleSyncState = Enum({
  SYNCED: {value: 'synced', label: 'Synced'},
  SYNCING: {value: 'syncing', label: 'Syncing'},
  UNSYNCED: {value: 'unsynced', label: 'Unsynced'},
});
