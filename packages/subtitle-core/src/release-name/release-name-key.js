import {dropFileExtension} from './name-tokens.js';

const RELEASE_NAME_KEY_SEPARATOR_PATTERN = /[^a-z0-9]+/gu;

export const toReleaseNameKey = releaseName =>
  dropFileExtension(releaseName.toLowerCase())
    .replaceAll(RELEASE_NAME_KEY_SEPARATOR_PATTERN, ' ')
    .trim();
