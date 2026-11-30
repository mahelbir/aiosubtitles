import {describe, expect, it} from 'vitest';
import {ConfidenceWord} from '@repo/subtitle-core/constants/subtitle-core-enums.js';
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

  it('skips Exact, reference, machine translated and account-hidden rows', () => {
    const rows = [
      makeRankedRow({urlCode: 'exact', confidenceWord: ConfidenceWord.EXACT}),
      makeRankedRow({urlCode: REFERENCE.urlCode}),
      makeRankedRow({urlCode: 'bound-pack', fileSubtitleId: 'reference-id'}),
      makeRankedRow({urlCode: 'machine', isMachineTranslated: true}),
      makeRankedRow({urlCode: 'hidden', isAccountHidden: true}),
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
});
