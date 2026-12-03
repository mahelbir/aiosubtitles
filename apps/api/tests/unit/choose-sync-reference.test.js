import {describe, expect, it} from 'vitest';
import {toStreamNameKey} from '@repo/subtitle-core/release-name/release-name-key.js';
import {resolveSyncReference} from '../../src/lib/subtitle-sync/choose-sync-reference.js';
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
    isCandidateLinked: true,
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

const readSyncReference = ({
  candidates,
  videoContext,
  isReferenceDownloadAllowed = () => true,
}) =>
  resolveSyncReference({candidates, videoContext, isReferenceDownloadAllowed})
    .syncReference;

const choose = candidates =>
  readSyncReference({candidates, videoContext: VIDEO_CONTEXT});

describe('resolveSyncReference by hash', () => {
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

describe('resolveSyncReference by exact release name', () => {
  const STREAM_FILENAME = 'The.Matrix.1999.1080p.BluRay.x264-GROUP.mkv';
  const MATCHING_RELEASE_NAME = 'The Matrix 1999 1080p BluRay x264-GROUP';

  const toNameContext = (videoFilename, overrides = {}) => ({
    ...VIDEO_CONTEXT,
    videoHash: null,
    streamNameKey: toStreamNameKey(videoFilename),
    ...overrides,
  });

  const makeNameMatch = (subtitleId, overrides = {}) =>
    makeFileCandidate(subtitleId, {
      releaseNames: ['Unrelated.Release-OTHER', MATCHING_RELEASE_NAME],
      ...overrides,
    });

  const makeUnstoredNameMatch = (subtitleId, overrides = {}) =>
    makeNameMatch(subtitleId, {
      fileSubtitleId: null,
      fileFacts: null,
      ...overrides,
    });

  const chooseByName = (candidates, videoFilename = STREAM_FILENAME) =>
    readSyncReference({
      candidates,
      videoContext: toNameContext(videoFilename),
    });

  it('picks a single stored exact match without a hash', () => {
    expect(chooseByName([makeNameMatch('named')])).toEqual({
      subtitleId: 'named',
      urlCode: 'named-code',
    });
  });

  it('picks the corroborated hash match before an exact match', () => {
    expect(
      readSyncReference({
        candidates: [
          makeNameMatch('named', {
            fileFacts: {
              contentKey: 'named-content',
              isFileValid: true,
              cueCount: 900,
            },
          }),
          makeHashMatch('reference'),
          makeCorroborator('copy', ['reference']),
        ],
        videoContext: toNameContext(STREAM_FILENAME, {videoHash: VIDEO_HASH}),
      }),
    ).toEqual({subtitleId: 'reference', urlCode: 'reference-code'});
  });

  it('falls back to the exact match when no hash match is corroborated', () => {
    expect(
      readSyncReference({
        candidates: [makeHashMatch('reference'), makeNameMatch('named')],
        videoContext: toNameContext(STREAM_FILENAME, {videoHash: VIDEO_HASH}),
      }),
    ).toEqual({subtitleId: 'named', urlCode: 'named-code'});
  });

  it('matches a torrent title only on an equal key', () => {
    const torrentTitle = 'The Matrix (1999) [1080p] [BluRay] [5.1] [YTS.MX]';
    const candidates = [
      makeFileCandidate('longer', {
        releaseNames: [
          'The Matrix (1999) [1080p] [BluRay] [5.1] [YTS.MX] [EN]',
        ],
      }),
      makeFileCandidate('shorter', {
        releaseNames: ['The Matrix (1999) [1080p] [BluRay]'],
      }),
    ];

    expect(chooseByName(candidates, torrentTitle)).toBeNull();
    expect(
      chooseByName(
        [
          ...candidates,
          makeFileCandidate('equal', {
            releaseNames: ['the.matrix.1999.1080p.bluray.5.1.yts.mx.srt'],
          }),
        ],
        torrentTitle,
      ),
    ).toEqual({subtitleId: 'equal', urlCode: 'equal-code'});
  });

  it('gives no name reference for a meaningless or missing filename', () => {
    const candidates = [
      makeNameMatch('video', {releaseNames: ['video.mp4']}),
      makeNameMatch('named'),
    ];

    expect(chooseByName(candidates, 'video.mp4')).toBeNull();
    expect(chooseByName(candidates, null)).toBeNull();
  });

  it('never picks a site pack, a candidate with site parts or a stored file that is not a valid own file', () => {
    expect(
      chooseByName([
        makeNameMatch('pack', {isSitePack: true}),
        makeNameMatch('merged', {sitePartFileIds: ['7002', '7003']}),
        makeUnstoredNameMatch('unstored-pack', {isSitePack: true}),
        makeUnstoredNameMatch('unstored-merged', {
          sitePartFileIds: ['7002', '7003'],
        }),
        makeNameMatch('inner', {fileSubtitleId: 'pack-inner'}),
        makeNameMatch('invalid', {
          fileFacts: {
            contentKey: 'invalid-content',
            isFileValid: false,
            cueCount: 900,
          },
        }),
      ]),
    ).toBeNull();
  });

  it('never picks a credential-scoped hit the video does not link', () => {
    expect(
      chooseByName([makeNameMatch('scoped', {isCandidateLinked: false})]),
    ).toBeNull();
  });

  it('orders exact matches by stored cue count, then url code', () => {
    const withCueCount = (subtitleId, cueCount) =>
      makeNameMatch(subtitleId, {
        fileFacts: {
          contentKey: `${subtitleId}-content`,
          isFileValid: true,
          cueCount,
        },
      });

    expect(
      chooseByName([
        withCueCount('short', 100),
        withCueCount('long-b', 300),
        withCueCount('long-a', 300),
      ]),
    ).toEqual({subtitleId: 'long-a', urlCode: 'long-a-code'});
  });

  it('picks an unstored linked exact match when no stored one exists', () => {
    expect(
      chooseByName([
        makeUnstoredNameMatch('unstored'),
        makeFileCandidate('other', {releaseNames: ['Unrelated.Release-OTHER']}),
      ]),
    ).toEqual({subtitleId: 'unstored', urlCode: 'unstored-code'});
  });

  it('picks a stored exact match before an unstored one', () => {
    expect(
      chooseByName([
        makeUnstoredNameMatch('a-unstored'),
        makeNameMatch('named'),
      ]),
    ).toEqual({subtitleId: 'named', urlCode: 'named-code'});
  });

  it('orders stored matches by cue count and url code, then unstored ones by url code', () => {
    const withCueCount = (subtitleId, cueCount) =>
      makeNameMatch(subtitleId, {
        fileFacts: {
          contentKey: `${subtitleId}-content`,
          isFileValid: true,
          cueCount,
        },
      });
    const listOrder = candidates => {
      const chosenIds = [];
      let remainingCandidates = candidates;
      for (;;) {
        const syncReference = chooseByName(remainingCandidates);
        if (syncReference === null) {
          return chosenIds;
        }
        chosenIds.push(syncReference.subtitleId);
        remainingCandidates = remainingCandidates.filter(
          ({subtitleId}) => subtitleId !== syncReference.subtitleId,
        );
      }
    };

    expect(
      listOrder([
        makeUnstoredNameMatch('unstored-b'),
        withCueCount('short', 100),
        makeUnstoredNameMatch('unstored-a'),
        withCueCount('long-b', 300),
        withCueCount('long-a', 300),
      ]),
    ).toEqual(['long-a', 'long-b', 'short', 'unstored-a', 'unstored-b']);
  });

  it('never picks an unstored match whose download the background refuses', () => {
    const refusedCandidates = [];

    expect(
      readSyncReference({
        candidates: [makeUnstoredNameMatch('refused')],
        videoContext: toNameContext(STREAM_FILENAME),
        isReferenceDownloadAllowed: candidate => {
          refusedCandidates.push(candidate.subtitleId);
          return false;
        },
      }),
    ).toBeNull();
    expect(refusedCandidates).toEqual(['refused']);
  });

  it('never picks an unstored match the video does not link', () => {
    expect(
      chooseByName([
        makeUnstoredNameMatch('scoped', {isCandidateLinked: false}),
      ]),
    ).toBeNull();
  });

  it('picks the corroborated hash match before an unstored exact match', () => {
    expect(
      readSyncReference({
        candidates: [
          makeUnstoredNameMatch('a-unstored'),
          makeHashMatch('reference'),
          makeCorroborator('copy', ['reference']),
        ],
        videoContext: toNameContext(STREAM_FILENAME, {videoHash: VIDEO_HASH}),
      }),
    ).toEqual({subtitleId: 'reference', urlCode: 'reference-code'});
  });
});

describe('resolveSyncReference comparisons', () => {
  const NAME_CONTEXT = {
    ...VIDEO_CONTEXT,
    streamNameKey: toStreamNameKey('The.Matrix.1999.1080p.BluRay.x264-AAA.mkv'),
  };
  const NAME_FAMILY_COMPARISON = {
    isSameTimeFamily: true,
    familyReferenceSubtitleIds: ['named'],
  };

  const makeNamed = () =>
    makeFileCandidate('named', {
      releaseNames: ['The.Matrix.1999.1080p.BluRay.x264-AAA'],
    });

  const makeNameFamilyMember = () =>
    makeFileCandidate('name-family', {
      referenceComparison: null,
      nameTierReferenceComparison: NAME_FAMILY_COMPARISON,
    });

  const resolveByName = candidates =>
    resolveSyncReference({
      candidates,
      videoContext: NAME_CONTEXT,
      isReferenceDownloadAllowed: () => true,
    });

  it('keeps the hash comparisons when tier 1 wins', () => {
    const candidates = [
      makeHashMatch('reference'),
      makeCorroborator('copy', ['reference']),
      makeNamed(),
      makeNameFamilyMember(),
    ];

    expect(resolveByName(candidates)).toEqual({
      syncReference: {subtitleId: 'reference', urlCode: 'reference-code'},
      candidates,
      isHashReference: true,
    });
  });

  it('reads the exact-name comparisons when the name tier wins', () => {
    const {syncReference, candidates, isHashReference} = resolveByName([
      makeHashMatch('reference'),
      makeNamed(),
      makeNameFamilyMember(),
    ]);

    expect(syncReference).toEqual({subtitleId: 'named', urlCode: 'named-code'});
    expect(isHashReference).toBe(false);
    expect(candidates.at(-1).referenceComparison).toEqual(
      NAME_FAMILY_COMPARISON,
    );
  });

  it('puts no candidate in the family of an unstored name reference', () => {
    const {syncReference, candidates} = resolveByName([
      makeFileCandidate('named', {
        releaseNames: ['The.Matrix.1999.1080p.BluRay.x264-AAA'],
        fileSubtitleId: null,
        fileFacts: null,
        nameTierReferenceComparison: null,
      }),
      makeFileCandidate('stored', {
        referenceComparison: NAME_FAMILY_COMPARISON,
        nameTierReferenceComparison: null,
      }),
    ]);

    expect(syncReference).toEqual({subtitleId: 'named', urlCode: 'named-code'});
    expect(
      candidates.map(({referenceComparison}) => referenceComparison),
    ).toEqual([null, null]);
  });

  it('keeps the candidates without any reference', () => {
    const candidates = [makeNameFamilyMember()];

    expect(resolveByName(candidates)).toEqual({
      syncReference: null,
      candidates,
      isHashReference: false,
    });
  });
});
