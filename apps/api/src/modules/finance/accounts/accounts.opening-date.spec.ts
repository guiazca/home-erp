import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AccountsService } from './accounts.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { Prisma } from '@prisma/client';

/**
 * FIN-47: the opening balance of an account counts from its opening date, on every screen.
 * The dashboard and the reports already count an account once it is opened by the cut-off
 * or already has postings by then. The account list's `currentBalance` must follow the same rule.
 */

const dec = (v: string) => ({ toString: () => v });
const HOUSEHOLD = 'h1';
const TODAY = '2026-12-25T12:00:00.000Z';

interface Row {
  accountId?: string;
  currency: string;
  _sum: { amount: ReturnType<typeof dec> };
}

/** One account: opened on `openingDate`, with postings in all-time and up-to-today sums. */
function makeService(opts: { openingDate: string; allRows: Row[]; currentRows: Row[] }) {
  const prisma = {
    household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ timezone: 'Europe/Lisbon' })) },
    financialAccount: {
      findMany: vi.fn(() =>
        Promise.resolve([
          {
            id: 'acc',
            name: 'Conta',
            kind: 'ASSET',
            type: 'CHECKING',
            currency: 'EUR',
            country: null,
            institution: null,
            holderPersonId: null,
            openingBalance: dec('1000.00'),
            openingBalanceDate: new Date(`${opts.openingDate}T00:00:00.000Z`),
            status: 'ACTIVE',
            sortOrder: 0,
          },
        ]),
      ),
    },
    posting: {
      // The up-to-today sum carries a `transaction.date` filter; the all-time sum and the
      // "has movements" query do not.
      groupBy: vi.fn((args: { where: { transaction?: { date?: unknown } } }) =>
        Promise.resolve(args.where.transaction?.date ? opts.currentRows : opts.allRows),
      ),
    },
  };
  return new AccountsService(prisma as unknown as PrismaService);
}

const postingRow = (amount: string): Row => ({ accountId: 'acc', currency: 'EUR', _sum: { amount: dec(amount) } });

describe('AccountsService: opening balance from the opening date (FIN-47)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(TODAY));
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it('does not count the opening balance of an account opened after today, with no movements yet', async () => {
    const service = makeService({ openingDate: '2027-01-10', allRows: [], currentRows: [] });
    const [acc] = await service.listWithBalances(HOUSEHOLD, { role: 'OWNER', personId: null });
    expect(new Prisma.Decimal(acc!.currentBalance).toFixed(2)).toBe('0.00');
  });

  it('keeps the all-time balance unchanged for the same account (no date cut-off)', async () => {
    const service = makeService({ openingDate: '2027-01-10', allRows: [], currentRows: [] });
    const [acc] = await service.listWithBalances(HOUSEHOLD, { role: 'OWNER', personId: null });
    expect(new Prisma.Decimal(acc!.balance).toFixed(2)).toBe('1000.00');
  });

  it('counts the opening balance when the account was opened before today', async () => {
    const service = makeService({
      openingDate: '2026-12-01',
      allRows: [postingRow('-100.00')],
      currentRows: [postingRow('-100.00')],
    });
    const [acc] = await service.listWithBalances(HOUSEHOLD, { role: 'OWNER', personId: null });
    expect(new Prisma.Decimal(acc!.currentBalance).toFixed(2)).toBe('900.00');
  });

  it('counts the opening balance when the account is opened exactly today', async () => {
    const service = makeService({ openingDate: '2026-12-25', allRows: [], currentRows: [] });
    const [acc] = await service.listWithBalances(HOUSEHOLD, { role: 'OWNER', personId: null });
    expect(new Prisma.Decimal(acc!.currentBalance).toFixed(2)).toBe('1000.00');
  });

  it('counts the opening balance of a future-opened account that already had a posting by today (same rule as the dashboard)', async () => {
    const service = makeService({
      openingDate: '2027-01-10',
      allRows: [postingRow('-100.00')],
      currentRows: [postingRow('-100.00')],
    });
    const [acc] = await service.listWithBalances(HOUSEHOLD, { role: 'OWNER', personId: null });
    expect(new Prisma.Decimal(acc!.currentBalance).toFixed(2)).toBe('900.00');
  });
});
