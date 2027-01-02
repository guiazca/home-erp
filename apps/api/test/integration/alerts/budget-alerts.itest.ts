/** Orçamento a 80% e a 100% como alerta, com dados sintéticos em PostgreSQL real. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { FinanceAlertSource } from '../../../src/modules/finance/alerts/finance-alert-source';
import { BudgetsService } from '../../../src/modules/finance/budgets/budgets.service';
import { civilDate, startOfMonth } from '../../../src/shared/dates';
import { connect, makeHousehold } from '../helpers';

const { prisma, accounts, transactions } = connect();
const budgets = new BudgetsService(prisma);
const now = new Date();
const today = civilDate(now.getUTCFullYear(), now.getUTCMonth() + 1, 15);
const monthStart = startOfMonth(today);

let H: Awaited<ReturnType<typeof makeHousehold>>;

const collect = () =>
  new FinanceAlertSource(prisma, { events: async () => ({ events: [] }) } as never, budgets).collect({
    householdId: H.householdId,
    today,
    now,
  });

beforeAll(async () => {
  await prisma.$connect();
  H = await makeHousehold(prisma, 'ALR-BUD');
  await budgets.setLimit(H.householdId, {
    month: monthStart,
    categoryId: H.expenseCategoryId,
    currency: 'EUR',
    plannedAmount: '100.00',
  });
}, 60_000);

afterAll(async () => {
  await prisma.$disconnect();
});

describe('alerta de orçamento', () => {
  it('sem gasto, não há alerta', async () => {
    expect((await collect()).filter((d) => d.kind === 'BUDGET_LIMIT')).toEqual([]);
  });

  it('a 85% dá o alerta de 80%', async () => {
    const acc = await accounts.create(H.householdId, {
      name: 'Conta',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000.00',
    });
    await transactions.createExpense(H.householdId, {
      accountId: acc.id,
      amount: '85.00',
      currency: 'EUR',
      date: today,
      description: 'Despesa sintetica',
      categoryId: H.expenseCategoryId,
    });
    const drafts = (await collect()).filter((d) => d.kind === 'BUDGET_LIMIT');
    expect(drafts).toHaveLength(1);
    expect(drafts[0]!.key).toMatch(/^budget:.+:EUR:\d{4}-\d{2}-01:80$/);
    expect(drafts[0]!.params).toEqual({ name: expect.any(String), percent: '80' });
  });

  it('acima de 100% passa para o alerta de 100%, sem alerta de 80% à parte', async () => {
    const acc = (await prisma.financialAccount.findFirstOrThrow({ where: { householdId: H.householdId } })).id;
    await transactions.createExpense(H.householdId, {
      accountId: acc,
      amount: '20.00',
      currency: 'EUR',
      date: today,
      description: 'Despesa sintetica 2',
      categoryId: H.expenseCategoryId,
    });
    const drafts = (await collect()).filter((d) => d.kind === 'BUDGET_LIMIT');
    expect(drafts.map((d) => d.params.percent)).toEqual(['100']);
  });
});
