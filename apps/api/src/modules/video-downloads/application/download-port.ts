/** Why an attempt did not produce a file. Stored on the job and translated by the screen. */
export type FailureReason =
  | 'network'
  | 'provider-unavailable'
  | 'source-unavailable'
  | 'invalid-source'
  | 'format-unavailable'
  | 'live-stream'
  | 'storage-full'
  | 'timeout'
  | 'interrupted'
  | 'cancelled';

/** A failure a download adapter reports with a domain reason. */
export class DownloadFailure extends Error {
  constructor(readonly reason: FailureReason) {
    super(reason);
    this.name = 'DownloadFailure';
  }
}

export interface DownloadRequest {
  /** Names where the result is kept, so that it can be found again from the job alone. */
  jobId: string;
  sourceUrl: string;
  formatId: string;
  /** Most bytes the adapter may write for this job. */
  maxBytes: bigint;
  signal: AbortSignal;
  /** Optional progress callback; `totalBytes` is null when the size is not known yet. */
  reportProgress?: (downloadedBytes: number, totalBytes: number | null) => void;
}

/**
 * Port to the external transfer. Adapters must reject with DownloadFailure
 * and must stop writing when `signal` aborts. Tests use fakes.
 */
export interface DownloadPort {
  download(request: DownloadRequest): Promise<{ bytes: bigint; title?: string | null }>;
}
