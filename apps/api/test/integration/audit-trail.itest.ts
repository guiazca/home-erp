/**
 * Complete and chained audit trail (R2.3). Real PostgreSQL, synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { CategoriesController } from '../../src/modules/finance/categories/categories.controller';
import { CategoriesService } from '../../src/modules/finance/categories/categories.service';
import { RecurringController } from '../../src/modules/finance/recurring/recurring.controller';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { ExchangeRatesController } from '../../src/modules/finance/exchange-rates/exchange-rates.controller';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { ProvidersController } from '../../src/modules/finance/providers/providers.controller';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { ContractsController } from '../../src/modules/finance/contracts/contracts.controller';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { BillAdjustmentsService } from '../../src/modules/finance/contracts/bill-adjustments.service';
import { BillsController } from '../../src/modules/finance/bills/bills.controller';
import { BillsService } from '../../src/modules/finance/bills/bills.service';
import { CategorizationController } from '../../src/modules/finance/categorization/categorization.controller';
import { CategorizationService } from '../../src/modules/finance/categorization/categorization.service';
import { BudgetsController } from '../../src/modules/finance/budgets/budgets.controller';
import { BudgetsService } from '../../src/modules/finance/budgets/budgets.service';
import type { AuthenticatedContext } from '../../src/platform/auth/auth.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
const ROUNDS = 10;

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

describe('concurrent changes of category (CON-012)', () => {
  async function world() {
    const H = await makeHousehold(prisma, 'CON-012');
    const h = H.householdId;
    const others: string[] = [];
    for (const name of ['Casa', 'Lazer']) {
      const id = newId();
      await prisma.category.create({ data: { id, householdId: h, name, type: 'EXPENSE' } });
      others.push(id);
    }
    const accountId = (
      await accounts.create(h, {
        name: 'Banco',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '1000',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;
    const movement = async () =>
      (
        await transactions.createExpense(h, {
          accountId,
          categoryId: H.expenseCategoryId,
          amount: '1.00',
          currency: 'EUR',
          date: day('2026-11-20'),
          description: 'x',
        })
      ).id;
    return { h, others, movement };
  }

  /** Read straight from the tables, not through the service under test. */
  const trail = async (id: string) => {
    const events = await prisma.auditEvent.findMany({ where: { entityId: id, action: 'transaction.recategorized' } });
    const [stored] = await prisma.$queryRaw<Array<{ name: string }>>`
      SELECT c.name FROM finance.postings p JOIN finance.categories c ON c.id = p."categoryId"
      WHERE p."transactionId" = ${id}::uuid`;
    // Reason format: "Categoria: <prevId> (<prevName>) → <newId> (<newName>)"; the steps compare names.
    const name = (part: string) => part.replace(/^\S+ \((.*)\)$/, '$1');
    return {
      steps: events.map((e) => e.reason!.replace('Categoria: ', '').split(' → ').map(name) as [string, string]),
      final: stored!.name,
    };
  };

  it('two different categories: each event starts where the previous one ended', async () => {
    const w = await world();
    for (let round = 0; round < ROUNDS; round++) {
      const id = await w.movement();
      await Promise.all(w.others.map((categoryId) => transactions.recategorize(w.h, id, categoryId)));
      const { steps, final } = await trail(id);
      expect(steps).toHaveLength(2);
      const first = steps.find((s) => s[0] === 'Despesa')!;
      expect(first).toBeDefined();
      const second = steps.find((s) => s !== first)!;
      expect(second[0]).toBe(first[1]);
      expect(second[1]).toBe(final);
    }
  });

  it('the same category twice: one change, one event', async () => {
    const w = await world();
    for (let round = 0; round < ROUNDS; round++) {
      const id = await w.movement();
      const results = await Promise.all([0, 1].map(() => transactions.recategorize(w.h, id, w.others[0]!)));
      expect(results.filter((r) => r.changed)).toHaveLength(1);
      expect((await trail(id)).steps).toEqual([['Despesa', 'Casa']]);
    }
  });

  it('against a cancellation of the same movement: no deadlock, and nothing changes after the cancel', async () => {
    const w = await world();
    for (let round = 0; round < ROUNDS; round++) {
      const id = await w.movement();
      const [recategorised, cancelled] = await Promise.allSettled([
        transactions.recategorize(w.h, id, w.others[0]!),
        transactions.cancel(w.h, id, 'engano'),
      ]);
      expect(cancelled.status).toBe('fulfilled');
      // Whoever locks second decides on what is there: a cancelled movement keeps its category (FIN-017).
      if (recategorised.status === 'rejected') expect(recategorised.reason).toMatchObject({ status: 400 });
      const revisions = await prisma.transactionRevision.findMany({ where: { transactionId: id }, orderBy: { revision: 'asc' } });
      const last = revisions.at(-1)!.previousState as { status?: string };
      expect(last.status).toBe('CLEARED');
    }
  });

  it('refuses a movement of another household and records nothing', async () => {
    const w = await world();
    const stranger = await world();
    const id = await w.movement();
    await expect(transactions.recategorize(stranger.h, id, stranger.others[0]!)).rejects.toMatchObject({ status: 404 });
    expect((await trail(id)).steps).toEqual([]);
  });
});

