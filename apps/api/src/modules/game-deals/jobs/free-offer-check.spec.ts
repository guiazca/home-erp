import { describe, expect, it, vi } from 'vitest';

import type { FreeOffer } from '../domain/free-offer';
import { offerAlertKey } from '../domain/offer-alert';
import { runFreeOfferCheck, type FreeOfferCheckDeps } from './free-offer-check';

const NOW = new Date('2026-12-25T12:00:00Z');

function offer(overrides: Partial<FreeOffer> = {}): FreeOffer {
  return {
    key: 'epic:synthetic-a',
    supplier: 'epic',
    supplierId: 'synthetic-a',
    title: 'Synthetic A',
    url: 'https://store.example.test/p/synthetic-a',
    kind: 'permanent',
    currency: 'EUR',
    startsAt: new Date('2026-12-20T16:00:00Z'),
    endsAt: new Date('2027-01-10T16:00:00Z'),
    ...overrides,
  };
}

function deps(overrides: Partial<FreeOfferCheckDeps> = {}): FreeOfferCheckDeps {
  return {
    refresh: vi.fn(() => Promise.resolve({ status: 'ok' as const, stored: 1 })),
    listActiveOffers: vi.fn(() => Promise.resolve([offer()])),
    alreadyAlertedKeys: vi.fn(() => Promise.resolve(new Set<string>())),
    isOwned: () => false,
    now: () => NOW,
    ...overrides,
  };
}

describe('runFreeOfferCheck', () => {
  it('refreshes the catalogue, then returns one alert per new free offer', async () => {
    const d = deps();

    const result = await runFreeOfferCheck(d);

    expect(d.refresh).toHaveBeenCalledTimes(1);
    expect(result.refresh).toEqual({ status: 'ok', stored: 1 });
    expect(result.alerts).toEqual([{ offer: offer(), reason: 'new-free-offer', key: offerAlertKey(offer(), 'new-free-offer') }]);
  });

  it('still evaluates the stored catalogue when the refresh is unavailable', async () => {
    const d = deps({ refresh: vi.fn(() => Promise.resolve({ status: 'unavailable' as const, reason: 'network' as const })) });

    const result = await runFreeOfferCheck(d);

    expect(result.refresh).toEqual({ status: 'unavailable', reason: 'network' });
    expect(result.alerts).toHaveLength(1);
  });

  it('does not alert again for keys already sent', async () => {
    const alerted = new Set([offerAlertKey(offer(), 'new-free-offer')]);
    const d = deps({ alreadyAlertedKeys: vi.fn(() => Promise.resolve(alerted)) });

    const result = await runFreeOfferCheck(d);

    expect(result.alerts).toEqual([]);
    expect(result.skipped).toEqual({ duplicate: 1 });
  });

  it('does not alert for games the owner already has', async () => {
    const d = deps({ isOwned: (o) => o.supplierId === 'synthetic-a' });

    const result = await runFreeOfferCheck(d);

    expect(result.alerts).toEqual([]);
    expect(result.skipped).toEqual({ 'already-owned': 1 });
  });

  it('skips expired offers and never alerts for them', async () => {
    const expired = offer({ key: 'epic:old', supplierId: 'old', endsAt: new Date('2025-01-01T00:00:00Z') });
    const d = deps({ listActiveOffers: vi.fn(() => Promise.resolve([expired])) });

    const result = await runFreeOfferCheck(d);

    expect(result.alerts).toEqual([]);
    expect(result.skipped).toEqual({ expired: 1 });
  });

  it('warns once before a temporary offer expires', async () => {
    const endingSoon = offer({ kind: 'temporary', endsAt: new Date('2026-12-26T06:00:00Z') });
    const d = deps({ listActiveOffers: vi.fn(() => Promise.resolve([endingSoon])) });

    const result = await runFreeOfferCheck(d);

    expect(result.alerts).toEqual([{ offer: endingSoon, reason: 'expiring-soon', key: offerAlertKey(endingSoon, 'expiring-soon') }]);
  });

  it('propagates a store failure instead of reporting an empty result', async () => {
    const d = deps({ listActiveOffers: vi.fn(() => Promise.reject(new Error('db down'))) });

    await expect(runFreeOfferCheck(d)).rejects.toThrow('db down');
  });
});
