/**
 * PRF-002: the monthly benefit report with a large ledger. Real PostgreSQL,
 * synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts } = connect();
const benefits = new BenefitCardsService(prisma, ledger, accounts);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** Past the ~33 000 movements at which the audit saw every report fail. */
const VOLUME = 34_000;

/** `count` balanced one-unit expenses on a bank account, written in two statements. */
async function seed(householdId: string, accountId: string, categoryId: string, count: number, date: string) {
  const tag = `prf002-${newId()}`;
  await prisma.$executeRaw`
    INSERT INTO finance.transactions (id, "householdId", kind, description, date, tags, "updatedAt")
    SELECT gen_random_uuid(), ${householdId}::uuid, 'EXPENSE', 'volume', ${date}::date, ARRAY[${tag}], now()
    FROM generate_series(1, ${count}::int)`;
  await prisma.$executeRaw`
    INSERT INTO finance.postings (id, "transactionId", "accountId", "categoryId", amount, currency)
    SELECT gen_random_uuid(), t.id, l.account, l.category, l.amount, 'EUR'
    FROM finance.transactions t,
      (VALUES (${accountId}::uuid, NULL::uuid, -1::numeric), (NULL::uuid, ${categoryId}::uuid, 1::numeric)) AS l(account, category, amount)
    WHERE t."householdId" = ${householdId}::uuid AND ${tag} = ANY(t.tags)`;
}

describe('benefit report with a large ledger (PRF-002)', () => {
  it('answers, with exact balances, whatever the volume of the other accounts', async () => {
    const H = await makeHousehold(prisma, 'PRF-002');
    const h = H.householdId;
    const bank = (
      await accounts.create(h, {
        name: 'Banco',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '100000.12',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;
    const card = (
      await benefits.create(h, { name: 'Refeição', currency: 'EUR', openingBalance: '100', openingBalanceDate: day('2026-01-01') })
    ).id;
    const buy = (amount: string, date: string) =>
      benefits.purchase(h, card, { amount, categoryId: H.expenseCategoryId, date: day(date), description: 'Compra' });
    await buy('10', '2026-10-05');
    await buy('7.50', '2026-11-05');
    // Cancelled and later movements never count.
    const cancelled = await buy('1', '2026-11-06');
    await prisma.transaction.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED' } });
    await buy('2', '2026-12-01');
    await seed(h, bank, H.expenseCategoryId, VOLUME, '2026-11-10');

    // Another household's movements never enter.
    const B = await makeHousehold(prisma, 'PRF-002-B');
    const otherBank = (
      await accounts.create(B.householdId, {
        name: 'Outro',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '5',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;
    await seed(B.householdId, otherBank, B.expenseCategoryId, 10, '2026-11-10');

    const report = await benefits.report(h, { role: 'OWNER', personId: null }, day('2026-11-15'));
    expect(report.cards).toMatchObject([
      { id: card, openingBalance: '90.000000', purchases: '7.500000', topUps: '0.000000', closingBalance: '82.500000' },
    ]);
    expect(report.byCategory).toMatchObject([{ categoryId: H.expenseCategoryId, amount: '7.500000' }]);
    expect(report.spendingPower).toEqual([{ currency: 'EUR', money: '66000.120000', benefits: '82.500000', total: '66082.620000' }]);
    expect((await benefits.report(B.householdId, { role: 'OWNER', personId: null }, day('2026-11-15'))).spendingPower).toEqual([
      { currency: 'EUR', money: '-5.000000', benefits: '0.000000', total: '-5.000000' },
    ]);
  }, 120_000);
});