describe('every write records an event with its author (CON-013)', () => {
  const categories = new CategoriesController(new CategoriesService(prisma));
  const recurring = new RecurringController(new RecurringService(prisma));
  const rates = new ExchangeRatesController(new ExchangeRatesService(prisma));
  const providers = new ProvidersController(new ProvidersService(prisma));
  const contractAudit = new ContractAuditService(prisma);
  const contracts = new ContractsController(new ContractsService(prisma), contractAudit);
  const bills = new BillsController(new BillsService(prisma), contractAudit, new BillAdjustmentsService(prisma));
  const rules = new CategorizationController(new CategorizationService(prisma));
  const budgets = new BudgetsController(new BudgetsService(prisma));

  /** Runs one write and returns the human events it added to the household, read from the table. */
  async function added<T>(h: string, write: () => Promise<T>) {
    const seen = (await prisma.auditEvent.findMany({ where: { householdId: h }, select: { id: true } })).map((e) => e.id);
    const result = await write();
    const events = await prisma.auditEvent.findMany({ where: { householdId: h, actorType: 'HUMAN', id: { notIn: seen } } });
    return { result, events };
  }

  it('one event with the author per route, in the household of the session only', async () => {
    const H = await makeHousehold(prisma, 'CON-013');
    const other = await makeHousehold(prisma, 'CON-013 other');
    const h = H.householdId;
    const auth = { userId: newId(), householdId: h } as AuthenticatedContext;

    async function expectEvent<T>(action: string, entityType: string, write: () => Promise<T>) {
      const { result, events } = await added(h, write);
      expect(
        events.map((e) => [e.action, e.entityType, e.actorId]),
        action,
      ).toEqual([[action, entityType, auth.userId]]);
      return { result, event: events[0]! };
    }

    const category = (
      await expectEvent('category.created', 'Category', () => categories.create(h, auth, { name: 'Nova', type: 'EXPENSE' }))
    ).result;
    await expectEvent('category.updated', 'Category', () => categories.update(h, auth, category.id, { name: 'Outra' }));
    await expectEvent('category.archived', 'Category', () => categories.update(h, auth, category.id, { isArchived: true }));
    await expectEvent('category.reactivated', 'Category', () => categories.update(h, auth, category.id, { isArchived: false }));

    await expectEvent('recurring.created', 'RecurringRule', () =>
      recurring.create(h, auth, { name: 'Renda', currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-12-01', expectedAmount: '10.00' }),
    );

    await expectEvent('exchange_rate.created', 'ReportingRate', () =>
      rates.create(h, auth, {
        fromCurrency: 'EUR',
        toCurrency: 'BRL',
        rate: '6.0',
        referenceDate: '2026-02-02',
        source: 'fonte sintetica',
      }),
    );

    const provider = (await expectEvent('provider.created', 'Provider', () => providers.create(h, auth, { name: 'Fornecedor' }))).result;
    await expectEvent('provider.updated', 'Provider', () => providers.update(h, auth, provider.id, { notes: 'nota' }));

    const contract = (
      await expectEvent('contract.created', 'Contract', () =>
        contracts.create(h, auth, { providerId: provider.id, name: 'Contrato', currency: 'EUR', startDate: '2026-01-01' }),
      )
    ).result;
    expect(contract.id).toBeDefined();

    await expectEvent('bill.created', 'Bill', () =>
      bills.create(h, auth, {
        providerId: provider.id,
        currency: 'EUR',
        totalAmount: '40.00',
        periodStart: '2026-10-01',
        periodEnd: '2026-10-31',
        issueDate: '2026-11-01',
        dueDate: '2026-11-10',
      }),
    );

    const rule = (
      await expectEvent('categorization_rule.created', 'CategorizationRule', () =>
        rules.create(h, auth, { pattern: 'padaria', categoryId: H.expenseCategoryId }),
      )
    ).result;
    await expectEvent('categorization_rule.updated', 'CategorizationRule', () => rules.update(h, auth, rule.id, { priority: 5 }));
    await expectEvent('categorization_rule.deleted', 'CategorizationRule', () => rules.remove(h, auth, rule.id));

    const limit = { month: '2026-11-01', categoryId: H.expenseCategoryId, currency: 'EUR' };
    await expectEvent('budget.limit.created', 'Budget', () => budgets.setLimit(h, auth, { ...limit, plannedAmount: '100.00' }));
    await expectEvent('budget.limit.updated', 'Budget', () => budgets.setLimit(h, auth, { ...limit, plannedAmount: '120.00' }));
    await expectEvent('budget.limit.removed', 'Budget', () => budgets.removeLimit(h, auth, limit));

    expect(await prisma.auditEvent.count({ where: { householdId: other.householdId } })).toBe(0);
  });

  it('a refused write on another household records nothing', async () => {
    const H = await makeHousehold(prisma, 'CON-013');
    const stranger = await makeHousehold(prisma, 'CON-013 stranger');
    const auth = { userId: newId(), householdId: stranger.householdId } as AuthenticatedContext;
    await expect(categories.update(stranger.householdId, auth, H.expenseCategoryId, { name: 'x' })).rejects.toMatchObject({ status: 404 });
    expect(await prisma.auditEvent.count({ where: { householdId: { in: [H.householdId, stranger.householdId] } } })).toBe(0);
  });

  it('two concurrent archivals of a category: one says archived, the other updated', async () => {
    const H = await makeHousehold(prisma, 'CON-013');
    const auth = { userId: newId(), householdId: H.householdId } as AuthenticatedContext;
    for (let round = 0; round < ROUNDS; round++) {
      const { id } = await categories.create(H.householdId, auth, { name: `c${round}`, type: 'EXPENSE' });
      await Promise.all([0, 1].map(() => categories.update(H.householdId, auth, id, { isArchived: true })));
      const actions = (await prisma.auditEvent.findMany({ where: { entityId: id, action: { not: 'category.created' } } })).map(
        (e) => e.action,
      );
      expect(actions.sort()).toEqual(['category.archived', 'category.updated']);
    }
  });
});

describe('accounts and cards record author (CON-013 coverage)', () => {
  it('account operations record the actor', async () => {
    const H = await makeHousehold(prisma, 'CON-013-accounts');
    const auth = { userId: newId(), householdId: H.householdId } as AuthenticatedContext;

    // Create account with author
    const account = await accounts.create(
      H.householdId,
      {
        name: 'Test Account',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '1000',
        openingBalanceDate: new Date(),
      },
      auth.userId,
    );

    // Verify created event has author
    let events = await prisma.auditEvent.findMany({
      where: { entityId: account.id, householdId: H.householdId },
    });
    expect(events.map((e) => [e.action, e.actorId])).toContainEqual(['account.created', auth.userId]);

    // Update account with author
    await accounts.update(H.householdId, account.id, { name: 'Updated Account' }, auth.userId);

    // Verify updated event has author
    events = await prisma.auditEvent.findMany({
      where: { entityId: account.id, householdId: H.householdId, action: 'account.updated' },
    });
    expect(events).toHaveLength(1);
    expect(events[0]!.actorId).toBe(auth.userId);
  });
});
