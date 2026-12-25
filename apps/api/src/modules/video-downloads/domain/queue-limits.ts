/**
 * Pure admission rules for the download queue and storage budget.
 * No I/O: the queue worker calls these and performs the actual transitions.
 */

export interface AdmissionInput {
  /** Job ids in queue order (oldest first). */
  readonly queuedJobIds: readonly string[];
  /** Jobs currently in state `running`. */
  readonly runningCount: number;
  /** Maximum simultaneous running jobs. Must be a positive integer. */
  readonly maxConcurrency: number;
}

/** Returns the queued job ids that may start now, preserving FIFO order. */
export function admitQueuedJobs(input: AdmissionInput): string[] {
  if (!Number.isInteger(input.maxConcurrency) || input.maxConcurrency < 1) {
    throw new RangeError('maxConcurrency must be a positive integer');
  }
  const free = Math.max(0, input.maxConcurrency - input.runningCount);
  return input.queuedJobIds.slice(0, free).slice();
}

export interface StorageCheckInput {
  readonly usedBytes: bigint;
  readonly fileBytes: bigint;
  readonly limitBytes: bigint;
}

/** True when storing `fileBytes` more keeps total usage within `limitBytes`. */
export function fitsStorageLimit(input: StorageCheckInput): boolean {
  if (input.fileBytes < 0n || input.usedBytes < 0n) {
    throw new RangeError('byte counts must not be negative');
  }
  return input.usedBytes + input.fileBytes <= input.limitBytes;
}
