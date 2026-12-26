import { describe, expect, it, vi } from 'vitest';
import {
  buildConsolidatedReport,
  restrictToAccount,
  restrictToCategory,
  restrictToCurrency,
  restrictToOwner,
  type ReportTransaction,
} from './consolidated-report';
import { ReportsService } from './reports.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { add } from '../../../shared/money';

const ALICE = 'owner-a';
const BOB = 'owner-b';

function expense(owner: string, cat: string, amount: string, kind = 'EXPENSE'): ReportTransaction {
  return {
    kind,
    status: 'CLEARED',
    postings: [
      {
        accountId: `acc-${owner}`,
        accountOwnerId: owner,
        categoryId: null,
        categoryName: null,
        amount: `-${amount}`,
        currency: 'EUR',
        baseAmount: null,
      },
      { accountId: null, accountOwnerId: null, categoryId: cat, categoryName: cat, amount, currency: 'EUR', baseAmount: null },
    ],
  };
}

/** A transfer without a fee: money between accounts, no category line. */
function plainTransfer(amount: string, date?: string): ReportTransaction {
  const line = (accountId: string, value: string) => ({
    accountId,
    accountOwnerId: null,
    categoryId: null,
    categoryName: null,
    amount: value,
    currency: 'EUR',
    baseAmount: null,
  });
  return {
    ...(date ? { date: new Date(`${date}T10:00:00Z`) } : {}),
    kind: 'TRANSFER',
    status: 'CLEARED',
    postings: [line('a', `-${amount}`), line('b', amount)],
  };
}

describe('buildConsolidatedReport', () => {
  it('totals a category the same regardless of who paid', () => {
    const r = buildConsolidatedReport([expense(ALICE, 'power', '40.00'), expense(BOB, 'power', '35.50')], 'EUR');
    expect(r.expensesByCategory).toEqual([
      { categoryId: 'power', name: 'power', total: '75.500000', gross: '75.500000', refunds: '0.000000' },
    ]);
    expect(r.expenses).toBe('75.500000');
  });

  it('person totals add up to the consolidated total', () => {
    const r = buildConsolidatedReport([expense(ALICE, 'a', '10'), expense(BOB, 'b', '5.25')], 'EUR');
    const sum = add(...r.expensesByPerson.map((p) => p.total));
    expect(sum.toFixed(6)).toBe(r.expenses);
  });

  it('ignores transfers, card payments and cancelled movements', () => {
    const cancelled = { ...expense(ALICE, 'a', '9'), status: 'CANCELLED' };
    const r = buildConsolidatedReport([plainTransfer('100'), expense(ALICE, 'a', '50', 'CARD_PAYMENT'), cancelled], 'EUR');
    expect(r.expenses).toBe('0.000000');
    expect(r.income).toBe('0.000000');
  });

  it('counts income (negative category posting) and net', () => {
    const income: ReportTransaction = {
      kind: 'INCOME',
      status: 'CLEARED',
      postings: [
        { accountId: 'x', accountOwnerId: ALICE, categoryId: null, categoryName: null, amount: '1000', currency: 'EUR', baseAmount: null },
        {
          accountId: null,
          accountOwnerId: null,
          categoryId: 'pay',
          categoryName: 'pay',
          amount: '-1000',
          currency: 'EUR',
          baseAmount: null,
        },
      ],
    };
    const r = buildConsolidatedReport([income, expense(BOB, 'a', '200')], 'EUR');
    expect(r.net).toBe('800.000000');
  });

  it('nets a refund against its category and reports it', () => {
    const r = buildConsolidatedReport([expense(ALICE, 'a', '100'), expense(BOB, 'a', '-30')], 'EUR');
    expect(r.expensesByCategory[0]?.total).toBe('70.000000');
    expect(r.expenses).toBe('70.000000');
    expect(r.refunds).toBe('30.000000');
  });

  it('builds the daily flow with a running net, ordered by date', () => {
    const d1 = { ...expense(ALICE, 'a', '40'), date: new Date('2026-11-05T10:00:00Z') };
    const d2 = { ...expense(BOB, 'a', '10'), date: new Date('2026-11-02T10:00:00Z') };
    const r = buildConsolidatedReport([d1, d2], 'EUR');
    expect(r.dailyFlow.map((d) => d.date)).toEqual(['2026-11-02', '2026-11-05']);
    expect(r.dailyFlow[1]?.cumulativeNet).toBe('-50.000000');
  });

  it('skips foreign-currency movements without a base amount and reports them', () => {
    const usd = expense(ALICE, 'a', '10');
    usd.postings[1]!.currency = 'USD';
    const r = buildConsolidatedReport([usd], 'EUR');
    expect(r.unconvertedCount).toBe(1);
    expect(r.expenses).toBe('0.000000');
  });
});

