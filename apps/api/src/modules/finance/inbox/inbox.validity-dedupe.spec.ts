import { describe, expect, it, vi } from 'vitest';
import { InboxService } from './inbox.controller';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type { RecurringService } from '../recurring/recurring.service';
import type { BenefitCardsService } from '../benefit-cards/benefit-cards.service';

const H = '00000000-0000-4000-8000-00000000000a';
const CARD = '00000000-0000-4000-8000-0000000000k1';

/**
 * A validity alert is one per card and expiry date. It is recognised by a stable key, never by
 * its title, which is translated text: a change of language must not duplicate it (FIN-17).
 */
function makeService(existing: boolean) {
  const findFirst = vi.fn((_args: { where: Record<string, unknown> }) => Promise.resolve(existing ? { id: 'old' } : null));
  const create = vi.fn((_args: { data: Record<string, unknown> }) => Promise.resolve({}));
  const benefits = {
    expiringValidity: vi.fn(() =>
      Promise.resolve([{ cardId: CARD, cardName: 'Cartão Sintético', amount: '12.00', currency: 'EUR', validUntil: '2027-01-31' }]),
    ),
  };
  const prisma = {
    reviewItem: { findFirst, create },
    $transaction: (fn: (t: unknown) => Promise<unknown>) => fn({ reviewItem: { findFirst, create }, $queryRaw: () => Promise.resolve([]) }),
  };
  const service = new InboxService(
    prisma as unknown as PrismaService,
    {} as RecurringService,
    undefined,
    benefits as unknown as BenefitCardsService,
  );
  return { service, findFirst, create };
}

describe('validity alerts are deduplicated by key, not by title (FIN-17)', () => {
  it('looks for an existing alert by its stable key, and skips it when found', async () => {
    const { service, findFirst, create } = makeService(true);

    await (service as unknown as { flagBenefitValidity: (h: string) => Promise<number> }).flagBenefitValidity(H);

    const where = findFirst.mock.calls[0]?.[0].where as { dedupeKey?: string; title?: unknown };
    expect(where.dedupeKey).toBe(`benefit-validity:${CARD}:2027-01-31`);
    expect(where.title).toBeUndefined();
    expect(create).not.toHaveBeenCalled();
  });

  it('stores the key on the alert it creates', async () => {
    const { service, create } = makeService(false);

    await (service as unknown as { flagBenefitValidity: (h: string) => Promise<number> }).flagBenefitValidity(H);

    const data = (create.mock.calls[0]?.[0] as unknown as { data: Record<string, unknown> }).data;
    expect(data.dedupeKey).toBe(`benefit-validity:${CARD}:2027-01-31`);
  });
});
