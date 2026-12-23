/** QA-001 FIN-006, FIN-007, FIN-009, DOM-009, DOM-010: what the request bodies accept. */
import { describe, expect, it } from 'vitest';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CreateExpenseDto,
  CreateIncomeDto,
  CreateInstallmentDto,
  CreateTransferDto,
  ListTransactionsQuery,
  PayCardDto,
} from '../../src/modules/finance/transactions/transactions.controller';
import { CreateBillDto } from '../../src/modules/finance/bills/bills.controller';
import { LinkRefundDto } from '../../src/modules/finance/refunds/refunds.controller';
import { CreateRecurringDto } from '../../src/modules/finance/recurring/recurring.controller';
import { CreateAccountDto } from '../../src/modules/finance/accounts/accounts.controller';
import { BudgetStatusQuery, SetLimitDto } from '../../src/modules/finance/budgets/budgets.controller';
import { CreateRateDto } from '../../src/modules/finance/exchange-rates/exchange-rates.controller';
import { CreateCardDto } from '../../src/modules/finance/cards/cards.controller';

type Dto = new () => object;
const invalid = async (dto: Dto, field: string, value: unknown) => {
  const errors = await validate(plainToInstance(dto, { [field]: value }));
  return errors.some((e) => e.property === field);
};

const DATE_FIELDS: Array<[Dto, string]> = [
  [CreateExpenseDto, 'date'],
  [CreateIncomeDto, 'date'],
  [CreateTransferDto, 'date'],
  [PayCardDto, 'date'],
  [CreateInstallmentDto, 'purchaseDate'],
  [ListTransactionsQuery, 'from'],
  [ListTransactionsQuery, 'to'],
  [CreateBillDto, 'periodStart'],
  [CreateBillDto, 'periodEnd'],
  [CreateBillDto, 'issueDate'],
  [CreateBillDto, 'dueDate'],
  [CreateRecurringDto, 'startDate'],
  [CreateAccountDto, 'openingBalanceDate'],
  [CreateRateDto, 'referenceDate'],
];
const BAD_DATES = [
  '2025-02-30',
  '2025-02-29',
  '2025-04-31',
  '2025-13-01',
  '2025-00-10',
  '0000-01-01',
  // Beyond what the cycle and calendar arithmetic can represent (it answered 500).
  '3000-01-01',
  '9999-12-31',
  '2025',
  '2025-03',
  '2025-001',
  '2025-W05',
  '20250101',
  '2025-01-31T23:30:00-03:00',
  '2027-03-20T10:30:00Z',
  '2025-01-01 ',
  'amanhã',
  20250101,
];

describe('civil dates', () => {
  it.each(DATE_FIELDS)('%o.%s refuses anything that is not a real AAAA-MM-DD', async (dto, field) => {
    for (const value of BAD_DATES) expect([value, await invalid(dto, field, value)]).toEqual([value, true]);
    for (const value of ['2025-03-31', '2024-02-29']) expect([value, await invalid(dto, field, value)]).toEqual([value, false]);
  });

  it('a month filter takes a month or a day of it, and nothing else', async () => {
    for (const dto of [BudgetStatusQuery, SetLimitDto]) {
      for (const value of ['2025-03', '2025-03-15']) expect([value, await invalid(dto, 'month', value)]).toEqual([value, false]);
      for (const value of ['2025-W05', '2025-13', '2025-02-30', '20250101', '2025']) {
        expect([value, await invalid(dto, 'month', value)]).toEqual([value, true]);
      }
    }
  });
});

describe('values that failed further in, with a 500', () => {
  it('a first statement month far beyond any date is refused', async () => {
    for (const value of ['9999-12', '3000-01', '2026-13'])
      expect([value, await invalid(CreateInstallmentDto, 'firstStatementMonth', value)]).toEqual([value, true]);
    expect(await invalid(CreateInstallmentDto, 'firstStatementMonth', '2999-12')).toBe(false);
  });

  it('every bill line has to be an object', async () => {
    for (const value of [[[]], [null], ['x'], [1]]) expect([value, await invalid(CreateBillDto, 'lines', value)]).toEqual([value, true]);
    expect(await invalid(CreateBillDto, 'lines', [{ description: 'l', amount: '1.00' }])).toBe(false);
  });

  it('every refund allocation has to be an object', async () => {
    for (const value of [[[]], [null], ['x'], [1]])
      expect([value, await invalid(LinkRefundDto, 'allocations', value)]).toEqual([value, true]);
  });
});

describe('currency codes', () => {
  const FIELDS: Array<[Dto, string]> = [
    [CreateAccountDto, 'currency'],
    [CreateCardDto, 'currency'],
    [SetLimitDto, 'currency'],
    [CreateRecurringDto, 'currency'],
    [CreateBillDto, 'currency'],
    [CreateRateDto, 'fromCurrency'],
  ];
  it.each(FIELDS)('%o.%s refuses a code that is no currency', async (dto, field) => {
    for (const value of ['ZZZ', 'ABC']) expect([value, await invalid(dto, field, value)]).toEqual([value, true]);
    for (const value of ['EUR', 'BRL', 'JPY', 'KWD']) expect([value, await invalid(dto, field, value)]).toEqual([value, false]);
  });
});