describe('ReportsService household isolation', () => {
  it('filters every query by household', async () => {
    const findMany = vi.fn(() => []);
    const prisma = {
      household: { findUniqueOrThrow: vi.fn(() => ({ baseCurrency: 'EUR' })) },
      transaction: { findMany },
      refundLink: { findMany: vi.fn(() => []) },
    };
    await new ReportsService(prisma as unknown as PrismaService, { forPeriod: () => Promise.resolve([]) } as never).monthly(
      'hh-1',
      new Date('2026-11-10'),
      { role: 'OWNER', personId: null },
    );
    const args = findMany.mock.calls[0] as unknown as [{ where: { householdId: string } }];
    expect(args[0].where.householdId).toBe('hh-1');
    const links = prisma.refundLink.findMany.mock.calls[0] as unknown as [
      { where: { householdId: string; credit: { householdId: string }; expense: { householdId: string } } },
    ];
    expect([links[0].where.householdId, links[0].where.credit.householdId, links[0].where.expense.householdId]).toEqual([
      'hh-1',
      'hh-1',
      'hh-1',
    ]);
    expect(prisma.household.findUniqueOrThrow.mock.calls[0]).toEqual([{ where: { id: 'hh-1' }, select: { baseCurrency: true } }]);
  });
});

describe('buildConsolidatedReport per currency', () => {
  const tx = (kind: string, amount: string, currency: string, cat: string, baseAmount: string | null = null) => ({
    kind,
    status: 'POSTED',
    postings: [
      {
        accountId: 'a',
        accountOwnerId: null,
        categoryId: null,
        categoryName: null,
        amount: kind === 'INCOME' ? amount : `-${amount}`,
        currency,
        baseAmount: null,
      },
      {
        accountId: null,
        accountOwnerId: null,
        categoryId: cat,
        categoryName: cat,
        amount: kind === 'INCOME' ? `-${amount}` : amount,
        currency,
        baseAmount,
      },
    ],
  });

  it('keeps EUR and BRL totals apart and never adds them', () => {
    const r = buildConsolidatedReport(
      [
        tx('INCOME', '2000.00', 'EUR', 'Salário'),
        tx('EXPENSE', '100.00', 'EUR', 'Luz'),
        tx('INCOME', '5000.00', 'BRL', 'Salário'),
        tx('EXPENSE', '300.00', 'BRL', 'Luz'),
        tx('EXPENSE', '50.00', 'BRL', 'Luz'),
        tx('EXPENSE', '-20.00', 'BRL', 'Luz'),
      ],
      'EUR',
    );
    const eur = r.byCurrency.find((c) => c.currency === 'EUR')!;
    const brl = r.byCurrency.find((c) => c.currency === 'BRL')!;
    expect(eur.income).toBe('2000.000000');
    expect(eur.expenses).toBe('100.000000');
    expect(brl.income).toBe('5000.000000');
    expect(brl.expenses).toBe('330.000000');
    expect(brl.refunds).toBe('20.000000');
    expect(brl.expensesByCategory).toHaveLength(1);
    expect(brl.expensesByCategory[0]!.total).toBe('330.000000');
    // Base totals ignore BRL without a rate and say so.
    expect(r.expenses).toBe('100.000000');
    expect(r.unconvertedCount).toBe(4);
    expect(r.unconverted).toHaveLength(1);
    expect(r.unconverted[0]!.currency).toBe('BRL');
    expect(r.unconverted[0]!.expenses).toBe('330.000000');
  });

  it('keeps per-currency totals when a base amount exists', () => {
    const r = buildConsolidatedReport([tx('EXPENSE', '100.00', 'BRL', 'Luz', '16.00')], 'EUR');
    expect(r.expenses).toBe('16.000000');
    expect(r.byCurrency[0]!.expenses).toBe('100.000000');
    expect(r.unconverted).toEqual([]);
  });
});

