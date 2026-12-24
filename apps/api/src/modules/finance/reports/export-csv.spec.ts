import { describe, expect, it, vi } from 'vitest';
import { buildAnnualCsv, buildSimpleTransactionsCsv, buildTransactionsCsv, toSimpleRow, type ExportRow } from './export-csv';
import { ReportsService } from './reports.service';
import type { PrismaService } from '../../../platform/prisma/prisma.service';

const row = (over: Partial<ExportRow> = {}): ExportRow => ({
  date: '2026-11-10',
  kind: 'EXPENSE',
  status: 'CLEARED',
  description: 'Groceries',
  account: 'Checking',
  category: 'Food',
  amount: '-12.500000',
  currency: 'EUR',
  ...over,
});

describe('buildTransactionsCsv', () => {
  it('writes a header and keeps amounts as exact strings', () => {
    expect(buildTransactionsCsv([row()])).toBe(
      'date,kind,status,description,account,category,amount,currency\r\n2026-11-10,EXPENSE,CLEARED,Groceries,Checking,Food,-12.500000,EUR\r\n',
    );
  });
  it('quotes commas, quotes and newlines', () => {
    const csv = buildTransactionsCsv([row({ description: 'A "b", c\nd' })]);
    expect(csv).toContain('"A ""b"", c\nd"');
  });
  it('neutralises formula injection in text cells', () => {
    const csv = buildTransactionsCsv([row({ description: '=HYPERLINK("x")' })]);
    expect(csv).toContain(`"'=HYPERLINK(""x"")"`);
  });
});

describe('ReportsService.exportTransactionsCsv', () => {
  it('scopes the query by household and exports one row per posting', async () => {
    const findMany = vi.fn().mockResolvedValue([
      {
        date: new Date('2026-11-10'),
        kind: 'EXPENSE',
        status: 'CLEARED',
        description: 'Power',
        postings: [
          { amount: { toString: () => '-40.000000' }, currency: 'EUR', account: { name: 'Checking' }, category: null },
          { amount: { toString: () => '40.000000' }, currency: 'EUR', account: null, category: { name: 'Electricity' } },
        ],
      },
    ]);
    const prisma = { transaction: { findMany } };
    const service = new ReportsService(prisma as unknown as PrismaService, {} as never);
    const csv = await service.exportTransactionsCsv(
      'hh-1',
      new Date('2026-11-01'),
      new Date('2026-11-30'),
      {},
      { role: 'OWNER', personId: null },
    );
    expect(findMany.mock.calls[0]![0].where.householdId).toBe('hh-1');
    expect(csv.split('\r\n').length).toBe(4); // header + 2 rows + trailing
    expect(csv).toContain('Checking,,-40.000000,EUR');
    expect(csv).toContain(',,Electricity,40.000000,EUR');
  });

  it('writes every amount in the same format, as the database returns decimals without trailing zeros (senior review, 01b FIN-35)', async () => {
    // A real Prisma Decimal prints "-40", not "-40.000000".
    const findMany = vi.fn().mockResolvedValue([
      {
        date: new Date('2026-11-10'),
        kind: 'EXPENSE',
        status: 'CLEARED',
        description: 'Move',
        postings: [
          { amount: { toString: () => '-40' }, currency: 'EUR', account: { name: 'Checking' }, category: null },
          { amount: { toString: () => '40' }, currency: 'EUR', account: null, category: { name: 'Electricity' } },
        ],
      },
    ]);
    const service = new ReportsService({ transaction: { findMany } } as unknown as PrismaService, {} as never);
    const csv = await service.exportTransactionsCsv(
      'hh-1',
      new Date('2026-11-01'),
      new Date('2026-11-30'),
      {},
      { role: 'OWNER', personId: null },
    );
    expect(csv).toContain('Move,Checking,,-40.000000,EUR');
    expect(csv).toContain('Move,,Electricity,40.000000,EUR');
  });
});

