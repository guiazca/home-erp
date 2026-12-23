import { describe, expect, it, vi } from 'vitest';
import { buildBalanceSummary, countTransferCandidates } from './balances';
import { ReportsService } from './reports.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const p = (accountId: string, amount: string, currency = 'EUR', baseAmount: string | null = null) => ({
  accountId,
  accountName: accountId,
  accountCurrency: currency,
  amount,
  currency,
  baseAmount,
});

describe('buildBalanceSummary', () => {
  it('sums per account and net worth; a transfer does not change net worth', () => {
    const r = buildBalanceSummary([p('a', '1000'), p('b', '500'), p('a', '-200'), p('b', '200')], 'EUR');
    expect(r.accounts.find((a) => a.accountId === 'a')!.balance).toBe('800.000000');
    expect(r.accounts.find((a) => a.accountId === 'b')!.balance).toBe('700.000000');
    expect(r.netWorth).toBe('1500.000000');
  });

  it('uses base amount for foreign currency and reports unconverted', () => {
    const r = buildBalanceSummary([p('u', '100', 'USD', '92.5'), p('v', '10', 'USD')], 'EUR');
    expect(r.netWorth).toBe('92.500000');
    expect(r.unconvertedCount).toBe(1);
  });
});

describe('countTransferCandidates', () => {
  const m = (id: string, accountId: string, amount: string, day: number) => ({
    id,
    accountId,
    amount,
    currency: 'EUR',
    date: new Date(Date.UTC(2026, 10, day)),
  });
  it('flags opposite movements in different accounts within 3 days', () => {
    expect(countTransferCandidates([m('1', 'a', '-50', 5), m('2', 'b', '50', 6)])).toBe(2);
  });
  it('ignores same account, far dates and different amounts', () => {
    expect(countTransferCandidates([m('1', 'a', '-50', 5), m('2', 'a', '50', 5)])).toBe(0);
    expect(countTransferCandidates([m('1', 'a', '-50', 5), m('2', 'b', '50', 9)])).toBe(0);
    expect(countTransferCandidates([m('1', 'a', '-50', 5), m('2', 'b', '51', 5)])).toBe(0);
  });
});

describe('ReportsService.balances household isolation', () => {
  it('filters postings by household through the transaction', async () => {
    const findMany = vi.fn(() => []);
    const prisma = {
      household: { findUniqueOrThrow: vi.fn(() => ({ baseCurrency: 'EUR' })) },
      posting: { findMany },
      financialAccount: { findMany: vi.fn(() => []) },
    };
    const r = await new ReportsService(prisma as unknown as PrismaService, { forPeriod: () => Promise.resolve([]) } as never).balances(
      'hh-1',
      new Date('2026-11-10'),
      { role: 'OWNER', personId: null },
    );
    const args = findMany.mock.calls[0] as unknown as [{ where: { transaction: { householdId: string } } }];
    expect(args[0].where.transaction.householdId).toBe('hh-1');
    expect(r.netWorth).toBe('0.000000');
  });
});

describe('buildBalanceSummary per currency', () => {
  it('totals balances per account currency without mixing them', () => {
    const p = (accountId: string, currency: string, amount: string) => ({
      accountId,
      accountName: accountId,
      accountCurrency: currency,
      amount,
      currency,
      baseAmount: null,
    });
    const s = buildBalanceSummary([p('a', 'EUR', '100'), p('b', 'BRL', '500'), p('c', 'BRL', '-50')], 'EUR');
    expect(s.byCurrency.map((c) => [c.currency, Number(c.balance)])).toEqual([
      ['BRL', 450],
      ['EUR', 100],
    ]);
  });
});

describe('buildBalanceSummary cross-currency transfer legs', () => {
  it('does not count the foreign-currency counterpart legs as account money or as unconverted', () => {
    const p = (accountId: string, accountCurrency: string, currency: string, amount: string) => ({
      accountId,
      accountName: accountId,
      accountCurrency,
      amount,
      currency,
      baseAmount: null,
    });
    const s = buildBalanceSummary(
      [p('bb', 'BRL', 'BRL', '-600'), p('bb', 'BRL', 'EUR', '-100'), p('mil', 'EUR', 'EUR', '100'), p('mil', 'EUR', 'BRL', '600')],
      'EUR',
    );
    const bal = Object.fromEntries(s.accounts.map((a) => [a.accountId, Number(a.balance)]));
    expect(bal).toEqual({ bb: -600, mil: 100 });
    expect(s.unconvertedCount).toBe(1);
  });
});
