import {describe, expect, it} from 'vitest';
import {toReleaseNameKey} from '../../src/release-name/release-name-key.js';

describe('toReleaseNameKey', () => {
  it('lower-cases, drops one media extension and joins separators with one space', () => {
    expect(toReleaseNameKey('Show.S03E16.1080p.BluRay.x264-GRP.mkv')).toBe(
      'show s03e16 1080p bluray x264 grp',
    );
  });
  it('drops a subtitle extension', () => {
    expect(toReleaseNameKey('Movie_2014__WEB-DL.srt')).toBe(
      'movie 2014 web dl',
    );
  });
  it('drops any extension of the shared release file list', () => {
    expect(toReleaseNameKey('Clip.M4V')).toBe('clip');
  });
  it('keeps an extension that is not at the end', () => {
    expect(toReleaseNameKey('a.mkv.b')).toBe('a mkv b');
  });
  it('gives an empty key for a name with no letters or digits', () => {
    expect(toReleaseNameKey(' ..-- ')).toBe('');
  });
});
