import {describe, expect, it} from 'vitest';
import {ValidationError} from 'sequelize';
import {TimingMapKind} from '@repo/shared/constants/timing-map.js';
import {timingMapSchema} from '@repo/shared/schemas/timing-map.js';
import {SubtitleSyncMap} from '../../src/db/models/subtitle-sync-map.js';
import {Subtitle} from '../../src/db/models/subtitle.js';
import {readSubtitleSyncMaps} from '../../src/lib/subtitle-sync/read-subtitle-sync-maps.js';
import {
  SUBTITLE_SYNC_METHOD_VERSION,
  SubtitleSyncVerdict,
} from '../../src/lib/subtitle-sync/subtitle-sync-enums.js';
import {createSubtitle, createSubtitleSyncMap} from '../helpers/factories.js';

const PIECES_TIMING_MAP = {
  kind: TimingMapKind.PIECES,
  rate: 25 / 23.976,
  pieces: [
    {startMs: 0, shiftMs: -1200},
    {startMs: 1800000, shiftMs: 3400},
  ],
};

async function createPair() {
  const [candidateSubtitle, referenceSubtitle] = await Promise.all([
    createSubtitle(),
    createSubtitle(),
  ]);
  return {candidateSubtitle, referenceSubtitle};
}

function createPairSyncMap(pair, values) {
  return createSubtitleSyncMap(
    pair.candidateSubtitle,
    pair.referenceSubtitle,
    values,
  );
}

function toPair({candidateSubtitle, referenceSubtitle}) {
  return {
    candidateSubtitleId: candidateSubtitle.id,
    referenceSubtitleId: referenceSubtitle.id,
  };
}

function toPairKey({candidateSubtitle, referenceSubtitle}) {
  return `${candidateSubtitle.id}:${referenceSubtitle.id}`;
}

async function readPairSyncMap(pair) {
  return (await readSubtitleSyncMaps([toPair(pair)])).get(toPairKey(pair));
}

describe('readSubtitleSyncMaps', () => {
  it('reads a stored map of the current method version by its pair key', async () => {
    const pair = await createPair();
    await createPairSyncMap(pair);

    const syncMaps = await readSubtitleSyncMaps([toPair(pair)]);

    expect([...syncMaps]).toEqual([
      [
        toPairKey(pair),
        {
          syncVerdict: SubtitleSyncVerdict.SYNCED,
          timingMap: {
            kind: TimingMapKind.SHIFT,
            rate: 1,
            pieces: [{startMs: 0, shiftMs: 2000}],
          },
        },
      ],
    ]);
  });

  it('reads a row of an older method version as missing', async () => {
    const pair = await createPair();
    await createPairSyncMap(pair, {
      syncMethodVersion: SUBTITLE_SYNC_METHOD_VERSION - 1,
    });

    expect((await readSubtitleSyncMaps([toPair(pair)])).size).toBe(0);
  });

  it('reads only the pairs it is asked for, in either direction', async () => {
    const pair = await createPair();
    const otherSubtitle = await createSubtitle();
    await Promise.all([
      createPairSyncMap(pair),
      createSubtitleSyncMap(pair.referenceSubtitle, otherSubtitle),
      createSubtitleSyncMap(pair.candidateSubtitle, otherSubtitle),
    ]);

    const syncMaps = await readSubtitleSyncMaps([
      toPair(pair),
      toPair({
        candidateSubtitle: otherSubtitle,
        referenceSubtitle: pair.candidateSubtitle,
      }),
    ]);

    expect([...syncMaps.keys()]).toEqual([toPairKey(pair)]);
  });

  it('answers an empty map for no pair', async () => {
    expect((await readSubtitleSyncMaps([])).size).toBe(0);
  });

  it('reads an unsynced verdict stored without a timing map', async () => {
    const pair = await createPair();
    await createPairSyncMap(pair, {
      syncVerdict: SubtitleSyncVerdict.UNSYNCED,
      timingMap: null,
      syncCoverage: null,
      syncResidualP90Ms: null,
    });

    expect(await readPairSyncMap(pair)).toEqual({
      syncVerdict: SubtitleSyncVerdict.UNSYNCED,
      timingMap: null,
    });
  });
});

describe('a subtitle sync map row', () => {
  it('round-trips its timing map through the timing map schema', async () => {
    const pair = await createPair();
    await createPairSyncMap(pair, {timingMap: PIECES_TIMING_MAP});

    const {timingMap} = await readPairSyncMap(pair);

    expect(timingMapSchema.parse(timingMap)).toEqual(PIECES_TIMING_MAP);
  });

  it('reads its coverage as a number', async () => {
    const pair = await createPair();
    await createPairSyncMap(pair, {syncCoverage: 0.875});

    const syncMap = await SubtitleSyncMap.findOne({
      attributes: ['syncCoverage', 'syncResidualP90Ms'],
      where: toPair(pair),
    });

    expect(syncMap.syncCoverage).toBe(0.875);
    expect(syncMap.syncResidualP90Ms).toBe(120);
  });

  it.each([
    ['an unknown verdict', {syncVerdict: 'maybe'}],
    [
      'a timing map the schema refuses',
      {timingMap: {kind: TimingMapKind.SHIFT, rate: 1, pieces: []}},
    ],
  ])('refuses %s', async (_caseName, values) => {
    const pair = await createPair();

    await expect(createPairSyncMap(pair, values)).rejects.toThrow(
      ValidationError,
    );
  });

  it('goes with either of its subtitles when that subtitle is deleted', async () => {
    const pair = await createPair();
    const otherSubtitle = await createSubtitle();
    await Promise.all([
      createPairSyncMap(pair),
      createSubtitleSyncMap(otherSubtitle, pair.candidateSubtitle),
      createSubtitleSyncMap(otherSubtitle, pair.referenceSubtitle),
    ]);

    await Subtitle.destroy({where: {id: pair.candidateSubtitle.id}});

    const syncMaps = await SubtitleSyncMap.findAll({
      attributes: ['candidateSubtitleId', 'referenceSubtitleId'],
      raw: true,
    });
    expect(syncMaps).toEqual([
      {
        candidateSubtitleId: otherSubtitle.id,
        referenceSubtitleId: pair.referenceSubtitle.id,
      },
    ]);
  });
});
