import {describe, expect, it} from 'vitest';
import {
  formatEngineFailures,
  formatTierShips,
} from '../../src/sync/sync-report.js';

describe('formatTierShips', () => {
  it('names a scored tier as shipped or not', () => {
    expect(formatTierShips({isScored: true, isShipped: true})).toBe('yes');
    expect(formatTierShips({isScored: true, isShipped: false})).toBe('no');
  });

  it('names a tier whose every job failed as not scored, with its first error', () => {
    expect(
      formatTierShips({
        isScored: false,
        isShipped: false,
        firstEngineErrorMessage: 'The alass sync engine timed out.',
      }),
    ).toBe('not scored: The alass sync engine timed out.');
  });
});

describe('formatEngineFailures', () => {
  it('prints the count and the first error of a job list', () => {
    expect(
      formatEngineFailures({
        listName: 'tier-2',
        jobCount: 3,
        engineFailureCount: 1,
        firstEngineErrorMessage: 'spawn <path> ENOENT',
      }),
    ).toBe(
      '- Engine failures, tier-2: 1 of 3 jobs; first: spawn <path> ENOENT.',
    );
  });

  it('prints the count alone without a failure', () => {
    expect(
      formatEngineFailures({
        listName: 'threshold run',
        jobCount: 4,
        engineFailureCount: 0,
        firstEngineErrorMessage: null,
      }),
    ).toBe('- Engine failures, threshold run: 0 of 4 jobs.');
  });
});
