import { ApiError } from '../../../lib/api';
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

const isStatus = (value: ConfirmStart): value is ConfirmationStatus => 'state' in value;

/**
 * Waits for a background confirmation until it ends, and returns the same result a
 * synchronous confirmation gave. A failure is shown as a gateway timeout on purpose:
 * some lines may already be recorded, so the person is told to check before repeating.
 */
export async function finishConfirmation(
  start: ConfirmStart,
  batchId: string,
  fetchStatus: (path: string) => Promise<ConfirmationStatus>,
  options: { intervalMs?: number; sleep?: (ms: number) => Promise<void>; onProgress?: (status: ConfirmationStatus) => void } = {},
): Promise<ConfirmResponse> {
  if (!isStatus(start)) return start;
  const interval = options.intervalMs ?? 1500;
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  let status = start;
  while (status.state === 'RUNNING') {
    options.onProgress?.(status);
    await sleep(interval);
    status = await fetchStatus(`/finance/imports/${batchId}/confirmation`);
  }
  if (status.state === 'DONE' && status.result) return status.result;
  const problem = {
    type: 'about:blank',
    title: 'Import confirmation',
    status: 504,
    messageCode: status.error ?? 'IMPORT_CONFIRMATION_FAILED',
  };
  throw new ApiError(problem, 504);
}
