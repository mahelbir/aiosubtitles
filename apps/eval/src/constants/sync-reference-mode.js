import {Enum} from 'enum-plus';

export const SyncReferenceMode = Enum({
  TRUTH: {value: 'truth', label: 'truth'},
  FITS_TEXT: {value: 'fits-text', label: 'fits-text'},
  TIER_2: {value: 'tier-2', label: 'tier-2'},
  TIER_3: {value: 'tier-3', label: 'tier-3'},
  EXACT_NAME: {value: 'exact-name', label: 'exact-name'},
  CONSENSUS: {value: 'consensus', label: 'consensus'},
});
