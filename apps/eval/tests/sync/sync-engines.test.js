import {join} from 'node:path';
import {describe, expect, it} from 'vitest';
import {alignCuesEngine} from '@repo/subtitle-core/sync/align-cues.js';
import {loadSyncEngine} from '../../src/sync/sync-engines.js';
import {buildTruthPairs, toSpokenCues} from './helpers/sync-cues.js';

const FAKE_ALASS_PATH = join(
  import.meta.dirname,
  '..',
  'fixtures',
  'fake-alass.js',
);

describe('loadSyncEngine', () => {
  it('runs own-split in process', () => {
    expect(loadSyncEngine({engine: 'own-split'})).toBe(alignCuesEngine);
  });

  it('runs alass through the binary given on the command line', async () => {
    const engine = loadSyncEngine({
      engine: 'alass',
      'alass-binary': FAKE_ALASS_PATH,
    });
    const cues = toSpokenCues(buildTruthPairs(30));
    await expect(
      engine({
        candidateCues: cues,
        referenceCues: cues,
        hasReferenceText: true,
        signal: AbortSignal.timeout(20_000),
      }),
    ).resolves.toMatchObject({kind: 'shift', pieces: [{shiftMs: 1500}]});
  });

  it('refuses a binary engine without its binary path', () => {
    expect(() => loadSyncEngine({engine: 'lapse'})).toThrow(
      'The lapse sync engine needs a binary path.',
    );
  });
});
