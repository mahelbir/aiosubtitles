import {sha256} from 'melperjs/node';

export const URL_CODE_PATTERN = /^[\da-f]{64}$/;

export const computeUrlCode = ({
  subtitleSource,
  siteFileId,
  archiveEntryPath,
}) => sha256(`${subtitleSource}\n${siteFileId}\n${archiveEntryPath ?? ''}`);