describe('ReportsService person filter', () => {
  it('only counts movements of accounts owned by the selected membership', async () => {
    const posting = (owner: string | null, amount: string, cat: boolean) => ({
      accountId: cat ? null : 'acc',
      categoryId: cat ? 'c1' : null,
      amount,
      currency: 'EUR',
      baseAmount: null,
      account: cat ? null : { holderPersonId: owner },
      category: cat ? { name: 'Luz' } : null,
    });
    const row = (owner: string, v: string) => ({
      kind: 'EXPENSE',
      status: 'CLEARED',
      date: new Date('2026-11-10T00:00:00Z'),
      postings: [posting(owner, `-${v}`, false), posting(null, v, true)],
    });
    const prisma = {
      household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ baseCurrency: 'EUR' })) },
      refundLink: { findMany: vi.fn(() => Promise.resolve([])) },
      transaction: { findMany: vi.fn(() => Promise.resolve([row('m1', '10'), row('m2', '30')])) },
    };
    const service = new ReportsService(prisma as unknown as PrismaService, { forPeriod: () => Promise.resolve([]) } as never);
    const all = await service.monthly('h', new Date('2026-11-15'), { role: 'OWNER', personId: null });
    const m1 = await service.monthly('h', new Date('2026-11-15'), { role: 'OWNER', personId: null }, 'm1');
    expect(all.expenses).toBe('40.000000');
    expect(m1.expenses).toBe('10.000000');
    // Every transaction read of the report is scoped to the household asked for (I1).
    expect(prisma.transaction.findMany).toHaveBeenCalledWith(
      expect.objectContaining({ where: expect.objectContaining({ householdId: 'h' }) }),
    );
  });
});

describe('ReportsService with reporting rates', () => {
  it('converts BRL to EUR only with a valid rate and keeps per-currency totals', async () => {
    const p = (accountId: string | null, categoryId: string | null, amount: string) => ({
      accountId,
      categoryId,
      amount,
      currency: 'BRL',
      baseAmount: null,
      account: accountId ? { holderPersonId: null } : null,
      category: categoryId ? { name: 'Luz' } : null,
    });
    const row = (date: string) => ({
      kind: 'EXPENSE',
      status: 'CLEARED',
      date: new Date(date),
      postings: [p('acc', null, '-100'), p(null, 'c1', '100')],
    });
    const prisma = {
      household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ baseCurrency: 'EUR' })) },
      refundLink: { findMany: vi.fn(() => Promise.resolve([])) },
      transaction: { findMany: vi.fn(() => Promise.resolve([row('2026-11-10T00:00:00Z')])) },
    };
    const withRate = new ReportsService(
      prisma as unknown as PrismaService,
      {
        forPeriod: () =>
          Promise.resolve([
            {
              id: 'r1',
              fromCurrency: 'BRL',
              toCurrency: 'EUR',
              rate: '0.16',
              referenceDate: new Date('2026-11-05'),
              source: 'test',
              createdAt: new Date(),
            },
          ]),
      } as never,
    );
    const r = await withRate.monthly('h', new Date('2026-11-15'), { role: 'OWNER', personId: null });
    expect(r.expenses).toBe('16.000000');
    expect(r.unconvertedCount).toBe(0);
    expect(r.byCurrency[0]!.expenses).toBe('100.000000');
    expect(r.ratesUsed[0]).toMatchObject({ rate: '0.16', source: 'test' });

    const without = new ReportsService(prisma as unknown as PrismaService, { forPeriod: () => Promise.resolve([]) } as never);
    const n = await without.monthly('h', new Date('2026-11-15'), { role: 'OWNER', personId: null });
    expect(n.expenses).toBe('0.000000');
    expect(n.unconvertedCount).toBe(1);
    expect(n.ratesUsed).toEqual([]);
  });
});

