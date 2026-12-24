/**
 * Synthetic payload shaped like the public Epic catalog response that the
 * adapter reads. Titles, ids and slugs are invented: no real game or store data.
 */
export function syntheticEpicPayload(): unknown {
  const window = (start: string, end: string) => ({
    promotionalOffers: [{ startDate: start, endDate: end }],
  });

  return {
    data: {
      Catalog: {
        searchStore: {
          elements: [
            {
              id: 'synthetic-free-a',
              title: 'Synthetic Free A',
              productSlug: 'synthetic-game-a',
              price: {
                totalPrice: { discountPrice: 0, originalPrice: 1999, currencyCode: 'EUR' },
              },
              promotions: {
                promotionalOffers: [window('2026-12-17T16:00:00Z', '2026-12-31T16:00:00Z')],
                upcomingPromotionalOffers: [],
              },
            },
            {
              id: 'synthetic-upcoming-b',
              title: 'Synthetic Upcoming B',
              productSlug: 'synthetic-game-b',
              price: {
                totalPrice: { discountPrice: 0, originalPrice: 999, currencyCode: 'EUR' },
              },
              promotions: {
                promotionalOffers: [],
                upcomingPromotionalOffers: [window('2027-01-07T16:00:00Z', '2027-01-14T16:00:00Z')],
              },
            },
            {
              id: 'synthetic-paid-c',
              title: 'Synthetic Paid C',
              productSlug: 'synthetic-game-c',
              price: {
                totalPrice: { discountPrice: 499, originalPrice: 999, currencyCode: 'EUR' },
              },
              promotions: {
                promotionalOffers: [window('2026-12-17T16:00:00Z', '2026-12-31T16:00:00Z')],
                upcomingPromotionalOffers: [],
              },
            },
            {
              id: 'synthetic-expired-d',
              title: 'Synthetic Expired D',
              productSlug: 'synthetic-game-d',
              price: {
                totalPrice: { discountPrice: 0, originalPrice: 1499, currencyCode: 'EUR' },
              },
              promotions: {
                promotionalOffers: [window('2026-12-03T16:00:00Z', '2026-12-10T16:00:00Z')],
                upcomingPromotionalOffers: [],
              },
            },
            // Malformed on purpose: no title. Must be skipped without failing the rest.
            {
              id: 'synthetic-malformed-e',
              productSlug: 'synthetic-game-e',
              price: { totalPrice: { discountPrice: 0, originalPrice: 1, currencyCode: 'EUR' } },
              promotions: { promotionalOffers: [window('2026-12-17T16:00:00Z', '2026-12-31T16:00:00Z')] },
            },
            // Same game listed twice in the catalog.
            {
              id: 'synthetic-free-a',
              title: 'Synthetic Free A',
              productSlug: 'synthetic-game-a',
              price: {
                totalPrice: { discountPrice: 0, originalPrice: 1999, currencyCode: 'EUR' },
              },
              promotions: {
                promotionalOffers: [window('2026-12-17T16:00:00Z', '2026-12-31T16:00:00Z')],
                upcomingPromotionalOffers: [],
              },
            },
          ],
        },
      },
    },
  };
}
