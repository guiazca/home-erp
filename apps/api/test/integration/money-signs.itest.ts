import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { newId } from '../../src/shared/id';

/**
 * Financial audit FIN-025: the database refuses a wrong sign in new rows, written past the
 * application. Real PostgreSQL, synthetic data.
 */
const { prisma, accounts, cards } = connect();
let h: string;
let categoryId: string;
let cardId: string;
let statementId: string;
let planId: string;
let ruleId: string;

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

beforeAll(async () => {
  await prisma.$connect();
  const H = await makeHousehold(prisma, 'FIN-025');
  h = H.householdId;
  categoryId = H.expenseCategoryId;
  cardId = (await cards.create(h, { name: 'Cartão', currency: 'EUR', closingDay: 1, dueDay: 10 })).id;
  await accounts.create(h, { name: 'Banco', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' });
  statementId = await cards.resolveStatement(h, cardId, day('2026-03-05'));
  planId = newId();
  await prisma.installmentPlan.create({ data: plan(planId, '10', '10') });
  ruleId = newId();
  await prisma.recurringRule.create({ data: rule(ruleId, '1') });
});
afterAll(async () => {
  await prisma.$disconnect();
});

const plan = (id: string, principalAmount: string, financedAmount: string) => ({
  id,
  householdId: h,
  description: 'x',
  principalAmount,
  financedAmount,
  currency: 'EUR',
  installmentCount: 1,
  firstDueDate: day('2026-03-10'),
  purchaseDate: day('2026-03-05'),
});
const rule = (id: string, expectedAmount: string) => ({
  id,
  householdId: h,
  name: id,
  expectedAmount,
  currency: 'EUR',
  frequency: 'MONTHLY' as const,
  startDate: day('2026-03-01'),
});

describe('money signs in the database', () => {
  it.each([
    [
      'transaction original amount',
      () =>
        prisma.transaction.create({
          data: { id: newId(), householdId: h, kind: 'EXPENSE', date: day('2026-03-01'), description: 'x', originalAmount: '-1' },
        }),
      'transactions_originalAmount_positive',
    ],
    ['credit limit', () => prisma.card.update({ where: { id: cardId }, data: { creditLimit: '-1' } }), 'cards_creditLimit_not_negative'],
    [
      'statement paid',
      () => prisma.cardStatement.update({ where: { id: statementId }, data: { paidAmount: '-1' } }),
      'card_statements_paidAmount_not_negative',
    ],
    [
      'credit brought forward',
      () => prisma.cardStatement.update({ where: { id: statementId }, data: { creditBroughtForward: '-1' } }),
      'card_statements_creditBroughtForward_not_negative',
    ],
    [
      'credit applied',
      () => prisma.cardStatement.update({ where: { id: statementId }, data: { creditApplied: '-1' } }),
      'card_statements_creditApplied_not_negative',
    ],
    [
      'plan principal',
      () => prisma.installmentPlan.create({ data: plan(newId(), '0', '10') }),
      'installment_plans_principalAmount_positive',
    ],
    [
      'plan financed',
      () => prisma.installmentPlan.create({ data: plan(newId(), '10', '-10') }),
      'installment_plans_financedAmount_positive',
    ],
    [
      'installment',
      () =>
        prisma.installment.create({ data: { id: newId(), planId, sequence: 1, amount: '0', currency: 'EUR', dueDate: day('2026-03-10') } }),
      'installments_amount_positive',
    ],
    ['recurring amount', () => prisma.recurringRule.create({ data: rule(newId(), '-1') }), 'recurring_rules_expectedAmount_not_negative'],
    [
      'expected charge',
      () =>
        prisma.expectedCharge.create({ data: { id: newId(), ruleId, dueDate: day('2026-03-01'), expectedAmount: '-1', currency: 'EUR' } }),
      'expected_charges_expectedAmount_not_negative',
    ],
    [
      'budget limit',
      () =>
        prisma.budget.create({
          data: {
            id: newId(),
            householdId: h,
            name: 'x',
            periodStart: day('2026-03-01'),
            periodEnd: day('2026-03-31'),
            currency: 'EUR',
            lines: { create: { id: newId(), categoryId, plannedAmount: '0', currency: 'EUR' } },
          },
        }),
      'budget_lines_plannedAmount_positive',
    ],
  ])('refuses a wrong sign: %s', async (_name, write, constraint) => {
    await expect(write()).rejects.toThrow(constraint);
  });

  it('refuses a negative contracted amount', async () => {
    const providerId = newId();
    await prisma.provider.create({ data: { id: providerId, householdId: h, name: 'F' } });
    await expect(
      prisma.contract.create({
        data: { id: newId(), householdId: h, providerId, name: 'C', currency: 'EUR', startDate: day('2026-01-01'), contractedAmount: '-1' },
      }),
    ).rejects.toThrow('contracts_contractedAmount_not_negative');
  });

  it('keeps accepting the negative values that are legitimate', async () => {
    await expect(prisma.cardStatement.update({ where: { id: statementId }, data: { totalAmount: '-5' } })).resolves.toBeDefined();
    const providerId = newId();
    await prisma.provider.create({ data: { id: providerId, householdId: h, name: 'G' } });
    await expect(
      prisma.bill.create({
        data: {
          id: newId(),
          householdId: h,
          providerId,
          totalAmount: '-5',
          currency: 'EUR',
          periodStart: day('2026-03-01'),
          periodEnd: day('2026-03-31'),
          issueDate: day('2026-04-01'),
          dueDate: day('2026-04-10'),
          lines: { create: { id: newId(), description: 'Desconto', amount: '-5', currency: 'EUR' } },
        },
      }),
    ).resolves.toBeDefined();
  });
});
