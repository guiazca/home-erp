import { ApiError, NetworkError } from '../../../lib/api';
import type { ConfirmResponse } from './import-outcome';

/** The confirmation of a batch as the API reports it (#157). */
export interface ConfirmationStatus {
  state: 'IDLE' | 'RUNNING' | 'DONE' | 'FAILED';
  total: number;
  done: number;
  error: string | null;
  result: ConfirmResponse | null;
}

/** What the confirm request answers: the result when it was quick, else the state while it runs. */
export type ConfirmStart = ConfirmResponse | ConfirmationStatus;

/** How long a confirmation may go without advancing before the screen stops waiting for it. */
const STALL_LIMIT_MS = 10 * 60 * 1000;

const isStatus = (value: ConfirmStart): value is ConfirmationStatus => 'state' in value;

/**
 * Waits for a background confirmation until it ends, and returns the same result a
 * synchronous confirmation gave. A failure is shown as a gateway timeout on purpose:
 * some lines may already be recorded, so the person is told to check before repeating.
 * The same goes for a status that cannot be read: the confirmation may still be running,
 * and for one that stops advancing: the wait ends, the work on the server is not touched.
 */
export async function finishConfirmation(
  start: ConfirmStart,
  batchId: string,
  fetchStatus: (path: string) => Promise<ConfirmationStatus>,
  options: {
    intervalMs?: number;
    sleep?: (ms: number) => Promise<void>;
    onProgress?: (status: ConfirmationStatus) => void;
    now?: () => number;
  } = {},
): Promise<ConfirmResponse> {
  if (!isStatus(start)) return start;
  const interval = options.intervalMs ?? 1500;
  const now = options.now ?? Date.now;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let status = start;
  let advancedAt = now();
  // IDLE is a queued job that has not started yet: it may still run, so it is waited for, not a failure (WEB-10-11).
  while (status.state === 'RUNNING' || status.state === 'IDLE') {
    options.onProgress?.(status);
    if (now() - advancedAt >= STALL_LIMIT_MS) throw confirmationTimeout('IMPORT_CONFIRMATION_INTERRUPTED');
    const previous = status;
    await sleep(interval);
    try {
      status = await fetchStatus(`/finance/imports/${batchId}/confirmation`);
    } catch (error) {
      if (error instanceof NetworkError || (error instanceof ApiError && error.status >= 500)) {
        throw confirmationTimeout('IMPORT_CONFIRMATION_INTERRUPTED');
      }
      throw error;
    }
    if (status.done !== previous.done || status.state !== previous.state) advancedAt = now();
  }
  if (status.state === 'DONE' && status.result) return status.result;
  throw confirmationTimeout(status.error ?? 'IMPORT_CONFIRMATION_FAILED');
}

/**
 * Whether a failed confirmation may still have been recorded: a lost connection, or a proxy that gave up
 * while the server was working (PRF-004). While so, the person is told and the import button stays off.
 */
export function isOutcomeUnknown(error: unknown): boolean {
  return !(error instanceof ApiError) || [408, 502, 504].includes(error.status);
}

function confirmationTimeout(messageCode: string): ApiError {
  return new ApiError({ type: 'about:blank', title: 'Import confirmation', status: 504, messageCode }, 504);
}
