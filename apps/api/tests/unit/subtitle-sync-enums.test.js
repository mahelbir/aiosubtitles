import {describe, expect, it} from 'vitest';
import {SUBTITLE_SYNC_METHOD_VERSION} from '../../src/lib/subtitle-sync/subtitle-sync-enums.js';

describe('SUBTITLE_SYNC_METHOD_VERSION', () => {
  it('stays at the first version while nothing is released', () => {
    expect(SUBTITLE_SYNC_METHOD_VERSION).toBe(1);
  });
});
