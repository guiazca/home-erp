import { describe, expect, it, vi } from 'vitest';
import { runPriceChecks } from './price-check-run';

const SUMMARY = { done: 0, failed: 0, unknownKind: 0 };

describe('runPriceChecks', () => {
  it('queues the due checks of every household, then drains the queue once', async () => {
    const enqueueDue = vi.fn((householdId: string) => Promise.resolve(householdId === 'h1' ? 2 : 1));
    const drain = vi.fn().mockResolvedValue({ ...SUMMARY, done: 3 });

    const result = await runPriceChecks({
      householdIds: () => Promise.resolve(['h1', 'h2']),
      enqueueDue,
      drain,
      paused: () => false,
    });

    expect(enqueueDue.mock.calls.map((c) => c[0])).toEqual(['h1', 'h2']);
    expect(drain).toHaveBeenCalledTimes(1);
    expect(result).toEqual({ queued: 3, drained: { ...SUMMARY, done: 3 }, householdErrors: 0 });
  });

  it('keeps going when one household fails, and counts the failure without its reason', async () => {
    const enqueueDue = vi.fn((householdId: string) =>
      householdId === 'broken' ? Promise.reject(new Error('https://shop.example.eu/secret?token=abc')) : Promise.resolve(1),
    );
    const drain = vi.fn().mockResolvedValue(SUMMARY);

    const result = await runPriceChecks({
      householdIds: () => Promise.resolve(['broken', 'ok']),
      enqueueDue,
      drain,
      paused: () => false,
    });

    expect(enqueueDue).toHaveBeenCalledTimes(2);
    expect(result.queued).toBe(1);
    expect(result.householdErrors).toBe(1);
    expect(JSON.stringify(result)).not.toContain('token');
  });

  it('does nothing while maintenance is on, not even the drain', async () => {
    const enqueueDue = vi.fn().mockResolvedValue(1);
    const drain = vi.fn().mockResolvedValue(SUMMARY);

    const result = await runPriceChecks({
      householdIds: () => Promise.resolve(['h1']),
      enqueueDue,
      drain,
      paused: () => true,
    });

    expect(enqueueDue).not.toHaveBeenCalled();
    expect(drain).not.toHaveBeenCalled();
    expect(result).toEqual({ queued: 0, drained: SUMMARY, householdErrors: 0 });
  });

  it('stops queueing when maintenance starts in the middle of the run', async () => {
    let on = false;
    const enqueueDue = vi.fn(() => {
      on = true;
      return Promise.resolve(1);
    });

    await runPriceChecks({
      householdIds: () => Promise.resolve(['h1', 'h2']),
      enqueueDue,
      drain: () => Promise.resolve(SUMMARY),
      paused: () => on,
    });

    expect(enqueueDue).toHaveBeenCalledTimes(1);
  });
});
