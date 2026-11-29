import {describe, expect, it} from 'vitest';
import {
  ADDON_FEEDBACK_URL,
  ADDON_MANIFEST_VERSION,
  ADDON_NAME,
  ADDON_REPOSITORY_URL,
} from '../src/constants/app.js';

describe('ADDON_NAME', () => {
  it('is the name the manifest and the source User-Agent carry', () => {
    expect(ADDON_NAME).toBe('AIOSubtitles');
  });
});

describe('ADDON_MANIFEST_VERSION', () => {
  it('is the semver release the manifest and the source User-Agent carry', () => {
    expect(ADDON_MANIFEST_VERSION).toBe('1.0.0');
  });
});

describe('ADDON_FEEDBACK_URL', () => {
  it('opens the issue form picker of the repository', () => {
    expect(ADDON_FEEDBACK_URL).toBe(
      `${ADDON_REPOSITORY_URL}/issues/new/choose`,
    );
  });
});
