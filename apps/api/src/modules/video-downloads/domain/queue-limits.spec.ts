import { describe, expect, it } from 'vitest';
import { admitQueuedJobs, fitsStorageLimit } from './queue-limits';

describe('download queue admission', () => {
  it('admits queued jobs in FIFO order up to the concurrency limit', () => {
    const admitted = admitQueuedJobs({
      queuedJobIds: ['a', 'b', 'c'],
      runningCount: 1,
      maxConcurrency: 2,
    });
    expect(admitted).toEqual(['a']);
  });

  it('admits nothing when the concurrency limit is already reached', () => {
    expect(
      admitQueuedJobs({ queuedJobIds: ['a'], runningCount: 2, maxConcurrency: 2 }),
    ).toEqual([]);
  });

  it('admits every queued job when there is spare capacity for all of them', () => {
    expect(
      admitQueuedJobs({ queuedJobIds: ['a', 'b'], runningCount: 0, maxConcurrency: 5 }),
    ).toEqual(['a', 'b']);
  });

  it('rejects a non-positive concurrency limit', () => {
    expect(() =>
      admitQueuedJobs({ queuedJobIds: ['a'], runningCount: 0, maxConcurrency: 0 }),
    ).toThrow(RangeError);
  });
});

describe('storage limit check', () => {
  it('accepts a file that keeps usage at or below the limit', () => {
    expect(
      fitsStorageLimit({ usedBytes: 900n, fileBytes: 100n, limitBytes: 1000n }),
    ).toBe(true);
  });

  it('rejects a file that would exceed the limit', () => {
    expect(
      fitsStorageLimit({ usedBytes: 901n, fileBytes: 100n, limitBytes: 1000n }),
    ).toBe(false);
  });

  it('rejects negative sizes instead of treating them as free space', () => {
    expect(() =>
      fitsStorageLimit({ usedBytes: 0n, fileBytes: -1n, limitBytes: 1000n }),
    ).toThrow(RangeError);
  });
});
