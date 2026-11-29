/**
 * Complete and chained audit trail (R2.3). Real PostgreSQL, synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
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
    const accountId = (await accounts.create(h, { name: 'Banco', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000', openingBalanceDate: day('2026-01-01') })).id;
    const movement = async () =>
      (await transactions.createExpense(h, { accountId, categoryId: H.expenseCategoryId, amount: '1.00', currency: 'EUR', date: day('2026-11-20'), description: 'x' })).id;
    return { h, others, movement };
  }

  /** Read straight from the tables, not through the service under test. */
  const trail = async (id: string) => {
    const events = await prisma.auditEvent.findMany({ where: { entityId: id, action: 'transaction.recategorized' } });
    const [stored] = await prisma.$queryRaw<Array<{ name: string }>>`
      SELECT c.name FROM postings p JOIN categories c ON c.id = p."categoryId"
      WHERE p."transactionId" = ${id}::uuid`;
    return { steps: events.map((e) => e.reason!.replace('Categoria: ', '').split(' → ') as [string, string]), final: stored!.name };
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

  it('against a cancellation of the same movement: no deadlock', async () => {
    const w = await world();
    for (let round = 0; round < ROUNDS; round++) {
      const id = await w.movement();
      const results = await Promise.allSettled([
        transactions.recategorize(w.h, id, w.others[0]!),
        transactions.cancel(w.h, id, 'engano'),
      ]);
      expect(results.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled']);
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
