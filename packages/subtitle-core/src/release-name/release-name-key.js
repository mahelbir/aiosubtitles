const RELEASE_NAME_KEY_EXTENSION_PATTERN =
  /\.(?:mkv|mp4|avi|srt|ass|vtt|sub)$/u;
const RELEASE_NAME_KEY_SEPARATOR_PATTERN = /[^a-z0-9]+/gu;

export const toReleaseNameKey = releaseName =>
  releaseName
    .toLowerCase()
    .replace(RELEASE_NAME_KEY_EXTENSION_PATTERN, '')
    .replaceAll(RELEASE_NAME_KEY_SEPARATOR_PATTERN, ' ')
    .trim();
