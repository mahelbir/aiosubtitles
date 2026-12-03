import {isMeaninglessName} from './meaningless-name.js';
import {dropFileExtension} from './name-tokens.js';

const RELEASE_NAME_KEY_SEPARATOR_PATTERN = /[^a-z0-9]+/gu;

export const toReleaseNameKey = releaseName =>
  dropFileExtension(releaseName.toLowerCase())
    .replaceAll(RELEASE_NAME_KEY_SEPARATOR_PATTERN, ' ')
    .trim();

export const toStreamNameKey = streamFileName => {
  if (streamFileName == null || isMeaninglessName(streamFileName)) {
    return null;
  }
  const streamNameKey = toReleaseNameKey(streamFileName);
  return streamNameKey === '' ? null : streamNameKey;
};

export const hasReleaseNameKey = (releaseNames, streamNameKey) =>
  releaseNames.some(
    releaseName => toReleaseNameKey(releaseName) === streamNameKey,
  );
