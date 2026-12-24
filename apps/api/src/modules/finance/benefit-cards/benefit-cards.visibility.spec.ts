import { describe, it, expect, vi } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { BenefitCardsService } from './benefit-cards.service';

vi.mock('../../../platform/visibility/holder-visibility', () => ({
  hiddenAccountIds: vi.fn(() => Promise.resolve(['hidden-card'])),
}));

/** Only the reads assertVisibleCard makes; the card lookup is recorded so the test can inspect it. */
function serviceWithCard(found: boolean) {
  const findFirst = vi.fn((_args: { where: unknown }) => Promise.resolve(found ? { id: 'card-1' } : null));
  const prisma = { financialAccount: { findFirst } };
  const service = new BenefitCardsService(prisma as never, {} as never, {} as never);
  return { service, findFirst };
}

describe('BenefitCardsService.assertVisibleCard (FIN-11)', () => {
  it('keeps the requested id in the lookup when some account is hidden from the viewer', async () => {
    const { service, findFirst } = serviceWithCard(true);

    await service.assertVisibleCard('H', 'card-1', { role: 'MEMBER', personId: 'p1' });

    const where = findFirst.mock.calls[0]?.[0]?.where as { id: { equals: string; notIn: string[] } };
    // Before the fix the spread replaced `id`, so any card of the household passed this check.
    expect(where.id).toEqual({ equals: 'card-1', notIn: ['hidden-card'] });
  });

  it('refuses a card id that is not visible, even when hidden accounts exist', async () => {
    const { service } = serviceWithCard(false);
    await expect(service.assertVisibleCard('H', 'other-card', { role: 'MEMBER', personId: 'p1' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });
});
