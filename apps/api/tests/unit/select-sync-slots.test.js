import {describe, expect, it} from 'vitest';
import {ConfidenceWord} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
import {hasSiteParts} from '../../src/lib/subtitle-store/site-parts.js';
import {selectSyncSlots} from '../../src/lib/subtitle-sync/select-sync-slots.js';
import {makeRankedRow} from '../helpers/stremio-row.js';

const REFERENCE = {subtitleId: 'reference-id', urlCode: 'reference-code'};

const makeRows = (rowCount, overrides = {}) =>
  Array.from({length: rowCount}, (_, rowIndex) =>
    makeRankedRow({
      subtitleId: `subtitle-${rowIndex}`,
      fileSubtitleId: null,
      urlCode: `code-${rowIndex}`,
      ...overrides,
    }),
  );

const urlCodesOf = rows => rows.map(({urlCode}) => urlCode);

describe('selectSyncSlots', () => {
  it('takes the first eligible rows in list order up to the sync limit', () => {
    const slotRows = selectSyncSlots({
      rows: makeRows(5),
      reference: REFERENCE,
      subtitleSyncLanguageLimit: 3,
      subtitleLanguageLimit: 15,
    });

    expect(urlCodesOf(slotRows)).toEqual(['code-0', 'code-1', 'code-2']);
  });

  it('holds the slot count under the row cap', () => {
    const slotRows = selectSyncSlots({
      rows: makeRows(5),
      reference: REFERENCE,
      subtitleSyncLanguageLimit: 3,
      subtitleLanguageLimit: 2,
    });

    expect(urlCodesOf(slotRows)).toEqual(['code-0', 'code-1']);
  });

  it('gives fewer slots when fewer rows are eligible', () => {
    const slotRows = selectSyncSlots({
      rows: makeRows(1),
      reference: REFERENCE,
      subtitleSyncLanguageLimit: 3,
      subtitleLanguageLimit: 15,
    });

    expect(urlCodesOf(slotRows)).toEqual(['code-0']);
  });

  it('gives no slot without a reference', () => {
    expect(
      selectSyncSlots({
        rows: makeRows(5),
        reference: null,
        subtitleSyncLanguageLimit: 3,
        subtitleLanguageLimit: 15,
      }),
    ).toEqual([]);
  });

  it('gives an uploaded machine translated row a slot and an AI translation row none', () => {
    const slotRows = selectSyncSlots({
      rows: [
        makeRankedRow({urlCode: 'uploaded-machine', isMachineTranslated: true}),
        makeRankedRow({
          urlCode: 'ai-translation',
          siteFileId: 'ai:tt0133093:en',
          isMachineTranslated: true,
        }),
      ],
      reference: REFERENCE,
      subtitleSyncLanguageLimit: 5,
      subtitleLanguageLimit: 15,
      canDownloadInBackground: ({siteFileId}) => !siteFileId.startsWith('ai:'),
    });

    expect(urlCodesOf(slotRows)).toEqual(['uploaded-machine']);
  });

  it('skips the reference and its time family', () => {
    const rows = [
      makeRankedRow({
        urlCode: 'family',
        confidenceWord: ConfidenceWord.EXACT,
        referenceComparison: {
          isSameTimeFamily: true,
          familyReferenceSubtitleIds: [REFERENCE.subtitleId],
        },
      }),
      makeRankedRow({urlCode: REFERENCE.urlCode}),
      makeRankedRow({urlCode: 'bound-pack', fileSubtitleId: 'reference-id'}),
      makeRankedRow({urlCode: 'close', confidenceWord: ConfidenceWord.CLOSE}),
      makeRankedRow({urlCode: 'pack', isSitePack: true}),
    ];

    const slotRows = selectSyncSlots({
      rows,
      reference: REFERENCE,
      subtitleSyncLanguageLimit: 5,
      subtitleLanguageLimit: 15,
    });

    expect(urlCodesOf(slotRows)).toEqual(['close', 'pack']);
  });

  it('gives a CD-merged row a slot even in the reference time family', () => {
    const slotRows = selectSyncSlots({
      rows: [
        makeRankedRow({
          urlCode: 'merged-family',
          sitePartFileIds: ['7002', '7003'],
          referenceComparison: {
            isSameTimeFamily: true,
            familyReferenceSubtitleIds: [REFERENCE.subtitleId],
          },
        }),
      ],
      reference: REFERENCE,
      subtitleSyncLanguageLimit: 5,
      subtitleLanguageLimit: 15,
    });

    expect(urlCodesOf(slotRows)).toEqual(['merged-family']);
  });

  it('reads whether a row has site parts', () => {
    expect(hasSiteParts(makeRankedRow({sitePartFileIds: ['1', '2']}))).toBe(
      true,
    );
    expect(hasSiteParts(makeRankedRow())).toBe(false);
  });

  it('gives a slot to an Exact row of another hash match family', () => {
    const slotRows = selectSyncSlots({
      rows: [
        makeRankedRow({
          urlCode: 'other-family',
          confidenceWord: ConfidenceWord.EXACT,
          referenceComparison: {
            isSameTimeFamily: true,
            familyReferenceSubtitleIds: ['other-reference-id'],
          },
        }),
        makeRankedRow({
          urlCode: 'other-hash-match',
          confidenceWord: ConfidenceWord.EXACT,
          hashMatchVideoHashes: ['8e245d9679d31e12'],
        }),
      ],
      reference: REFERENCE,
      subtitleSyncLanguageLimit: 5,
      subtitleLanguageLimit: 15,
    });

    expect(urlCodesOf(slotRows)).toEqual(['other-family', 'other-hash-match']);
  });
});
