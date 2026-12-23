import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../../lib/api';
import { finishConfirmation, type ConfirmationStatus } from './import-confirmation';

const RESULT = { imported: 3, skipped: 0, errors: [], skippedLines: [] };
const status = (over: Partial<ConfirmationStatus>): ConfirmationStatus => ({
  state: 'RUNNING',
  total: 10,
  done: 0,
  error: null,
  result: null,
  ...over,
});
const noWait = { sleep: () => Promise.resolve(), intervalMs: 0 };

describe('finishConfirmation (#157)', () => {
  it('returns a quick confirmation as it came, without asking again', async () => {
    const fetchStatus = vi.fn();
    expect(await finishConfirmation(RESULT, 'b1', fetchStatus, noWait)).toBe(RESULT);
    expect(fetchStatus).not.toHaveBeenCalled();
  });

  it('follows a running confirmation until it is done and returns its result', async () => {
    const fetchStatus = vi
      .fn()
      .mockResolvedValueOnce(status({ done: 4 }))
      .mockResolvedValueOnce(status({ done: 9 }))
      .mockResolvedValueOnce(status({ state: 'DONE', done: 10, result: RESULT }));
    const progress: number[] = [];
    const result = await finishConfirmation(status({ done: 0 }), 'b1', fetchStatus, {
      ...noWait,
      onProgress: (s) => progress.push(s.done),
    });
    expect(result).toEqual(RESULT);
    expect(fetchStatus).toHaveBeenCalledTimes(3);
    expect(fetchStatus).toHaveBeenCalledWith('/finance/imports/b1/confirmation');
    expect(progress).toEqual([0, 4, 9]);
  });

  it('does not treat a DONE status without a result as success', async () => {
    const fetchStatus = vi.fn().mockResolvedValueOnce(status({ state: 'DONE', result: null, error: null }));
    const error = await finishConfirmation(status({}), 'b1', fetchStatus, noWait).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).problem.messageCode).toBe('IMPORT_CONFIRMATION_FAILED');
  });

  it('falls back to the generic code when a failed confirmation names none', async () => {
    const fetchStatus = vi.fn().mockResolvedValueOnce(status({ state: 'FAILED', error: null }));
    const error = await finishConfirmation(status({}), 'b1', fetchStatus, noWait).catch((e: unknown) => e);
    expect((error as ApiError).problem.messageCode).toBe('IMPORT_CONFIRMATION_FAILED');
  });

  it('shows a failed background confirmation as a timeout, so the person checks before repeating', async () => {
    const fetchStatus = vi.fn().mockResolvedValueOnce(status({ state: 'FAILED', error: 'IMPORT_CONFIRMATION_INTERRUPTED' }));
    const error = await finishConfirmation(status({}), 'b1', fetchStatus, noWait).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(504);
    expect((error as ApiError).problem.messageCode).toBe('IMPORT_CONFIRMATION_INTERRUPTED');
  });
});
