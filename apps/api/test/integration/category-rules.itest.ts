import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { replayMigrationSql } from './migration-replay';
import { CategoriesService } from '../../src/modules/finance/categories/categories.controller';
import { CategorizationService } from '../../src/modules/finance/categorization/categorization.service';
import { BudgetsService } from '../../src/modules/finance/budgets/budgets.service';
import { ensureTopUpCategory } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { newId } from '../../src/shared/id';

/** Financial audit FIN-022: what a category accepts. Real PostgreSQL, synthetic data. */
const { prisma } = connect();
const categories = new CategoriesService(prisma);
const rules = new CategorizationService(prisma);
const budgets = new BudgetsService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const root = (h: string, name: string) => categories.create(h, { name, type: 'EXPENSE' });

describe('category names', () => {
  it('two concurrent creations of one root name: one is recorded, the other is refused', async () => {
    const H = await makeHousehold(prisma, 'FIN-022 race');
    for (let round = 0; round < 10; round++) {
      const results = await Promise.allSettled([0, 1].map(() => root(H.householdId, `Raiz ${round}`)));
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
      expect(results.find((r) => r.status === 'rejected')).toMatchObject({ reason: { status: 409 } });
    }
    expect(await prisma.category.count({ where: { householdId: H.householdId, name: { startsWith: 'Raiz' } } })).toBe(10);
  });

  it('refuses to rename a category to the name of a sibling, at the root and below it', async () => {
    const H = await makeHousehold(prisma, 'FIN-022 rename');
    const h = H.householdId;
    const a = await root(h, 'A');
    const b = await root(h, 'B');
    await categories.create(h, { name: 'x', type: 'EXPENSE', parentId: a.id });
    const y = await categories.create(h, { name: 'y', type: 'EXPENSE', parentId: a.id });
    await expect(categories.update(h, b.id, { name: 'A' })).rejects.toMatchObject({ status: 409 });
    await expect(categories.update(h, y.id, { name: 'x' })).rejects.toMatchObject({ status: 409 });
    // The same name in another household or under another parent stays free.
    const other = await makeHousehold(prisma, 'FIN-022 other');
    await expect(root(other.householdId, 'A')).resolves.toBeDefined();
    await expect(categories.create(h, { name: 'x', type: 'EXPENSE', parentId: b.id })).resolves.toBeDefined();
  });

  it('refuses to archive a parent with active subcategories, or to reactivate one under an archived parent', async () => {
    const H = await makeHousehold(prisma, 'FIN-022 archive');
    const h = H.householdId;
    const parent = await root(h, 'Pai');
    const child = await categories.create(h, { name: 'Filha', type: 'EXPENSE', parentId: parent.id });
    await expect(categories.update(h, parent.id, { isArchived: true })).rejects.toMatchObject({
      response: { messageCode: 'CATEGORY_HAS_ACTIVE_CHILDREN' },
    });
    await categories.update(h, child.id, { isArchived: true });
    await categories.update(h, parent.id, { isArchived: true });
    await expect(categories.update(h, child.id, { isArchived: false })).rejects.toMatchObject({
      response: { messageCode: 'CATEGORY_PARENT_ARCHIVED_REACTIVATE' },
    });
  });

  it('refuses an archived category in a rule and in a budget limit', async () => {
    const H = await makeHousehold(prisma, 'FIN-022 rules');
    const h = H.householdId;
    const archived = await root(h, 'Antiga');
    const rule = await rules.create(h, { pattern: 'padaria', categoryId: H.expenseCategoryId });
    await categories.update(h, archived.id, { isArchived: true });
    const refused = { response: { messageCode: 'CATEGORY_ARCHIVED' } };
    await expect(rules.create(h, { pattern: 'talho', categoryId: archived.id })).rejects.toMatchObject(refused);
    await expect(rules.update(h, rule.id, { categoryId: archived.id })).rejects.toMatchObject(refused);
    await expect(
      budgets.setLimit(h, { month: new Date('2026-11-01'), categoryId: archived.id, currency: 'EUR', plannedAmount: '10.00' }),
    ).rejects.toMatchObject(refused);
  });

  it('a rule whose category was archived afterwards can still be switched off', async () => {
    const H = await makeHousehold(prisma, 'FIN-022 keep');
    const h = H.householdId;
    const category = await root(h, 'Arquivada depois');
    const rule = await rules.create(h, { pattern: 'padaria', categoryId: category.id });
    await categories.update(h, category.id, { isArchived: true });
    await expect(rules.update(h, rule.id, { categoryId: category.id, isActive: false })).resolves.toBeUndefined();
  });

  it('creates the top-up category even when an expense root already has its name', async () => {
    const H = await makeHousehold(prisma, 'FIN-022 top-up');
    const first = await prisma.$transaction((tx) => ensureTopUpCategory(tx, H.householdId));
    const name = (await prisma.category.findUniqueOrThrow({ where: { id: first } })).name;
    await prisma.category.update({ where: { id: first }, data: { type: 'EXPENSE' } });
    const second = await prisma.$transaction((tx) => ensureTopUpCategory(tx, H.householdId));
    expect(second).not.toBe(first);
    expect((await prisma.category.findUniqueOrThrow({ where: { id: second } })).name).toBe(`${name} (2)`);
  });

  it('the migration stops on existing duplicates, names them and changes nothing', async () => {
    const H = await makeHousehold(prisma, 'FIN-022 upgrade');
    const sql = readFileSync(resolve(__dirname, '../../prisma/migrations/20261226121000_category_root_names/migration.sql'), 'utf8');
    await prisma.$executeRawUnsafe('DROP INDEX finance.categories_root_name_key');
    try {
      for (let i = 0; i < 2; i++) {
        await prisma.category.create({ data: { id: newId(), householdId: H.householdId, name: 'Repetida', type: 'EXPENSE' } });
      }
      // The check only: the index after it is a second statement.
      await expect(replayMigrationSql(prisma, sql.slice(0, sql.indexOf('CREATE UNIQUE INDEX')))).rejects.toThrow(/Repetida.*2 vezes/);
      expect(await prisma.category.count({ where: { householdId: H.householdId, name: 'Repetida' } })).toBe(2);
    } finally {
      await prisma.category.deleteMany({ where: { householdId: H.householdId, name: 'Repetida' } });
      await prisma.$executeRawUnsafe(
        'CREATE UNIQUE INDEX categories_root_name_key ON finance.categories ("householdId", "name") WHERE "parentId" IS NULL',
      );
    }
  });
});