describe('ReportsService JSON export', () => {
  const rows = [
    {
      date: new Date('2026-11-05'),
      kind: 'EXPENSE',
      status: 'POSTED',
      description: 'Synthetic groceries',
      postings: [{ amount: { toString: () => '-12.340000' }, currency: 'EUR', account: { name: 'Main' }, category: { name: 'Food' } }],
    },
  ];

  it('scopes by household and keeps amounts as exact strings', async () => {
    const findMany = vi.fn(() => rows);
    const service = new ReportsService({ transaction: { findMany } } as unknown as PrismaService, {} as never);
    const out = await service.exportTransactionsJson(
      'hh-9',
      new Date('2026-11-01'),
      new Date('2026-11-30'),
      {},
      { role: 'OWNER', personId: null },
    );
    const args = findMany.mock.calls[0] as unknown as [{ where: { householdId: string } }];
    expect(args[0].where.householdId).toBe('hh-9');
    expect(out.mode).toBe('ledger');
    expect(out.rows).toEqual([
      {
        date: '2026-11-05',
        kind: 'EXPENSE',
        status: 'POSTED',
        description: 'Synthetic groceries',
        account: 'Main',
        category: 'Food',
        amount: '-12.340000',
        currency: 'EUR',
      },
    ]);
  });

  it('returns one row per transaction in simple mode', async () => {
    const service = new ReportsService({ transaction: { findMany: vi.fn(() => rows) } } as unknown as PrismaService, {} as never);
    const out = await service.exportTransactionsJson(
      'hh-9',
      new Date('2026-11-01'),
      new Date('2026-11-30'),
      { mode: 'simple' },
      { role: 'OWNER', personId: null },
    );
    expect(out.mode).toBe('simple');
    expect(out.rows).toHaveLength(1);
    expect(out.rows[0]).toMatchObject({ amount: '-12.340000', to_account: '' });
  });
});

describe('person view of a transfer fee between two holders (FIN-002)', () => {
  const line = (accountId: string | null, owner: string | null, amount: string, currency = 'EUR', categoryId: string | null = null) => ({
    accountId,
    accountOwnerId: owner,
    categoryId,
    categoryName: categoryId,
    amount,
    currency,
    baseAmount: null,
  });
  const fee = [line('a', ALICE, '-5'), line(null, null, '5', 'EUR', 'fees')];
  const sameCurrency = [line('a', ALICE, '-500'), line('b', BOB, '500'), ...fee];
  // Between currencies each one closes on its own through counterpart legs.
  const crossCurrency = [
    line('a', ALICE, '-500'),
    line('b', BOB, '3100', 'BRL'),
    line('b', BOB, '500'),
    line('a', ALICE, '-3100', 'BRL'),
    ...fee,
  ];

  it.each([
    ['same currency', sameCurrency],
    ['same currency, any line order', [...sameCurrency].reverse()],
    ['between currencies', crossCurrency],
  ])('gives the whole fee to the paying holder and nothing to the receiver: %s', (_label, postings) => {
    const transfer: ReportTransaction = { kind: 'TRANSFER', status: 'CLEARED', postings };
    const expected = [{ personId: ALICE, total: '5.000000' }];
    expect(buildConsolidatedReport([transfer], 'EUR').expensesByPerson).toEqual(expected);
    expect(buildConsolidatedReport(restrictToOwner([transfer], ALICE), 'EUR').expensesByPerson).toEqual(expected);
    expect(restrictToOwner([transfer], BOB)).toEqual([]);
  });
});

describe('monthly report views: account, category and currency (issue #7)', () => {
  const pay = (accountId: string, amount: string, currency = 'EUR') => ({
    accountId,
    accountOwnerId: null,
    categoryId: null,
    categoryName: null,
    amount,
    currency,
    baseAmount: null,
  });
  const reported = (categoryId: string, amount: string, currency = 'EUR') => ({
    accountId: null,
    accountOwnerId: null,
    categoryId,
    categoryName: categoryId,
    amount,
    currency,
    baseAmount: null,
  });

  it('a mixed payment keeps only the share paid from the chosen account', () => {
    const mixed: ReportTransaction = {
      kind: 'EXPENSE',
      status: 'CLEARED',
      postings: [pay('acc-a', '-10'), pay('acc-b', '-20'), reported('c1', '30')],
    };
    const share = buildConsolidatedReport(restrictToAccount([mixed], 'acc-a'), 'EUR');
    expect(share.expenses).toBe('10.000000');
    expect(restrictToAccount([mixed], 'acc-z')).toEqual([]);
  });

  it('keeps the category and currency views apart and never converts them', () => {
    const txs: ReportTransaction[] = [
      { kind: 'EXPENSE', status: 'CLEARED', postings: [pay('acc-a', '-10'), reported('c1', '10')] },
      { kind: 'EXPENSE', status: 'CLEARED', postings: [pay('acc-b', '-30'), reported('c2', '30')] },
      { kind: 'EXPENSE', status: 'CLEARED', postings: [pay('acc-a', '-50', 'BRL'), reported('c1', '50', 'BRL')] },
    ];
    expect(buildConsolidatedReport(restrictToCategory(txs, 'c2'), 'EUR').expenses).toBe('30.000000');
    const brl = buildConsolidatedReport(restrictToCurrency(txs, 'BRL'), 'EUR');
    expect(brl.byCurrency.map((c) => c.currency)).toEqual(['BRL']);
    expect(brl.expenses).toBe('0.000000');
  });
});

