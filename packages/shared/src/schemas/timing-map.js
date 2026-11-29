import {z} from 'zod';
import {TimingMapKind} from '../constants/timing-map.js';

const timingMapPieceSchema = z.strictObject({
  startMs: z.int().nonnegative(),
  shiftMs: z.int(),
});

const timingMapPiecesField = z
  .array(timingMapPieceSchema)
  .refine(pieces => pieces.length === 0 || pieces[0].startMs === 0, {
    message: 'The first piece must start at 0',
  })
  .refine(
    pieces =>
      pieces.every(
        (piece, index) =>
          index === 0 || piece.startMs > pieces[index - 1].startMs,
      ),
    {message: 'Pieces must be sorted by start'},
  );

const unitRateField = z.literal(1);

const frameRateField = z.number().positive();

export const timingMapSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal(TimingMapKind.IDENTITY),
    rate: unitRateField,
    pieces: timingMapPiecesField.length(0),
  }),
  z.strictObject({
    kind: z.literal(TimingMapKind.SHIFT),
    rate: unitRateField,
    pieces: timingMapPiecesField.length(1),
  }),
  z.strictObject({
    kind: z.literal(TimingMapKind.RATIO),
    rate: frameRateField,
    pieces: timingMapPiecesField.length(1),
  }),
  z.strictObject({
    kind: z.literal(TimingMapKind.PIECES),
    rate: frameRateField,
    pieces: timingMapPiecesField.min(2),
  }),
]);