describe('buildAnnualCsv', () => {
  const report = {
    year: 2026,
    baseCurrency: 'EUR',
    months: [
      {
        month: 1,
        income: '100.000000',
        expenses: '40.000000',
        grossExpenses: '55.000000',
        refunds: '15.000000',
        net: '60.000000',
        cumulativeNet: '60.000000',
      },
      {
        month: 2,
        income: '0.000000',
        expenses: '70.500000',
        grossExpenses: '70.500000',
        refunds: '0.000000',
        net: '-70.500000',
        cumulativeNet: '-10.500000',
      },
    ],
    expensesByCategory: [{ name: '=Food, "bulk"', total: '110.500000', gross: '125.500000', refunds: '15.000000' }],
  };
  it('writes month and category rows with exact string amounts', () => {
    const lines = buildAnnualCsv(report).split('\r\n');
    expect(lines[0]).toBe('section,period,currency,income,expenses,net,cumulative_net,gross_expenses,refunds');
    expect(lines[1]).toBe('month,2026-01,EUR,100.000000,40.000000,60.000000,60.000000,55.000000,15.000000');
    expect(lines[2]).toBe('month,2026-02,EUR,0.000000,70.500000,-70.500000,-10.500000,70.500000,0.000000');
  });
  it('appends each original currency and what could not be converted', () => {
    const month = {
      month: 3,
      income: '0.000000',
      expenses: '500.000000',
      grossExpenses: '500.000000',
      refunds: '0.000000',
      net: '-500.000000',
    };
    const lines = buildAnnualCsv({
      ...report,
      byCurrency: [{ currency: 'BRL', months: [month] }],
      unconverted: [{ currency: 'BRL', income: '0.000000', expenses: '500.000000' }],
    }).split('\r\n');
    expect(lines).toContain('currency_month,2026-03,BRL,0.000000,500.000000,-500.000000,,500.000000,0.000000');
    expect(lines).toContain('unconverted,2026,BRL,0.000000,500.000000,,,,');
  });
  it('neutralises formulas and quotes category names', () => {
    expect(buildAnnualCsv(report)).toContain(`category,"'=Food, ""bulk""",EUR,,110.500000,,,125.500000,15.000000`);
  });
});

describe('ReportsService.exportAnnualCsv', () => {
  it('delegates to the household-scoped annual report', async () => {
    const svc = new ReportsService({} as PrismaService, {} as never);
    const spy = vi
      .spyOn(svc, 'annual')
      .mockResolvedValue({ ...({} as object), year: 2026, baseCurrency: 'EUR', months: [], expensesByCategory: [] } as never);
    const csv = await svc.exportAnnualCsv('h1', 2026, { role: 'OWNER', personId: null });
    // Without views the export is the whole year, as before.
    expect(spy).toHaveBeenCalledWith('h1', 2026, { role: 'OWNER', personId: null }, {});
    expect(csv).toBe('section,period,currency,income,expenses,net,cumulative_net,gross_expenses,refunds\r\n');
  });
});

describe('simple export (one row per transaction)', () => {
  const dec = (v: string) => ({ toString: () => v });
  const post = (amount: string, currency: string, account: string | null, category: string | null = null) => ({
    amount: dec(amount),
    currency,
    account: account ? { id: account, name: account, currency } : null,
    category: category ? { name: category } : null,
  });

  it('an expense is a single row: account posting amount (negative) and the category', () => {
    const row = toSimpleRow({
      date: new Date('2026-11-10'),
      kind: 'EXPENSE',
      status: 'CLEARED',
      description: 'Power',
      postings: [post('-40.000000', 'EUR', 'Checking'), post('40.000000', 'EUR', null, 'Electricity')],
    });
    expect(row).toMatchObject({
      account: 'Checking',
      category: 'Electricity',
      amount: '-40.000000',
      currency: 'EUR',
      to_account: '',
      to_amount: '',
    });
  });

  it('an income keeps its positive sign', () => {
    const row = toSimpleRow({
      date: new Date('2026-11-10'),
      kind: 'INCOME',
      status: 'CLEARED',
      description: 'Salary',
      postings: [post('1000.000000', 'EUR', 'Checking'), post('-1000.000000', 'EUR', null, 'Salary')],
    });
    expect(row).toMatchObject({ account: 'Checking', amount: '1000.000000', category: 'Salary' });
  });

  it('a cross-currency transfer is one row with source and destination amounts, never mixed', () => {
    const row = toSimpleRow({
      date: new Date('2026-11-10'),
      kind: 'TRANSFER',
      status: 'CLEARED',
      description: 'Send',
      postings: [post('-100.000000', 'EUR', 'Millennium'), post('590.000000', 'BRL', 'Banco do Brasil')],
    });
    expect(row).toMatchObject({
      account: 'Millennium',
      amount: '-100.000000',
      currency: 'EUR',
      to_account: 'Banco do Brasil',
      to_amount: '590.000000',
      to_currency: 'BRL',
      category: '',
    });
  });

  it('writes the header, exact string amounts and neutralises formulas', () => {
    const csv = buildSimpleTransactionsCsv([
      toSimpleRow({
        date: new Date('2026-11-10'),
        kind: 'EXPENSE',
        status: 'CLEARED',
        description: '=1+1',
        postings: [post('-1.500000', 'EUR', 'A'), post('1.500000', 'EUR', null, 'C')],
      }),
    ]);
    const [header, line] = csv.split('\r\n');
    expect(header).toBe(
      'date,kind,status,description,account,category,amount,currency,to_account,to_amount,to_currency,fee_amount,fee_category',
    );
    expect(line).toBe("2026-11-10,EXPENSE,CLEARED,'=1+1,A,C,-1.500000,EUR,,,,,");
  });
});

