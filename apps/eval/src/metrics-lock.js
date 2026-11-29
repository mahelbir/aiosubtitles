import {createHash} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {basename} from 'node:path';

const LOCK_LINE_PATTERN = /^([0-9a-f]{64}) {2}(\S.*)$/;
const MISMATCH_MESSAGE = 'metrics.md does not match metrics.lock.';

export class MetricsLockError extends Error {
  constructor(message = MISMATCH_MESSAGE, options) {
    super(message, options);
    this.name = 'MetricsLockError';
  }
}

const toMismatchMessage = ({metricsPath, lockPath}) =>
  `${basename(metricsPath)} does not match ${basename(lockPath)}.`;

export const computeMetricsDigest = metricsText =>
  createHash('sha256').update(metricsText, 'utf8').digest('hex');

export const readMetricsLock = lockText => {
  const match = LOCK_LINE_PATTERN.exec(lockText.trimEnd());
  if (!match) {
    throw new MetricsLockError('A metrics lock is not a shasum -a 256 line.');
  }
  return {expectedDigest: match[1], metricsFileName: match[2]};
};

export const assertMetricsLock = async ({metricsPath, lockPath}) => {
  const mismatchMessage = toMismatchMessage({metricsPath, lockPath});
  let metricsBytes;
  let metricsLock;
  try {
    const [metricsBuffer, lockText] = await Promise.all([
      readFile(metricsPath),
      readFile(lockPath, 'utf8'),
    ]);
    metricsBytes = metricsBuffer;
    metricsLock = readMetricsLock(lockText);
  } catch (error) {
    throw new MetricsLockError(mismatchMessage, {cause: error});
  }
  if (
    metricsLock.metricsFileName !== basename(metricsPath) ||
    computeMetricsDigest(metricsBytes) !== metricsLock.expectedDigest
  ) {
    throw new MetricsLockError(mismatchMessage);
  }
};
