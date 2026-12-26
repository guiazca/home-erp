import { describe, expect, it } from 'vitest';
import { runFetchItemJob } from './fetch-item';

const HOUSE_A = '0190b0a0-0000-7000-8000-00000000000a';
const ITEM_A = '0190b0a0-0000-7000-8000-0000000000a1';

describe('runFetchItemJob', () => {
  it('runs the refresh of the item of the job household', async () => {
    const calls: Array<[string, string]> = [];
    const outcome = await runFetchItemJob({ householdId: HOUSE_A, payload: { itemId: ITEM_A } }, (household, item) => {
      calls.push([household, item]);
      return Promise.resolve({ ok: true });
    });

    expect(outcome).toBe('done');
    expect(calls).toEqual([[HOUSE_A, ITEM_A]]);
  });

  it('reports a missing item without failing the job', async () => {
    const outcome = await runFetchItemJob({ householdId: HOUSE_A, payload: { itemId: ITEM_A } }, () => Promise.resolve(null));
    expect(outcome).toBe('missing');
  });

  it('refuses a payload without an item id, so the queue retries and then marks it dead', async () => {
    await expect(runFetchItemJob({ householdId: HOUSE_A, payload: { itemId: '' } }, () => Promise.resolve(null))).rejects.toThrow(
      'payload inválido',
    );
    await expect(runFetchItemJob({ householdId: HOUSE_A, payload: null }, () => Promise.resolve(null))).rejects.toThrow('payload inválido');
  });
});