describe('ReportsService account, category and currency filters (issue #7)', () => {
  const posting = (accountId: string | null, owner: string | null, categoryId: string | null, amount: string, currency = 'EUR') => ({
    accountId,
    categoryId,
    amount,
    currency,
    baseAmount: null,
    account: accountId ? { holderPersonId: owner } : null,
    category: categoryId ? { name: categoryId } : null,
  });
  const row = (account: string, category: string, amount: string, currency = 'EUR') => ({
    id: `t-${account}-${category}-${amount}`,
    kind: 'EXPENSE',
    status: 'CLEARED',
    date: new Date('2026-11-10T00:00:00Z'),
    postings: [posting(account, null, null, `-${amount}`, currency), posting(null, null, category, amount, currency)],
  });
  const prisma = () => ({
    household: { findUniqueOrThrow: vi.fn(() => Promise.resolve({ baseCurrency: 'EUR' })) },
    refundLink: { findMany: vi.fn(() => Promise.resolve([])) },
    transaction: {
      findMany: vi.fn(() => Promise.resolve([row('acc-a', 'c1', '10'), row('acc-b', 'c2', '30'), row('acc-a', 'c1', '50', 'BRL')])),
    },
  });
  const service = (p: unknown) => new ReportsService(p as PrismaService, { forPeriod: () => Promise.resolve([]) } as never);
  const viewer = { role: 'OWNER', personId: null } as const;
  const march = new Date('2026-11-15');

  it('narrows the same movements by account, category and currency', async () => {
    const s = service(prisma());
    expect((await s.monthly('h', march, viewer)).expenses).toBe('40.000000');
    expect((await s.monthly('h', march, viewer, undefined, { accountId: 'acc-a' })).expenses).toBe('10.000000');
    expect((await s.monthly('h', march, viewer, undefined, { categoryId: 'c2' })).expenses).toBe('30.000000');
    const brl = await s.monthly('h', march, viewer, undefined, { currency: 'BRL' });
    expect(brl.byCurrency.map((c) => c.currency)).toEqual(['BRL']);
  });

  it('matches nothing for an account or category that is not in the movements (foreign id)', async () => {
    const s = service(prisma());
    const foreign = await s.monthly('h', march, viewer, undefined, { accountId: 'acc-of-another-household' });
    expect(foreign.byCurrency).toEqual([]);
    expect(foreign.expenses).toBe('0.000000');
  });

  it('the yearly report takes the same views, and a foreign account matches nothing', async () => {
    const s = service(prisma());
    const eur = (r: Awaited<ReturnType<ReportsService['annual']>>) =>
      r.byCurrency.find((c) => c.currency === 'EUR')?.expenses ?? '0.000000';
    expect(eur(await s.annual('h', 2026, viewer))).toBe('40.000000');
    expect(eur(await s.annual('h', 2026, viewer, { accountId: 'acc-a' }))).toBe('10.000000');
    expect(eur(await s.annual('h', 2026, viewer, { categoryId: 'c2' }))).toBe('30.000000');
    const brl = await s.annual('h', 2026, viewer, { currency: 'BRL' });
    expect(brl.byCurrency.map((c) => c.currency)).toEqual(['BRL']);
    expect(eur(await s.annual('h', 2026, viewer, { accountId: 'acc-of-another-household' }))).toBe('0.000000');
  });
});
