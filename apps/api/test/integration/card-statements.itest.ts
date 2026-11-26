/**
 * Movements posted straight to a credit card account (not through `cardId`)
 * against a real PostgreSQL. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect, makeHousehold } from './helpers';
import { ImportsService } from '../../src/imports/imports.service';
import { FilesystemStorage } from '../../src/storage/filesystem-storage';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, cards, transactions } = connect();
const imports = new ImportsService(prisma, ledger, new FilesystemStorage(mkdtempSync(join(tmpdir(), 'cards-it-'))), cards);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** Card closing on the 20th and due on the 28th, plus a bank account. */
async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const bank = (await accounts.create(h, { name: `Banco ${newId().slice(-6)}`, kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '5000', openingBalanceDate: day('2026-01-01') })).id;
  const card = (await cards.create(h, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
  const cardAccount = (await prisma.card.findUniqueOrThrow({ where: { id: card } })).accountId;
  const buy = (amount: string, date = '2026-11-04') =>
    transactions.createExpense(h, { cardId: card, categoryId: H.expenseCategoryId, amount, currency: 'EUR', date: day(date), description: `Compra ${amount}` });
  const credit = (amount: string, date = '2026-11-10') =>
    transactions.createIncome(h, { accountId: cardAccount, categoryId: H.incomeCategoryId, amount, currency: 'EUR', date: day(date), description: `Devolução ${amount}` });
  const pay = (amount: string, statementId: string, date = '2026-11-25') =>
    transactions.payCardStatement(h, { cardId: card, fromAccountId: bank, amount, date: day(date), statementId });
  const statement = async (id: string) => {
    const s = await prisma.cardStatement.findUniqueOrThrow({ where: { id } });
    return { total: s.totalAmount.toFixed(2), paid: s.paidAmount.toFixed(2), status: s.status };
  };
  const statements = () => prisma.cardStatement.count({ where: { cardId: card } });
  const debt = async () => (await accounts.listWithBalances(h)).find((a) => a.id === cardAccount)!.balance;
  return { ...H, h, bank, card, cardAccount, buy, credit, pay, statement, statements, debt };
}

describe('a refund to the card', () => {
  it('lowers the statement of its cycle, and what can be paid', async () => {
    const w = await world('CARD-REFUND');
    const { cardStatementId } = await w.buy('200');
    const refund = await w.credit('50');
    expect(refund).toMatchObject({ cardStatementId, cardCredit: 'APPLIED' });
    expect(await w.statement(cardStatementId!)).toEqual({ total: '150.00', paid: '0.00', status: 'OPEN' });
    await expect(w.pay('150.01', cardStatementId!)).rejects.toThrow(/excede/);
    await w.pay('150', cardStatementId!);
    expect(await w.statement(cardStatementId!)).toEqual({ total: '150.00', paid: '150.00', status: 'PAID' });
    expect(await w.debt()).toBe('0.000000');
  });

  it('cancelling the refund restores the statement', async () => {
    const w = await world('CARD-REFUND-CANCEL');
    const { cardStatementId } = await w.buy('80');
    const refund = await w.credit('30');
    await transactions.cancel(w.h, refund.id, 'engano');
    expect(await w.statement(cardStatementId!)).toMatchObject({ total: '80.00' });
  });

  it('the cycle follows the closing day, like a purchase', async () => {
    const w = await world('CARD-REFUND-CYCLE');
    const november = await w.buy('100', '2026-11-20');
    const december = await w.buy('100', '2026-11-21');
    await w.credit('10', '2026-11-20');
    await w.credit('25', '2026-11-21');
    expect((await w.statement(november.cardStatementId!)).total).toBe('90.00');
    expect((await w.statement(december.cardStatementId!)).total).toBe('75.00');
  });

  // Open business question C2: nothing is decided here, so nothing changes.
  it('larger than what the statement still owes: not applied, and the answer says so', async () => {
    const w = await world('CARD-REFUND-OVER');
    const { cardStatementId } = await w.buy('40');
    expect(await w.credit('40.01')).toMatchObject({ cardCredit: 'NOT_APPLIED' });
    await w.pay('40', cardStatementId!);
    expect(await w.credit('5')).toMatchObject({ cardCredit: 'NOT_APPLIED' });
    expect(await w.statement(cardStatementId!)).toEqual({ total: '40.00', paid: '40.00', status: 'PAID' });
    // The card debt is right either way: it comes from the ledger.
    expect(await w.debt()).toBe('45.010000');
  });

  it('in a cycle with no statement: not applied, and no empty statement is created', async () => {
    const w = await world('CARD-REFUND-EMPTY');
    const refund = await w.credit('15');
    expect(refund.cardCredit).toBe('NOT_APPLIED');
    expect(refund.cardStatementId).toBeUndefined();
    expect(await w.statements()).toBe(0);
  });

  it('money received in a bank account is not touched by any of this', async () => {
    const w = await world('CARD-REFUND-BANK');
    const result = await transactions.createIncome(w.h, { accountId: w.bank, categoryId: w.incomeCategoryId, amount: '10', currency: 'EUR', date: day('2026-11-10'), description: 'Receita' });
    expect(result.cardCredit).toBeUndefined();
  });

  it('against a simultaneous full payment, the statement is never paid beyond its total', async () => {
    for (let round = 0; round < 6; round++) {
      const w = await world('CARD-REFUND-RACE');
      const { cardStatementId } = await w.buy('100');
      await Promise.allSettled([w.credit('60'), w.pay('100', cardStatementId!)]);
      const s = await w.statement(cardStatementId!);
      expect(Number(s.paid)).toBeLessThanOrEqual(Number(s.total));
    }
  });

  it('two simultaneous refunds that only fit one at a time: one is applied', async () => {
    for (let round = 0; round < 6; round++) {
      const w = await world('CARD-REFUND-TWO');
      const { cardStatementId } = await w.buy('100');
      const results = await Promise.all([w.credit('70'), w.credit('70')]);
      expect(results.map((r) => r.cardCredit).sort()).toEqual(['APPLIED', 'NOT_APPLIED']);
      expect((await w.statement(cardStatementId!)).total).toBe('30.00');
    }
  });

  it('another household can neither post to the card nor change its statement', async () => {
    const a = await world('CARD-ISO-A');
    const b = await world('CARD-ISO-B');
    const { cardStatementId } = await a.buy('100');
    await expect(
      transactions.createIncome(b.h, { accountId: a.cardAccount, categoryId: b.incomeCategoryId, amount: '10', currency: 'EUR', date: day('2026-11-10'), description: 'x' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect((await a.statement(cardStatementId!)).total).toBe('100.00');
  });
});

describe('a purchase posted to the card account', () => {
  it('enters the statement of its date, like one made through the card', async () => {
    const w = await world('CARD-ACC-BUY');
    const first = await w.buy('100');
    const direct = await transactions.createExpense(w.h, { accountId: w.cardAccount, categoryId: w.expenseCategoryId, amount: '35', currency: 'EUR', date: day('2026-11-05'), description: 'Direta' });
    expect(direct.cardStatementId).toBe(first.cardStatementId);
    expect((await w.statement(first.cardStatementId!)).total).toBe('135.00');
  });

  it('imported card lines: charges enter their statement; positive lines wait for question C4', async () => {
    const w = await world('CARD-IMPORT');
    const batch = await imports.createBatch(w.h, {
      accountId: w.cardAccount,
      filename: 'cartao.csv',
      content: 'Data;Descricao;Montante\n04-11-2026;LOJA FICTICIA;-60,00\n10-11-2026;CREDITO FICTICIO;20,00',
      mapping: { date: 'Data', description: 'Descricao', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: ',' },
    });
    const result = await imports.confirm(w.h, batch.batchId, [
      { recordId: batch.records[0]!.id, categoryId: w.expenseCategoryId },
      { recordId: batch.records[1]!.id, categoryId: w.incomeCategoryId },
    ]);
    expect(result.imported).toBe(2);
    const rows = await prisma.transaction.findMany({ where: { householdId: w.h }, orderBy: { date: 'asc' } });
    expect(rows.map((r) => [r.kind, r.cardStatementId !== null])).toEqual([['EXPENSE', true], ['INCOME', false]]);
    expect((await w.statement(rows[0]!.cardStatementId!)).total).toBe('60.00');
  });
});