describe('ReportsService.exportTransactionsCsv filters', () => {
  it('household scope is always present; filters and simple mode are applied', async () => {
    const findMany = vi.fn().mockResolvedValue([]);
    const svc = new ReportsService({ transaction: { findMany } } as unknown as PrismaService, {} as never);
    await svc.exportTransactionsCsv(
      'hh-9',
      new Date('2026-01-01'),
      new Date('2026-01-31'),
      { mode: 'simple', accountId: 'a1', kind: 'EXPENSE', search: 'luz' },
      { role: 'OWNER', personId: null },
    );
    const where = (findMany.mock.calls[0]![0] as { where: Record<string, unknown> }).where;
    expect(where.householdId).toBe('hh-9');
    expect(where.kind).toBe('EXPENSE');
    expect(JSON.stringify(where.postings)).toContain('a1');
    expect(JSON.stringify(where.description)).toContain('luz');
  });
});

describe('toSimpleRow with a mixed payment', () => {
  it('shows one expense with the full total, never as if it were a transfer', () => {
    const row = toSimpleRow({
      date: new Date('2026-11-10'),
      kind: 'EXPENSE',
      status: 'CLEARED',
      description: 'Compra',
      postings: [
        { amount: '-40', currency: 'EUR', account: { id: 'a1', name: 'Refeição', currency: 'EUR' }, category: null },
        { amount: '-25', currency: 'EUR', account: { id: 'a2', name: 'Banco', currency: 'EUR' }, category: null },
        { amount: '65', currency: 'EUR', account: null, category: { name: 'Supermercado' } },
      ],
    });
    expect(row).toMatchObject({ account: 'Refeição + Banco', amount: '-65.000000', to_account: '', to_amount: '', to_currency: '' });
  });
});

describe('simple export of a transfer identifies accounts by id (FIN-003)', () => {
  const line = (
    amount: string,
    currency: string,
    account: { id: string; name: string; currency: string } | null,
    category: string | null = null,
  ) => ({
    amount: { toString: () => amount },
    currency,
    account,
    category: category ? { name: category } : null,
  });
  // Two different accounts that happen to have the same name.
  const eur = { id: 'acc-eur', name: '=Savings', currency: 'EUR' };
  const brl = { id: 'acc-brl', name: '=Savings', currency: 'BRL' };
  const postings = [
    line('-100.000000', 'EUR', eur),
    line('620.000000', 'BRL', brl),
    line('100.000000', 'EUR', brl),
    line('-620.000000', 'BRL', eur),
    line('-4.000000', 'EUR', eur),
    line('4.000000', 'EUR', null, 'Fees'),
  ];

  it.each([
    ['as written', postings],
    ['in any line order', [...postings].reverse()],
  ])('keeps destination, amount and currency, and the fee apart: %s', (_label, lines) => {
    const row = toSimpleRow({ date: new Date('2026-11-10'), kind: 'TRANSFER', status: 'CLEARED', description: 'Send', postings: lines });
    expect(row).toMatchObject({
      account: '=Savings',
      amount: '-100.000000',
      currency: 'EUR',
      category: '',
      to_account: '=Savings',
      to_amount: '620.000000',
      to_currency: 'BRL',
      fee_amount: '4.000000',
      fee_category: 'Fees',
    });
    // Account names stay neutralised against spreadsheet formulas.
    expect(buildSimpleTransactionsCsv([row]).split('\r\n')[1]).toBe(
      "2026-11-10,TRANSFER,CLEARED,Send,'=Savings,,-100.000000,EUR,'=Savings,620.000000,BRL,4.000000,Fees",
    );
  });

  it('a fee as large as the transfer is not mistaken for it', () => {
    const other = { id: 'acc-other', name: 'Other', currency: 'EUR' };
    const row = toSimpleRow({
      date: new Date('2026-11-10'),
      kind: 'TRANSFER',
      status: 'CLEARED',
      description: 'Small',
      postings: [
        line('-4.000000', 'EUR', eur),
        line('-4.000000', 'EUR', eur),
        line('4.000000', 'EUR', other),
        line('4.000000', 'EUR', null, 'Fees'),
      ],
    });
    expect(row).toMatchObject({ amount: '-4.000000', to_account: 'Other', to_amount: '4.000000', fee_amount: '4.000000' });
  });
});
