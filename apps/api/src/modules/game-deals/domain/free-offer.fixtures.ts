import type { SupplierOffer } from './free-offer';

/**
 * Synthetic supplier offers for tests. They are not copies of real store data:
 * ids, titles and URLs are invented, so no real game is referenced and no
 * external service is called.
 */
export const syntheticEpicOffers: ReadonlyArray<{ offer: SupplierOffer; expected: string }> = [
  {
    expected: 'permanent',
    offer: {
      supplier: 'epic',
      supplierId: 'synthetic-permanent',
      title: 'Synthetic Permanent',
      url: 'https://store.example.test/p/synthetic-permanent',
      originalPriceCents: 2999n,
      finalPriceCents: 0n,
      currency: 'EUR',
      startsAt: new Date('2026-12-17T16:00:00Z'),
      endsAt: new Date('2026-12-31T16:00:00Z'),
      entitlement: 'permanent',
      requiresSubscription: false,
    },
  },
  {
    expected: 'trial',
    offer: {
      supplier: 'epic',
      supplierId: 'synthetic-trial',
      title: 'Synthetic Trial',
      url: 'https://store.example.test/p/synthetic-trial',
      originalPriceCents: 1999n,
      finalPriceCents: 0n,
      currency: 'EUR',
      startsAt: null,
      endsAt: new Date('2026-12-28T16:00:00Z'),
      entitlement: 'trial',
      requiresSubscription: false,
    },
  },
  {
    expected: 'not-free',
    offer: {
      supplier: 'epic',
      supplierId: 'synthetic-paid',
      title: 'Synthetic Paid',
      url: 'https://store.example.test/p/synthetic-paid',
      originalPriceCents: 1999n,
      finalPriceCents: 999n,
      currency: 'EUR',
      startsAt: null,
      endsAt: null,
      entitlement: 'permanent',
      requiresSubscription: false,
    },
  },
  {
    expected: 'expired',
    offer: {
      supplier: 'epic',
      supplierId: 'synthetic-expired',
      title: 'Synthetic Expired',
      url: 'https://store.example.test/p/synthetic-expired',
      originalPriceCents: 1999n,
      finalPriceCents: 0n,
      currency: 'EUR',
      startsAt: new Date('2026-12-10T16:00:00Z'),
      endsAt: new Date('2026-12-20T16:00:00Z'),
      entitlement: 'temporary',
      requiresSubscription: false,
    },
  },
];
