import { describe, expect, it, vi } from 'vitest';
import { ApiError, NetworkError } from '../../../lib/api';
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

  it('keeps waiting for a queued (IDLE) confirmation instead of reporting a failure', async () => {
    const fetchStatus = vi.fn().mockResolvedValueOnce(status({ state: 'DONE', done: 10, result: RESULT }));
    const result = await finishConfirmation(status({ state: 'IDLE', done: 0 }), 'b1', fetchStatus, noWait);
    expect(result).toBe(RESULT);
    expect(fetchStatus).toHaveBeenCalledTimes(1);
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

  // WEB-10-01
  it.each([
    ['the connection is lost', new NetworkError('sem ligação')],
    ['the server fails', new ApiError({ type: 'x', title: 'Erro interno', status: 500 }, 500)],
  ])('when %s while asking for the state, tells the person to check, as the confirmation may go on', async (_label, failure) => {
    const fetchStatus = vi
      .fn()
      .mockResolvedValueOnce(status({ done: 4 }))
      .mockRejectedValueOnce(failure);
    const error = await finishConfirmation(status({}), 'b1', fetchStatus, noWait).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(504);
    expect((error as ApiError).problem.messageCode).toBe('IMPORT_CONFIRMATION_INTERRUPTED');
  });

  it('keeps a refusal of the state request as it came, such as an ended session', async () => {
    const refusal = new ApiError({ type: 'x', title: 'Sessão expirada', status: 401 }, 401);
    const fetchStatus = vi.fn().mockRejectedValueOnce(refusal);
    await expect(finishConfirmation(status({}), 'b1', fetchStatus, noWait)).rejects.toBe(refusal);
  });

  it('shows a failed background confirmation as a timeout, so the person checks before repeating', async () => {
    const fetchStatus = vi.fn().mockResolvedValueOnce(status({ state: 'FAILED', error: 'IMPORT_CONFIRMATION_INTERRUPTED' }));
    const error = await finishConfirmation(status({}), 'b1', fetchStatus, noWait).catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).status).toBe(504);
    expect((error as ApiError).problem.messageCode).toBe('IMPORT_CONFIRMATION_INTERRUPTED');
  });

  // FIN-060: the wait had no limit.
  it('stops waiting when the confirmation does not advance for ten minutes, and says to check', async () => {
    let clock = 0;
    const fetchStatus = vi.fn().mockResolvedValue(status({ done: 4 }));
    const error = await finishConfirmation(status({ done: 4 }), 'b1', fetchStatus, {
      intervalMs: 0,
      now: () => clock,
      sleep: () => Promise.resolve(void (clock += 60_000)),
    }).catch((e: unknown) => e);
    expect((error as ApiError).status).toBe(504);
    expect((error as ApiError).problem.messageCode).toBe('IMPORT_CONFIRMATION_INTERRUPTED');
    expect(fetchStatus).toHaveBeenCalledTimes(10);
  });

  it('keeps waiting past ten minutes while lines are still being recorded', async () => {
    let clock = 0;
    let done = 0;
    const fetchStatus = vi.fn(() =>
      Promise.resolve(++done < 30 ? status({ total: 30, done }) : status({ state: 'DONE', total: 30, done, result: RESULT })),
    );
    const result = await finishConfirmation(status({ total: 30 }), 'b1', fetchStatus, {
      intervalMs: 0,
      now: () => clock,
      sleep: () => Promise.resolve(void (clock += 60_000)),
    });
    expect(result).toBe(RESULT);
  });
});
