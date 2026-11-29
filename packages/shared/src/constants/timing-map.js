import {Enum} from 'enum-plus';

export const TimingMapKind = Enum({
  IDENTITY: {value: 'identity'},
  SHIFT: {value: 'shift'},
  RATIO: {value: 'ratio'},
  PIECES: {value: 'pieces'},
});
