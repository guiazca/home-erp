import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CardsService } from './cards.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const H = '00000000-0000-4000-8000-00000000000a';
const PAY = '00000000-0000-4000-8000-0000000000b1';

/** The payment account is an active bank account in `currency`; the card is in EUR. */
function makeService(paymentCurrency: string) {
  const transaction = vi.fn(() => Promise.resolve(undefined));
  const prisma = {
    financialAccount: {
      findFirst: vi.fn(() => Promise.resolve({ status: 'ACTIVE', kind: 'ASSET', currency: paymentCurrency })),
    },
    $transaction: transaction,
  };
  return { service: new CardsService(prisma as unknown as PrismaService), transaction };
}

const input = {
  name: 'Cartão Sintético',
  currency: 'EUR',
  closingDay: 5,
  dueDay: 20,
  paymentAccountId: PAY,
};

describe('card payment account currency (FIN-24)', () => {
  it('refuses a payment account in another currency than the card', async () => {
    const { service, transaction } = makeService('USD');
    await expect(service.create(H, input)).rejects.toBeInstanceOf(BadRequestException);
    expect(transaction).not.toHaveBeenCalled();
  });
});
