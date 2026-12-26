import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { changedExpenseFields } from './transactions.service';

// Regression for senior review 01b FIN-109: a correction listed every field it sent as changed, even
// the ones that kept the value of the movement it replaces. Only the fields that differ are recorded.
const existing = {
  description: 'Supermercado',
  notes: null,
  tags: ['casa'],
  date: new Date('2026-11-30'),
  originalAmount: null,
  originalCurrency: null,
  postings: [
    { accountId: 'account-id', amount: new Prisma.Decimal('-100.00'), currency: 'EUR', categoryId: null },
    { accountId: null, amount: new Prisma.Decimal('100.00'), currency: 'EUR', categoryId: 'category-id' },
  ],
} as unknown as Parameters<typeof changedExpenseFields>[0];

const sameExpense = {
  accountId: 'account-id',
  categoryId: 'category-id',
  amount: '100.00',
  currency: 'EUR',
  date: new Date('2026-11-30'),
  description: 'Supermercado',
};

describe('changedExpenseFields (senior review 01b FIN-109)', () => {
  it('records only the amount when only the amount changed', () => {
    expect(changedExpenseFields(existing, { ...sameExpense, amount: '120.00' })).toEqual(['amount']);
  });

  it('records nothing when the correction repeats the old values', () => {
    expect(changedExpenseFields(existing, sameExpense)).toEqual([]);
  });

  it('records the category and the description when they differ', () => {
    expect(changedExpenseFields(existing, { ...sameExpense, categoryId: 'other', description: 'Farmácia' })).toEqual([
      'categoryId',
      'description',
    ]);
  });
});
