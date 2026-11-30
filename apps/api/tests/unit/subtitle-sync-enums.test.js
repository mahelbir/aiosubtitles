import {describe, expect, it} from 'vitest';
import {SUBTITLE_SYNC_METHOD_VERSION} from '../../src/lib/subtitle-sync/subtitle-sync-enums.js';

describe('SUBTITLE_SYNC_METHOD_VERSION', () => {
  it('stays at the version of the own-split engine with the SubLock thresholds', () => {
    expect(SUBTITLE_SYNC_METHOD_VERSION).toBe(1);
  });
});
