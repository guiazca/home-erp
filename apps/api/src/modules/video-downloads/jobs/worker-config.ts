import { isAbsolute } from 'node:path';

export interface DownloadWorkerConfig {
  /** yt-dlp executable. Set by configuration, never taken from a request. */
  binary: string;
  /** Absolute directory where each job gets its own temporary directory. */
  outputRoot: string;
  concurrency: number;
  maxBytesPerJob: bigint;
  /** Optional total bytes of completed downloads allowed per household. Unset means no household budget. */
  storageBudgetBytes?: bigint;
  intervalMs: number;
}

const DEFAULT_CONCURRENCY = 2;
const MAX_CONCURRENCY = 4;
const DEFAULT_MAX_BYTES = 2n * 1024n * 1024n * 1024n;
const INTERVAL_MS = 5_000;

/**
 * Reads the worker configuration. The worker is off unless VIDEO_DOWNLOADS_WORKER is exactly "on";
 * when it is on, a missing or invalid setting stops the boot instead of running with a guess.
 */
export function readDownloadWorkerConfig(env: Record<string, string | undefined>): DownloadWorkerConfig | null {
  if (env.VIDEO_DOWNLOADS_WORKER !== 'on') return null;

  const binary = env.VIDEO_DOWNLOADS_YTDLP?.trim() ?? '';
  const outputRoot = env.VIDEO_DOWNLOADS_DIR?.trim() ?? '';
  if (binary === '' || outputRoot === '' || !isAbsolute(outputRoot)) {
    throw new Error('VIDEO_DOWNLOADS_CONFIG_INVALID');
  }

  const raw = env.VIDEO_DOWNLOADS_CONCURRENCY?.trim();
  const concurrency = raw === undefined || raw === '' ? DEFAULT_CONCURRENCY : Number(raw);
  if (!Number.isInteger(concurrency) || concurrency < 1 || concurrency > MAX_CONCURRENCY) {
    throw new Error('VIDEO_DOWNLOADS_CONFIG_INVALID');
  }

  const storageBudgetBytes = readStorageBudget(env.VIDEO_DOWNLOADS_STORAGE_BUDGET_BYTES);

  return {
    binary,
    outputRoot,
    concurrency,
    maxBytesPerJob: DEFAULT_MAX_BYTES,
    ...(storageBudgetBytes === undefined ? {} : { storageBudgetBytes }),
    intervalMs: INTERVAL_MS,
  };
}

/** Accepts only a plain positive integer of bytes; anything else stops the boot. */
function readStorageBudget(raw: string | undefined): bigint | undefined {
  const value = raw?.trim() ?? '';
  if (value === '') return undefined;
  if (!/^[1-9][0-9]*$/.test(value)) throw new Error('VIDEO_DOWNLOADS_CONFIG_INVALID');
  return BigInt(value);
}
