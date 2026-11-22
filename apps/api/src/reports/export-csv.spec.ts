import { describe, expect, it, vi } from 'vitest';
import { buildAnnualCsv, buildTransactionsCsv, type ExportRow } from './export-csv';
import { ReportsService } from './reports.service';
import type { PrismaService } from '../prisma/prisma.service';

const row = (over: Partial<ExportRow> = {}): ExportRow => ({
  date: '2026-11-10', kind: 'EXPENSE', status: 'CLEARED', description: 'Groceries',
  account: 'Checking', category: 'Food', amount: '-12.500000', currency: 'EUR', ...over,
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
        date: new Date('2026-11-10'), kind: 'EXPENSE', status: 'CLEARED', description: 'Power',
        postings: [
          { amount: { toString: () => '-40.000000' }, currency: 'EUR', account: { name: 'Checking' }, category: null },
          { amount: { toString: () => '40.000000' }, currency: 'EUR', account: null, category: { name: 'Electricity' } },
        ],
      },
    ]);
    const prisma = { transaction: { findMany } };
    const service = new ReportsService(prisma as unknown as PrismaService, {} as never);
    const csv = await service.exportTransactionsCsv('hh-1', new Date('2026-11-01'), new Date('2026-11-30'));
    expect(findMany.mock.calls[0]![0].where.householdId).toBe('hh-1');
    expect(csv.split('\r\n').length).toBe(4); // header + 2 rows + trailing
    expect(csv).toContain('Checking,,-40.000000,EUR');
    expect(csv).toContain(',,Electricity,40.000000,EUR');
  });
});

describe('buildAnnualCsv', () => {
  const report = {
    year: 2026,
    baseCurrency: 'EUR',
    months: [
      { month: 1, income: '100.000000', expenses: '40.000000', net: '60.000000', cumulativeNet: '60.000000' },
      { month: 2, income: '0.000000', expenses: '70.500000', net: '-70.500000', cumulativeNet: '-10.500000' },
    ],
    expensesByCategory: [{ name: '=Food, "bulk"', total: '110.500000' }],
  };
  it('writes month and category rows with exact string amounts', () => {
    const lines = buildAnnualCsv(report).split('\r\n');
    expect(lines[0]).toBe('section,period,currency,income,expenses,net,cumulative_net');
    expect(lines[1]).toBe('month,2026-01,EUR,100.000000,40.000000,60.000000,60.000000');
    expect(lines[2]).toBe('month,2026-02,EUR,0.000000,70.500000,-70.500000,-10.500000');
  });
  it('neutralises formulas and quotes category names', () => {
    expect(buildAnnualCsv(report)).toContain(`category,"'=Food, ""bulk""",EUR,,110.500000,,`);
  });
});

describe('ReportsService.exportAnnualCsv', () => {
  it('delegates to the household-scoped annual report', async () => {
    const svc = new ReportsService({} as PrismaService, {} as never);
    const spy = vi.spyOn(svc, 'annual').mockResolvedValue({ ...({} as object), year: 2026, baseCurrency: 'EUR', months: [], expensesByCategory: [] } as never);
    const csv = await svc.exportAnnualCsv('h1', 2026);
    expect(spy).toHaveBeenCalledWith('h1', 2026);
    expect(csv).toBe('section,period,currency,income,expenses,net,cumulative_net\r\n');
  });
});
