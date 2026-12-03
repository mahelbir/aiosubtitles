import {describe, expect, it} from 'vitest';
import {
  hasReleaseNameKey,
  toReleaseNameKey,
  toStreamNameKey,
} from '../../src/release-name/release-name-key.js';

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

describe('toStreamNameKey', () => {
  it('gives the release name key of a meaningful stream name', () => {
    expect(toStreamNameKey('Show.S03E16.1080p.BluRay.x264-GRP.mkv')).toBe(
      'show s03e16 1080p bluray x264 grp',
    );
  });
  it.each([
    ['a missing name', null],
    ['an undefined name', undefined],
    ['a meaningless name', 'video.mkv'],
    ['a name whose key is empty', 'Фильм Сериал.mkv'],
  ])('gives no key for %s', (_label, streamFileName) => {
    expect(toStreamNameKey(streamFileName)).toBeNull();
  });
});

describe('hasReleaseNameKey', () => {
  const streamNameKey = 'show s03e16 1080p bluray x264 grp';

  it('matches when one release name has the stream name key', () => {
    expect(
      hasReleaseNameKey(
        ['Other.Release.720p', 'show_s03e16_1080p_BluRay_x264-GRP.srt'],
        streamNameKey,
      ),
    ).toBe(true);
  });
  it('misses when no release name has the stream name key', () => {
    expect(
      hasReleaseNameKey(
        ['Show.S03E16.720p.WEB-DL.x264-GRP.srt', 'Other.Release'],
        streamNameKey,
      ),
    ).toBe(false);
  });
  it('misses for no release names', () => {
    expect(hasReleaseNameKey([], streamNameKey)).toBe(false);
  });
});
