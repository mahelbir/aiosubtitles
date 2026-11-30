import {describe, expect, it} from 'vitest';
import {ConfidenceWord} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {orderSubtitleRows} from '../../../src/lib/stremio-row/order-subtitle-rows.js';
import {makeRankedRow} from '../../helpers/stremio-row.js';

const SHUFFLE_SEED = 20261117;
const SHUFFLE_ROUNDS = 20;
const NO_LIMIT = 30;

const makeSeededRandom = seed => {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = state;
    mixed = Math.imul(mixed ^ (mixed >>> 15), mixed | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
};

const shuffleWith = (rows, random) => {
  const shuffled = [...rows];
  for (let index = shuffled.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(random() * (index + 1));
    [shuffled[index], shuffled[swapIndex]] = [
      shuffled[swapIndex],
      shuffled[index],
    ];
  }
  return shuffled;
};

const urlCodesOf = rows => rows.map(row => row.urlCode);

describe('orderSubtitleRows', () => {
  it('puts every row of an earlier user language before any row of a later one', () => {
    const rankedRows = [
      makeRankedRow({urlCode: 'eng-high', languageCode: 'eng', totalScore: 90}),
      makeRankedRow({urlCode: 'tur-low', languageCode: 'tur', totalScore: 10}),
      makeRankedRow({urlCode: 'eng-low', languageCode: 'eng', totalScore: 5}),
      makeRankedRow({urlCode: 'tur-high', languageCode: 'tur', totalScore: 50}),
    ];

    const orderedRows = orderSubtitleRows({
      rankedRows,
      languageCodes: ['tur', 'eng'],
      subtitleLanguageLimit: NO_LIMIT,
    });

    expect(orderedRows.map(row => row.languageCode)).toEqual([
      'tur',
      'tur',
      'eng',
      'eng',
    ]);
  });

  it('drops a row whose language is not in the user language list', () => {
    const rankedRows = [
      makeRankedRow({urlCode: 'tur-1', languageCode: 'tur', totalScore: 10}),
      makeRankedRow({urlCode: 'fre-1', languageCode: 'fre', totalScore: 99}),
      makeRankedRow({urlCode: 'eng-1', languageCode: 'eng', totalScore: 10}),
    ];

    const orderedRows = orderSubtitleRows({
      rankedRows,
      languageCodes: ['tur', 'eng'],
      subtitleLanguageLimit: NO_LIMIT,
    });

    expect(urlCodesOf(orderedRows)).toEqual(['tur-1', 'eng-1']);
  });

  it('shows a language listed twice once, at its first position', () => {
    const rankedRows = [
      makeRankedRow({urlCode: 'eng-1', languageCode: 'eng', totalScore: 10}),
      makeRankedRow({urlCode: 'tur-1', languageCode: 'tur', totalScore: 10}),
      makeRankedRow({urlCode: 'tur-2', languageCode: 'tur', totalScore: 5}),
    ];

    const orderedRows = orderSubtitleRows({
      rankedRows,
      languageCodes: ['tur', 'eng', 'tur'],
      subtitleLanguageLimit: NO_LIMIT,
    });

    expect(urlCodesOf(orderedRows)).toEqual(['tur-1', 'tur-2', 'eng-1']);
  });

  it('ignores listed codes that match inherited object keys', () => {
    const rankedRows = [
      makeRankedRow({urlCode: 'eng-1', languageCode: 'eng', totalScore: 10}),
      makeRankedRow({urlCode: 'tur-1', languageCode: 'tur', totalScore: 10}),
    ];

    const orderedRows = orderSubtitleRows({
      rankedRows,
      languageCodes: ['constructor', 'toString', '__proto__', 'eng', 'tur'],
      subtitleLanguageLimit: NO_LIMIT,
    });

    expect(urlCodesOf(orderedRows)).toEqual(['eng-1', 'tur-1']);
  });

  it('skips a listed language that has no rows', () => {
    const rankedRows = [
      makeRankedRow({urlCode: 'tur-1', languageCode: 'tur', totalScore: 20}),
      makeRankedRow({urlCode: 'tur-2', languageCode: 'tur', totalScore: 10}),
    ];

    const orderedRows = orderSubtitleRows({
      rankedRows,
      languageCodes: ['ger', 'tur'],
      subtitleLanguageLimit: NO_LIMIT,
    });

    expect(urlCodesOf(orderedRows)).toEqual(['tur-1', 'tur-2']);
  });

  it('orders rows inside a language by total score from high to low', () => {
    const rankedRows = [
      makeRankedRow({urlCode: 'mid', languageCode: 'tur', totalScore: 40}),
      makeRankedRow({urlCode: 'top', languageCode: 'tur', totalScore: 80}),
      makeRankedRow({urlCode: 'low', languageCode: 'tur', totalScore: -5}),
    ];

    const orderedRows = orderSubtitleRows({
      rankedRows,
      languageCodes: ['tur'],
      subtitleLanguageLimit: NO_LIMIT,
    });

    expect(urlCodesOf(orderedRows)).toEqual(['top', 'mid', 'low']);
  });

  it('breaks a score tie by site download count from high to low', () => {
    const rankedRows = [
      makeRankedRow({
        urlCode: 'aaa',
        languageCode: 'tur',
        totalScore: 30,
        siteDownloadCount: 5,
      }),
      makeRankedRow({
        urlCode: 'bbb',
        languageCode: 'tur',
        totalScore: 30,
        siteDownloadCount: 500,
      }),
      makeRankedRow({
        urlCode: 'ccc',
        languageCode: 'tur',
        totalScore: 30,
        siteDownloadCount: 50,
      }),
    ];

    const orderedRows = orderSubtitleRows({
      rankedRows,
      languageCodes: ['tur'],
      subtitleLanguageLimit: NO_LIMIT,
    });

    expect(urlCodesOf(orderedRows)).toEqual(['bbb', 'ccc', 'aaa']);
  });

  it('treats a missing site download count as zero', () => {
    const rankedRows = [
      makeRankedRow({
        urlCode: 'aaa',
        languageCode: 'tur',
        totalScore: 30,
        siteDownloadCount: null,
      }),
      makeRankedRow({
        urlCode: 'bbb',
        languageCode: 'tur',
        totalScore: 30,
        siteDownloadCount: 1,
      }),
      makeRankedRow({
        urlCode: 'ccc',
        languageCode: 'tur',
        totalScore: 30,
        siteDownloadCount: 0,
      }),
    ];

    const orderedRows = orderSubtitleRows({
      rankedRows,
      languageCodes: ['tur'],
      subtitleLanguageLimit: NO_LIMIT,
    });

    expect(urlCodesOf(orderedRows)).toEqual(['bbb', 'aaa', 'ccc']);
  });

  it('breaks a score and download tie by url code ascending', () => {
    const rankedRows = [
      makeRankedRow({
        urlCode: 'ccc',
        languageCode: 'tur',
        totalScore: 30,
        siteDownloadCount: 7,
      }),
      makeRankedRow({
        urlCode: 'aaa',
        languageCode: 'tur',
        totalScore: 30,
        siteDownloadCount: 7,
      }),
      makeRankedRow({
        urlCode: 'bbb',
        languageCode: 'tur',
        totalScore: 30,
        siteDownloadCount: 7,
      }),
    ];

    const orderedRows = orderSubtitleRows({
      rankedRows,
      languageCodes: ['tur'],
      subtitleLanguageLimit: NO_LIMIT,
    });

    expect(urlCodesOf(orderedRows)).toEqual(['aaa', 'bbb', 'ccc']);
  });

  it('keeps only the top rows of each language up to the language limit', () => {
    const rankedRows = [
      makeRankedRow({urlCode: 'tur-3', languageCode: 'tur', totalScore: 10}),
      makeRankedRow({urlCode: 'eng-1', languageCode: 'eng', totalScore: 70}),
      makeRankedRow({urlCode: 'tur-1', languageCode: 'tur', totalScore: 90}),
      makeRankedRow({urlCode: 'eng-3', languageCode: 'eng', totalScore: 20}),
      makeRankedRow({urlCode: 'tur-2', languageCode: 'tur', totalScore: 50}),
      makeRankedRow({urlCode: 'eng-2', languageCode: 'eng', totalScore: 40}),
    ];

    const orderedRows = orderSubtitleRows({
      rankedRows,
      languageCodes: ['tur', 'eng'],
      subtitleLanguageLimit: 2,
    });

    expect(urlCodesOf(orderedRows)).toEqual([
      'tur-1',
      'tur-2',
      'eng-1',
      'eng-2',
    ]);
  });

  it('gives the same order for every shuffle of the same input', () => {
    const rankedRows = [
      makeRankedRow({
        urlCode: 'tur-a',
        languageCode: 'tur',
        totalScore: 30,
        siteDownloadCount: 7,
      }),
      makeRankedRow({
        urlCode: 'tur-b',
        languageCode: 'tur',
        totalScore: 30,
        siteDownloadCount: 7,
      }),
      makeRankedRow({
        urlCode: 'tur-c',
        languageCode: 'tur',
        totalScore: 30,
        siteDownloadCount: null,
      }),
      makeRankedRow({
        urlCode: 'tur-d',
        languageCode: 'tur',
        totalScore: 30,
        siteDownloadCount: 0,
      }),
      makeRankedRow({
        urlCode: 'tur-e',
        languageCode: 'tur',
        totalScore: 60,
        siteDownloadCount: 1,
      }),
      makeRankedRow({
        urlCode: 'eng-a',
        languageCode: 'eng',
        totalScore: 10,
        siteDownloadCount: 3,
      }),
      makeRankedRow({
        urlCode: 'eng-b',
        languageCode: 'eng',
        totalScore: 10,
        siteDownloadCount: 3,
      }),
      makeRankedRow({
        urlCode: 'eng-c',
        languageCode: 'eng',
        totalScore: 10,
        siteDownloadCount: 9,
      }),
      makeRankedRow({
        urlCode: 'fre-a',
        languageCode: 'fre',
        totalScore: 99,
        siteDownloadCount: 99,
      }),
    ];
    const expectedUrlCodes = [
      'tur-e',
      'tur-a',
      'tur-b',
      'tur-c',
      'eng-c',
      'eng-a',
      'eng-b',
    ];
    const random = makeSeededRandom(SHUFFLE_SEED);

    for (let round = 0; round < SHUFFLE_ROUNDS; round += 1) {
      const orderedRows = orderSubtitleRows({
        rankedRows: shuffleWith(rankedRows, random),
        languageCodes: ['tur', 'eng'],
        subtitleLanguageLimit: 4,
      });

      expect(urlCodesOf(orderedRows)).toEqual(expectedUrlCodes);
    }
  });

  it('leaves the input array unchanged', () => {
    const rankedRows = [
      makeRankedRow({urlCode: 'bbb', languageCode: 'tur', totalScore: 10}),
      makeRankedRow({urlCode: 'aaa', languageCode: 'tur', totalScore: 20}),
    ];
    const inputUrlCodes = urlCodesOf(rankedRows);

    orderSubtitleRows({
      rankedRows,
      languageCodes: ['tur'],
      subtitleLanguageLimit: 1,
    });

    expect(urlCodesOf(rankedRows)).toEqual(inputUrlCodes);
  });
});

describe('orderSubtitleRows with subtitle note placements', () => {
  const orderWith = (rankedRows, subtitleNotePlacements, limit = NO_LIMIT) =>
    urlCodesOf(
      orderSubtitleRows({
        rankedRows,
        languageCodes: ['tur'],
        subtitleLanguageLimit: limit,
        subtitleNotePlacements,
      }),
    );
  const makeTurkishRow = (urlCode, totalScore, noteFlags = {}) =>
    makeRankedRow({urlCode, languageCode: 'tur', totalScore, ...noteFlags});

  it('shows a noted row after every other row when nothing is stored', () => {
    expect(
      orderWith([
        makeTurkishRow('hi-exact', 1000, {isHearingImpaired: true}),
        makeTurkishRow('plain-weak', 5),
        makeTurkishRow('plain-close', 60),
      ]),
    ).toEqual(['plain-close', 'plain-weak', 'hi-exact']);
  });

  it('shows a noted row placed first before every other row', () => {
    expect(
      orderWith(
        [
          makeTurkishRow('plain-exact', 1000),
          makeTurkishRow('forced-weak', 5, {isForced: true}),
        ],
        {forced: 'first'},
      ),
    ).toEqual(['forced-weak', 'plain-exact']);
  });

  it('ranks a noted row placed normally by its score alone', () => {
    expect(
      orderWith(
        [
          makeTurkishRow('plain-weak', 5),
          makeTurkishRow('mt-close', 60, {isMachineTranslated: true}),
        ],
        {'machine-translated': 'normal'},
      ),
    ).toEqual(['mt-close', 'plain-weak']);
  });

  it('orders the rows inside one placement by score', () => {
    expect(
      orderWith([
        makeTurkishRow('mt-weak', 5, {isMachineTranslated: true}),
        makeTurkishRow('hi-close', 60, {isHearingImpaired: true}),
        makeTurkishRow('plain', 1),
      ]),
    ).toEqual(['plain', 'hi-close', 'mt-weak']);
  });

  it('leaves out a hidden row and fills the language limit with the next ones', () => {
    expect(
      orderWith(
        [
          makeTurkishRow('hi-top', 90, {isHearingImpaired: true}),
          makeTurkishRow('plain-1', 50),
          makeTurkishRow('plain-2', 40),
          makeTurkishRow('plain-3', 30),
        ],
        {'hearing-impaired': 'hide'},
        2,
      ),
    ).toEqual(['plain-1', 'plain-2']);
  });

  it('keeps a row whose source does not say whether it carries the note', () => {
    expect(
      orderWith(
        [
          makeTurkishRow('unknown', 10, {isHearingImpaired: null}),
          makeTurkishRow('not-hi', 5, {isHearingImpaired: false}),
        ],
        {'hearing-impaired': 'hide'},
      ),
    ).toEqual(['unknown', 'not-hi']);
  });

  it('hides a row when one of its notes is hidden and another is placed first', () => {
    expect(
      orderWith(
        [
          makeTurkishRow('hi-mt', 90, {
            isHearingImpaired: true,
            isMachineTranslated: true,
          }),
          makeTurkishRow('plain', 5),
        ],
        {'hearing-impaired': 'first', 'machine-translated': 'hide'},
      ),
    ).toEqual(['plain']);
  });

  it('shows a row last when one of its notes is placed last and another first', () => {
    expect(
      orderWith(
        [
          makeTurkishRow('hi-mt', 90, {
            isHearingImpaired: true,
            isMachineTranslated: true,
          }),
          makeTurkishRow('plain', 5),
        ],
        {'hearing-impaired': 'first', 'machine-translated': 'last'},
      ),
    ).toEqual(['plain', 'hi-mt']);
  });

  it('shows a row first when its other note is placed normally', () => {
    expect(
      orderWith(
        [
          makeTurkishRow('plain', 90),
          makeTurkishRow('hi-forced', 5, {
            isHearingImpaired: true,
            isForced: true,
          }),
        ],
        {'hearing-impaired': 'normal', forced: 'first'},
      ),
    ).toEqual(['hi-forced', 'plain']);
  });
});

describe('orderSubtitleRows with sync slots', () => {
  const SYNC_REFERENCE = {subtitleId: 'reference-id', urlCode: 'reference'};
  const REFERENCE_FAMILY_FIELDS = {
    confidenceWord: ConfidenceWord.EXACT,
    referenceComparison: {
      isSameTimeFamily: true,
      familyReferenceSubtitleIds: [SYNC_REFERENCE.subtitleId],
    },
  };

  const makeLanguageRows = languageCode =>
    Array.from({length: 15}, (_, rowIndex) =>
      makeRankedRow({
        urlCode: `${languageCode}-${String(rowIndex).padStart(2, '0')}`,
        languageCode,
        totalScore: 100 - rowIndex,
        ...(rowIndex % 3 === 0 ? {} : REFERENCE_FAMILY_FIELDS),
      }),
    );

  const orderWithSlots = ({
    rankedRows,
    syncReference = SYNC_REFERENCE,
    subtitleSyncLanguageLimit = 3,
    subtitleLanguageLimit = 15,
  }) =>
    orderSubtitleRows({
      rankedRows,
      languageCodes: ['tur', 'eng'],
      subtitleLanguageLimit,
      syncReference,
      subtitleSyncLanguageLimit,
    });

  it('puts the slots on top of each language and fills the rest of the cap with originals', () => {
    const orderedRows = orderWithSlots({
      rankedRows: [...makeLanguageRows('eng'), ...makeLanguageRows('tur')],
    });
    const turkishRows = orderedRows.filter(
      ({languageCode}) => languageCode === 'tur',
    );

    expect(orderedRows).toHaveLength(30);
    expect(urlCodesOf(turkishRows.slice(0, 3))).toEqual([
      'tur-00',
      'tur-03',
      'tur-06',
    ]);
    expect(turkishRows.slice(0, 3).every(({isSyncSlot}) => isSyncSlot)).toBe(
      true,
    );
    expect(urlCodesOf(turkishRows.slice(3))).toEqual(
      Array.from(
        {length: 12},
        (_, rowIndex) => `tur-${String(rowIndex).padStart(2, '0')}`,
      ),
    );
    expect(turkishRows.slice(3).some(({isSyncSlot}) => isSyncSlot)).toBe(false);
    expect(urlCodesOf(orderedRows.slice(15, 18))).toEqual([
      'eng-00',
      'eng-03',
      'eng-06',
    ]);
  });

  it('gives a cap below the sync limit only slots', () => {
    const orderedRows = orderWithSlots({
      rankedRows: makeLanguageRows('tur'),
      subtitleLanguageLimit: 2,
    });

    expect(urlCodesOf(orderedRows)).toEqual(['tur-00', 'tur-03']);
    expect(orderedRows.every(({isSyncSlot}) => isSyncSlot)).toBe(true);
  });

  it('gives the originals the whole cap without a reference', () => {
    const rankedRows = makeLanguageRows('tur');

    expect(orderWithSlots({rankedRows, syncReference: null})).toEqual(
      orderSubtitleRows({
        rankedRows,
        languageCodes: ['tur', 'eng'],
        subtitleLanguageLimit: 15,
      }),
    );
  });

  it('lists a CD-merged row only as a slot, never as an original row', () => {
    const mergedRow = makeRankedRow({
      urlCode: 'merged',
      languageCode: 'tur',
      totalScore: 200,
      sitePartFileIds: ['7002', '7003'],
    });
    const orderedRows = orderWithSlots({
      rankedRows: [mergedRow, ...makeLanguageRows('tur')],
    });

    expect(urlCodesOf(orderedRows.slice(0, 3))).toEqual([
      'merged',
      'tur-00',
      'tur-03',
    ]);
    expect(
      orderedRows.filter(({urlCode}) => urlCode === 'merged'),
    ).toMatchObject([{isSyncSlot: true}]);
    expect(orderedRows).toHaveLength(15);
  });

  it('lists no CD-merged row at all without a reference', () => {
    const orderedRows = orderWithSlots({
      rankedRows: [
        makeRankedRow({
          urlCode: 'merged',
          languageCode: 'tur',
          sitePartFileIds: ['7002', '7003'],
        }),
        makeRankedRow({urlCode: 'plain', languageCode: 'tur'}),
      ],
      syncReference: null,
    });

    expect(urlCodesOf(orderedRows)).toEqual(['plain']);
  });

  it('gives no slot to a hidden row', () => {
    const orderedRows = orderSubtitleRows({
      rankedRows: [
        makeRankedRow({
          urlCode: 'mt',
          languageCode: 'tur',
          isMachineTranslated: true,
        }),
        makeRankedRow({urlCode: 'plain', languageCode: 'tur'}),
      ],
      languageCodes: ['tur'],
      subtitleLanguageLimit: 15,
      subtitleNotePlacements: {'machine-translated': 'hide'},
      syncReference: SYNC_REFERENCE,
      subtitleSyncLanguageLimit: 3,
    });

    expect(urlCodesOf(orderedRows)).toEqual(['plain', 'plain']);
    expect(orderedRows.map(({isSyncSlot}) => isSyncSlot === true)).toEqual([
      true,
      false,
    ]);
  });
});
