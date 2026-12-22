/**
 * DOM-014: the status of a card statement follows the household's calendar.
 * Real PostgreSQL, synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusalOf } from './refusal-text';
import { connect, makeHousehold } from './helpers';
import { newId } from '../../src/shared/id';

const { prisma, accounts, cards, transactions } = connect();

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
/** Noon UTC: the same civil day in the household's time zone. */
const noon = (s: string) => new Date(`${s}T12:00:00.000Z`);

describe('card statement status follows time (DOM-014)', () => {
  it('overdue, closed and open are decided by the dates, whatever the order of operations', async () => {
    const H = await makeHousehold(prisma, 'DOM-014');
    const h = H.householdId;
    const bank = (
      await accounts.create(h, {
        name: 'Banco',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '5000',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;
    const card = (await cards.create(h, { name: `Cartão ${newId().slice(-6)}`, currency: 'EUR', closingDay: 20, dueDay: 5 })).id;
    const buy = (amount: string, date: string) =>
      transactions.createExpense(h, {
        cardId: card,
        categoryId: H.expenseCategoryId,
        amount,
        currency: 'EUR',
        date: day(date),
        description: 'x',
      });
    await buy('100', '2027-01-10');
    const current = (await buy('50', '2027-03-02')).cardStatementId!;
    const paid = await transactions.payCardStatement(h, {
      cardId: card,
      fromAccountId: bank,
      amount: '10',
      date: day('2027-03-02'),
      statementId: current,
    });

    const statuses = async (on: string) =>
      (await cards.listStatements(h, card, { role: 'OWNER', personId: null }, noon(on))).reverse().map((s) => [s.closingDate, s.status]);
    // January fell due on 05/02; March is still running.
    expect(await statuses('2027-03-02')).toEqual([
      ['2027-01-20', 'OVERDUE'],
      ['2027-03-20', 'PARTIALLY_PAID'],
    ]);

    await transactions.cancel(h, paid.id, 'engano de teste');
    expect(await statuses('2027-03-02')).toEqual([
      ['2027-01-20', 'OVERDUE'],
      ['2027-03-20', 'OPEN'],
    ]);
    // The closing day still belongs to the cycle; the due day is not overdue yet.
    expect((await statuses('2027-03-20'))[1]![1]).toBe('OPEN');
    expect((await statuses('2027-03-21'))[1]![1]).toBe('CLOSED');
    expect((await statuses('2027-04-05'))[1]![1]).toBe('CLOSED');
    expect((await statuses('2027-04-06'))[1]![1]).toBe('OVERDUE');
    expect((await cards.statementDetail(h, current, { role: 'OWNER', personId: null }, noon('2027-04-06'))).status).toBe('OVERDUE');

    // Reads never rewrite what is stored.
    const rows = () => prisma.cardStatement.findMany({ where: { cardId: card }, orderBy: { closingDate: 'asc' } });
    const stored = await rows();
    await statuses('2027-04-06');
    expect(await rows()).toEqual(stored);

    // Another household reads nothing of it.
    const other = (await makeHousehold(prisma, 'DOM-014-B')).householdId;
    await expect(await refusalOf(cards.listStatements(other, card, { role: 'OWNER', personId: null }, noon('2027-04-06')))).toMatch(
      /não encontrado/,
    );
    await expect(await refusalOf(cards.statementDetail(other, current, { role: 'OWNER', personId: null }, noon('2027-04-06')))).toMatch(
      /não encontrada/,
    );
  });
});
