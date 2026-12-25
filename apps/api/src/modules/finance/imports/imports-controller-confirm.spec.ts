// #157: the confirm request answers before the proxy gives up (60 s). Past the wait
// limit it answers 202 with the state, and the confirmation keeps running.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CONFIRM_WAIT_MS, ImportsController, waitFor } from './imports.controller';

afterEach(() => vi.useRealTimers());

describe('waitFor (#157)', () => {
  it('returns the result when the run ends in time', async () => {
    expect(await waitFor(Promise.resolve(5), 1000)).toEqual({ finished: true, result: 5 });
  });

  it('stops waiting after the limit, without cancelling the run', async () => {
    vi.useFakeTimers();
    const run = new Promise<number>(() => undefined);
    const waiting = waitFor(run, CONFIRM_WAIT_MS);
    await vi.advanceTimersByTimeAsync(CONFIRM_WAIT_MS);
    expect(await waiting).toEqual({ finished: false });
  });

  it('a run that fails is reported as a failure, not as still running', async () => {
    await expect(waitFor(Promise.reject(new Error('boom')), 1000)).rejects.toThrow('boom');
  });

  it('the wait limit stays well under the proxy limit of 60 s', () => {
    expect(CONFIRM_WAIT_MS).toBeLessThan(60_000);
  });
});

describe('ImportsController.confirm (#157)', () => {
  const auth = { userId: 'u1', role: 'OWNER' } as never;
  const body = { selections: [] } as never;

  function build(run: Promise<unknown>) {
    const imports = {
      assertBatchVisible: vi.fn(() => Promise.resolve()),
      startConfirm: vi.fn(() => Promise.resolve({ run })),
      getConfirmation: vi.fn(() => Promise.resolve({ state: 'RUNNING', total: 10, done: 4, error: null, result: null })),
    };
    const audit = { reauditAfterRefundChange: vi.fn(() => Promise.resolve()) };
    const controller = new ImportsController(imports as never, audit as never);
    return { controller, imports };
  }

  it('answers the result with the usual status when the run ends in time', async () => {
    const result = { imported: 2, skipped: 0, errors: [], skippedLines: [] };
    const { controller } = build(Promise.resolve(result));
    const res = { status: vi.fn() };
    expect(await controller.confirm('h1', auth, 'b1', body, res as never)).toEqual(result);
    expect(res.status).not.toHaveBeenCalled();
  });

  // IMP-R08(a): a confirmation that fails part way may already have booked lines that reverse a
  // benefit purchase. The re-audit must still run, or the bills that paid it stay wrong.
  it('re-audits the reversed purchases even when the confirmation fails part way (IMP-R08)', async () => {
    const failed = Promise.reject(new Error('boom'));
    const imports = {
      assertBatchVisible: vi.fn(() => Promise.resolve()),
      startConfirm: vi.fn((..._args: unknown[]) => Promise.resolve({ run: failed })),
      getConfirmation: vi.fn(),
    };
    const audit = { reauditAfterRefundChange: vi.fn(() => Promise.resolve()) };
    const controller = new ImportsController(imports as never, audit as never);
    const reversal = { selections: [{ recordId: 'r1', reversalOfTransactionId: 't9' }] } as never;
    const res = { status: vi.fn() };
    await expect(controller.confirm('h1', auth, 'b1', reversal, res as never)).rejects.toThrow('boom');
    // The re-audit is handed to the confirmation, which runs it on success and on failure (IMP-R08, IMP-R20).
    const afterConfirm = (imports.startConfirm.mock.calls[0] as unknown as unknown[])[4] as () => Promise<unknown>;
    await afterConfirm();
    expect(audit.reauditAfterRefundChange).toHaveBeenCalledWith('h1', ['t9']);
  });

  it('answers 202 with the state when the run is still going, and reads it from the batch', async () => {
    vi.useFakeTimers();
    const { controller, imports } = build(new Promise(() => undefined));
    const res = { status: vi.fn() };
    const answer = controller.confirm('h1', auth, 'b1', body, res as never);
    await vi.advanceTimersByTimeAsync(CONFIRM_WAIT_MS);
    expect(await answer).toEqual({ state: 'RUNNING', total: 10, done: 4, error: null, result: null });
    expect(res.status).toHaveBeenCalledWith(202);
    expect(imports.getConfirmation).toHaveBeenCalledWith('h1', 'b1', auth);
  });
});
