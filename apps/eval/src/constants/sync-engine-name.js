import {Enum} from 'enum-plus';

export const SyncEngineName = Enum({
  OWN_SPLIT: {value: 'own-split', label: 'own-split', binaryOption: null},
  ALASS: {value: 'alass', label: 'alass', binaryOption: 'alass-binary'},
  LAPSE: {value: 'lapse', label: 'lapse', binaryOption: 'lapse-binary'},
});

export const SYNC_ENGINE_OPTIONS = SyncEngineName.toList({
  extra: syncEngine => ({binaryOption: syncEngine.raw.binaryOption}),
});
