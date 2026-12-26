import { BadRequestException } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { CardsService } from './cards.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

/**
 * A card's payment account must be a bank or cash account that is active, the
 * same rule `update` applies. `create` used to accept a credit card or an
 * archived account as the payment account.
 */
function buildService(paymentAccount: { kind: string; status: string; currency?: string } | null) {
  const prisma = {
    financialAccount: {
      findFirst: vi.fn(() => Promise.resolve(paymentAccount ? { id: 'pay-acc', ...paymentAccount } : null)),
    },
    $transaction: vi.fn(() => Promise.reject(new Error('should not reach the write'))),
  };
  return new CardsService(prisma as unknown as PrismaService);
}

const baseInput = { name: 'Visa', currency: 'EUR', closingDay: 5, dueDay: 20, paymentAccountId: 'pay-acc' };

describe('CardsService.create payment account', () => {
  it('accepts an active bank account as the payment account', async () => {
    const service = buildService({ kind: 'ASSET', status: 'ACTIVE', currency: 'EUR' });
    // Passes the check; the mock then rejects the write, which is the stop expected here.
    await expect(service.create('h1', baseInput)).rejects.toThrow('should not reach the write');
  });

  it('refuses a credit card as the payment account', async () => {
    const service = buildService({ kind: 'LIABILITY', status: 'ACTIVE', currency: 'EUR' });
    await expect(service.create('h1', baseInput)).rejects.toBeInstanceOf(BadRequestException);
  });

  it('refuses an archived account as the payment account', async () => {
    const service = buildService({ kind: 'ASSET', status: 'ARCHIVED', currency: 'EUR' });
    await expect(service.create('h1', baseInput)).rejects.toBeInstanceOf(BadRequestException);
  });
});

// FIN-96: create used to accept a blank name and store it untrimmed; update refuses a blank name.
describe('CardsService.create name', () => {
  it('refuses a name that is only spaces', async () => {
    const service = buildService(null);
    await expect(service.create('h1', { ...baseInput, name: '   ', paymentAccountId: undefined })).rejects.toBeInstanceOf(
      BadRequestException,
    );
  });

  it('stores the name trimmed', async () => {
    let stored: { name?: string } | undefined;
    const tx = {
      household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ timezone: 'Europe/Lisbon' })) },
      financialAccount: {
        create: vi.fn((a: { data: { name?: string } }) => {
          stored = a.data;
          return Promise.reject(new Error('stop'));
        }),
      },
    };
    const prisma = {
      financialAccount: { findFirst: vi.fn() },
      $transaction: vi.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    };
    const service = new CardsService(prisma as unknown as PrismaService);
    await expect(service.create('h1', { ...baseInput, name: '  Visa  ', paymentAccountId: undefined })).rejects.toThrow('stop');
    expect(stored?.name).toBe('Visa');
  });
});
