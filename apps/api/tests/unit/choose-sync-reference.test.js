import {describe, expect, it} from 'vitest';
import {chooseSyncReference} from '../../src/lib/subtitle-sync/choose-sync-reference.js';
import {makeRankedRow} from '../helpers/stremio-row.js';

const VIDEO_HASH = '8e245d9679d31e12';
const VIDEO_CONTEXT = {
  videoId: 'tt0133093',
  videoHash: VIDEO_HASH,
  videoRelease: null,
  catalogSeason: null,
  catalogEpisode: null,
};

const makeFileCandidate = (subtitleId, overrides = {}) =>
  makeRankedRow({
    subtitleId,
    fileSubtitleId: subtitleId,
    urlCode: `${subtitleId}-code`,
    fileFacts: {
      contentKey: `${subtitleId}-content`,
      isFileValid: true,
      cueCount: 100,
    },
    ...overrides,
  });

const makeHashMatch = (subtitleId, overrides = {}) =>
  makeFileCandidate(subtitleId, {
    hashMatchVideoHashes: [VIDEO_HASH],
    ...overrides,
  });

const makeCorroborator = (subtitleId, referenceSubtitleIds, overrides = {}) =>
  makeFileCandidate(subtitleId, {
    referenceComparison: {
      isSameTimeFamily: true,
      familyReferenceSubtitleIds: referenceSubtitleIds,
    },
    ...overrides,
  });

const choose = candidates =>
  chooseSyncReference({candidates, videoContext: VIDEO_CONTEXT});

describe('chooseSyncReference', () => {
  it('picks a hash match that another candidate corroborates', () => {
    expect(
      choose([
        makeHashMatch('reference'),
        makeCorroborator('copy', ['reference']),
      ]),
    ).toEqual({subtitleId: 'reference', urlCode: 'reference-code'});
  });

  it('never picks a CD-merged candidate, even with a hash match', () => {
    expect(
      choose([
        makeHashMatch('merged', {sitePartFileIds: ['7002', '7003']}),
        makeCorroborator('copy', ['merged']),
      ]),
    ).toBeNull();
  });

  it('never counts a CD-merged file as a corroborator', () => {
    expect(
      choose([
        makeHashMatch('reference'),
        makeCorroborator('merged', ['reference'], {
          sitePartFileIds: ['7002', '7003'],
        }),
      ]),
    ).toBeNull();
  });

  it('picks none without a corroborating candidate', () => {
    expect(
      choose([makeHashMatch('reference'), makeFileCandidate('plain')]),
    ).toBeNull();
  });

  it('picks none when the only corroborator holds the same content', () => {
    expect(
      choose([
        makeHashMatch('reference'),
        makeCorroborator('copy', ['reference'], {
          fileFacts: {
            contentKey: 'reference-content',
            isFileValid: true,
            cueCount: 100,
          },
        }),
      ]),
    ).toBeNull();
  });

  it('counts one stored file once however many rows carry it', () => {
    const corroborator = makeCorroborator('inner', ['second']);
    expect(
      choose([
        makeHashMatch('first'),
        makeHashMatch('second'),
        makeCorroborator('copy', ['first']),
        corroborator,
        {...corroborator, subtitleId: 'pack', isSitePack: true},
      ]),
    ).toEqual({subtitleId: 'first', urlCode: 'first-code'});
  });

  it('never picks a pack, an invalid file or an unverified hash match', () => {
    expect(
      choose([
        makeHashMatch('pack', {isSitePack: true}),
        makeHashMatch('invalid', {
          fileFacts: {
            contentKey: 'invalid-content',
            isFileValid: false,
            cueCount: 100,
          },
        }),
        makeFileCandidate('other-hash', {
          hashMatchVideoHashes: ['0123456789abcdef'],
        }),
        makeCorroborator('copy', ['pack', 'invalid', 'other-hash']),
      ]),
    ).toBeNull();
  });

  it('orders by corroborators, then stored cue count, then url code', () => {
    const corroborators = [
      makeCorroborator('copy-1', ['few', 'short', 'long-b', 'long-a']),
      makeCorroborator('copy-2', ['short', 'long-b', 'long-a']),
    ];
    const withCueCount = (subtitleId, cueCount) =>
      makeHashMatch(subtitleId, {
        fileFacts: {
          contentKey: `${subtitleId}-content`,
          isFileValid: true,
          cueCount,
        },
      });

    expect(
      choose([
        withCueCount('few', 900),
        withCueCount('short', 100),
        withCueCount('long-b', 300),
        withCueCount('long-a', 300),
        ...corroborators,
      ]),
    ).toEqual({subtitleId: 'long-a', urlCode: 'long-a-code'});
  });
});
