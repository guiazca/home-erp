import { describe, expect, it, vi } from 'vitest';
import { buildTransactionsCsv, type ExportRow } from './export-csv';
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
