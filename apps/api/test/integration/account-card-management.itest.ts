import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, HttpException, NotFoundException } from '@nestjs/common';
import { refusalOf } from './refusal-text';
import { connect, makeHousehold } from './helpers';
import { newId } from '../../src/shared/id';

const d = connect();
const { prisma, accounts, cards, transactions, ledger } = d;

let A: Awaited<ReturnType<typeof makeHousehold>>;
let B: Awaited<ReturnType<typeof makeHousehold>>;

beforeAll(async () => {
  await prisma.$connect();
  A = await makeHousehold(prisma, 'A');
  B = await makeHousehold(prisma, 'B');
});
afterAll(async () => {
  await prisma.$disconnect();
});

const today = new Date('2026-11-10');
const sum = async (accountId: string) =>
  (await prisma.posting.aggregate({ where: { accountId }, _sum: { amount: true } }))._sum.amount?.toString() ?? '0';
const audit = (entityId: string) => prisma.auditEvent.findMany({ where: { entityId }, select: { action: true }, orderBy: { id: 'asc' } });

async function newAccount(householdId = A.householdId, currency = 'EUR', openingBalance = '100.00') {
  return accounts.create(householdId, { name: 'Conta IT', kind: 'ASSET', type: 'CHECKING', currency, openingBalance });
}
async function expense(h: typeof A, accountId: string, amount = '10.00') {
  return transactions.createExpense(h.householdId, {
    accountId,
    amount,
    currency: 'EUR',
    date: today,
    description: 'Compra',
    categoryId: h.expenseCategoryId,
  });
}

describe('accounts: edit, archive, reactivate (PostgreSQL)', () => {
  it('edits allowed fields, keeps currency/type/opening balance, and audits only what changed', async () => {
    const acc = await newAccount();
    const updated = await accounts.update(A.householdId, acc.id, { name: '  Novo nome ', notes: 'n', iban: 'PT50' });
    expect(updated.name).toBe('Novo nome');
    expect(updated.currency).toBe('EUR');
    expect(updated.openingBalance.toString()).toBe('100');
    const events = await prisma.auditEvent.findMany({ where: { entityId: acc.id, action: 'account.updated' } });
    expect(events[0]!.changedFields).toEqual(['name', 'notes', 'iban']);
  });

  it('rejects a blank name', async () => {
    const acc = await newAccount();
    await expect(accounts.update(A.householdId, acc.id, { name: '   ' })).rejects.toBeInstanceOf(BadRequestException);
  });

  it('archives and reactivates, preserving balance, postings and history', async () => {
    const acc = await newAccount();
    await expense(A, acc.id, '10.00');
    const before = await sum(acc.id);

    await expect(accounts.archive(A.householdId, acc.id)).resolves.toEqual({ id: acc.id, status: 'ARCHIVED' });
    const listed = (await accounts.listWithBalances(A.householdId, { role: 'OWNER', personId: null })).find((x) => x.id === acc.id)!;
    expect(listed.status).toBe('ARCHIVED');
    expect(listed.balance).toBe('90.000000');
    expect(await sum(acc.id)).toBe(before);
    expect(await prisma.transaction.count({ where: { postings: { some: { accountId: acc.id } } } })).toBe(1);

    await expect(accounts.archive(A.householdId, acc.id)).rejects.toBeInstanceOf(BadRequestException);
    await accounts.reactivate(A.householdId, acc.id);
    await expense(A, acc.id, '5.00');
    expect((await accounts.listWithBalances(A.householdId, { role: 'OWNER', personId: null })).find((x) => x.id === acc.id)!.balance).toBe(
      '85.000000',
    );
    expect((await audit(acc.id)).map((e) => e.action)).toEqual(
      expect.arrayContaining(['account.created', 'account.archived', 'account.reactivated']),
    );
  });

  it('refuses expense, income and transfer on an archived account; nothing is written', async () => {
    const acc = await newAccount();
    const other = await newAccount();
    await accounts.archive(A.householdId, acc.id);
    const txCount = () => prisma.transaction.count({ where: { householdId: A.householdId } });
    const n = await txCount();

    await expect(await refusalOf(expense(A, acc.id))).toMatch(/arquivada/);
    await expect(
      await refusalOf(
        transactions.createIncome(A.householdId, {
          accountId: acc.id,
          amount: '5.00',
          currency: 'EUR',
          date: today,
          description: 'x',
          categoryId: A.incomeCategoryId,
        }),
      ),
    ).toMatch(/arquivada/);
    await expect(
      await refusalOf(
        transactions.createTransfer(A.householdId, {
          fromAccountId: other.id,
          toAccountId: acc.id,
          amount: '5.00',
          currency: 'EUR',
          date: today,
          description: 'x',
        }),
      ),
    ).toMatch(/arquivada/);
    await expect(
      await refusalOf(
        transactions.createTransfer(A.householdId, {
          fromAccountId: acc.id,
          toAccountId: other.id,
          amount: '5.00',
          currency: 'EUR',
          date: today,
          description: 'x',
        }),
      ),
    ).toMatch(/arquivada/);
    expect(await txCount()).toBe(n);
  });

  it('isolation: another household cannot edit, archive or reactivate the account', async () => {
    const acc = await newAccount();
    await expect(accounts.update(B.householdId, acc.id, { name: 'hack' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(accounts.archive(B.householdId, acc.id)).rejects.toBeInstanceOf(NotFoundException);
    await accounts.archive(A.householdId, acc.id);
    await expect(accounts.reactivate(B.householdId, acc.id)).rejects.toBeInstanceOf(NotFoundException);
    expect((await prisma.financialAccount.findUnique({ where: { id: acc.id } }))!.status).toBe('ARCHIVED');
    // titular/instituição de outro household
    const inst = await prisma.institution.create({ data: { id: newId(), householdId: B.householdId, name: 'Banco B', country: 'PT' } });
    await expect(accounts.update(A.householdId, (await newAccount()).id, { institutionId: inst.id })).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('refuses to manage a card liability account directly', async () => {
    const card = await cards.create(A.householdId, { name: 'Visa', currency: 'EUR', closingDay: 25, dueDay: 8 });
    await expect(accounts.archive(A.householdId, card.accountId)).rejects.toBeInstanceOf(BadRequestException);
    await expect(accounts.update(A.householdId, card.accountId, { name: 'x' })).rejects.toBeInstanceOf(BadRequestException);
  });
});

describe('cards: edit, archive, reactivate, pay (PostgreSQL)', () => {
  async function cardWithDebt() {
    const pay = await newAccount(A.householdId, 'EUR', '1000.00');
    const card = await cards.create(A.householdId, {
      name: 'Visa IT',
      currency: 'EUR',
      closingDay: 25,
      dueDay: 8,
      creditLimit: '500.00',
      paymentAccountId: pay.id,
    });
    await transactions.createExpense(A.householdId, {
      cardId: card.id,
      amount: '80.00',
      currency: 'EUR',
      date: today,
      description: 'Cartão',
      categoryId: A.expenseCategoryId,
    });
    return { pay, card };
  }

  it('edits safe fields and renames the liability account; closing/due day and currency untouched', async () => {
    const { card } = await cardWithDebt();
    await cards.update(A.householdId, card.id, { name: 'Visa Renomeado', creditLimit: '900.00', lastFour: '1234' });
    const c = await prisma.card.findUnique({ where: { id: card.id }, include: { account: true } });
    expect(c!.name).toBe('Visa Renomeado');
    expect(c!.account.name).toBe('Visa Renomeado');
    expect(c!.creditLimit!.toString()).toBe('900');
    expect([c!.closingDay, c!.dueDay, c!.currency]).toEqual([25, 8, 'EUR']);
    await expect(cards.update(A.householdId, card.id, { name: '  ' })).rejects.toBeInstanceOf(BadRequestException);
    // alterar o limite não mexe na dívida nem nas faturas
    const listed = (await cards.list(A.householdId, { role: 'OWNER', personId: null })).find((x) => x.id === card.id)!;
    expect(listed.currentDebt).toBe('80.000000');
    expect(listed.availableLimit).toBe('820.000000');
  });

  it('archives card + liability account atomically, keeps statements/debt, then reactivates', async () => {
    const { card } = await cardWithDebt();
    const stmtBefore = await prisma.cardStatement.findMany({ where: { cardId: card.id } });
    await cards.archive(A.householdId, card.id);
    const c = await prisma.card.findUnique({ where: { id: card.id }, include: { account: true } });
    expect([c!.status, c!.account.status]).toEqual(['ARCHIVED', 'ARCHIVED']);
    expect(await prisma.cardStatement.findMany({ where: { cardId: card.id } })).toEqual(stmtBefore);
    expect((await cards.list(A.householdId, { role: 'OWNER', personId: null })).find((x) => x.id === card.id)!.currentDebt).toBe(
      '80.000000',
    );

    await cards.reactivate(A.householdId, card.id);
    const c2 = await prisma.card.findUnique({ where: { id: card.id }, include: { account: true } });
    expect([c2!.status, c2!.account.status]).toEqual(['ACTIVE', 'ACTIVE']);
    expect((await audit(card.id)).map((e) => e.action)).toEqual(expect.arrayContaining(['card.archived', 'card.reactivated']));
  });

  it('rolls back the card when the liability account update fails (atomicity)', async () => {
    const { card } = await cardWithDebt();
    // Falha forçada no passo da conta: o cartão não pode ficar arquivado sozinho.
    await prisma.$executeRawUnsafe(
      `CREATE OR REPLACE FUNCTION it_block_acc() RETURNS trigger AS $$ BEGIN RAISE EXCEPTION 'forced failure'; END $$ LANGUAGE plpgsql`,
    );
    await prisma.$executeRawUnsafe(
      `CREATE TRIGGER it_block_acc BEFORE UPDATE OF status ON finance.financial_accounts FOR EACH ROW WHEN (NEW.id = '${card.accountId}') EXECUTE FUNCTION it_block_acc()`,
    );
    try {
      await expect(cards.archive(A.householdId, card.id)).rejects.toThrow();
    } finally {
      await prisma.$executeRawUnsafe(`DROP TRIGGER it_block_acc ON finance.financial_accounts`);
      await prisma.$executeRawUnsafe(`DROP FUNCTION it_block_acc()`);
    }
    const c = await prisma.card.findUnique({ where: { id: card.id }, include: { account: true } });
    expect([c!.status, c!.account.status]).toEqual(['ACTIVE', 'ACTIVE']);
    expect((await audit(card.id)).map((e) => e.action)).not.toContain('card.archived');
  });

  it('refuses purchases and installments on an archived card, but lets the debt be paid', async () => {
    const { card, pay } = await cardWithDebt();
    await cards.archive(A.householdId, card.id);

    await expect(
      await refusalOf(
        transactions.createExpense(A.householdId, {
          cardId: card.id,
          amount: '5.00',
          currency: 'EUR',
          date: today,
          description: 'x',
          categoryId: A.expenseCategoryId,
        }),
      ),
    ).toMatch(/arquivada/);
    await expect(
      await refusalOf(
        transactions.createInstallmentPurchase(A.householdId, {
          cardId: card.id,
          description: 'Parcelado',
          totalAmount: '30.00',
          installmentCount: 3,
          currency: 'EUR',
          purchaseDate: today,
          categoryId: A.expenseCategoryId,
        }),
      ),
    ).toMatch(/arquivada/);

    const stmt = await prisma.cardStatement.findFirstOrThrow({ where: { cardId: card.id } });
    await transactions.payCardStatement(A.householdId, {
      cardId: card.id,
      fromAccountId: pay.id,
      amount: '80.00',
      date: today,
      statementId: stmt.id,
    });
    const after = await prisma.cardStatement.findUniqueOrThrow({ where: { id: stmt.id } });
    expect(after.status).toBe('PAID');
    expect((await cards.list(A.householdId, { role: 'OWNER', personId: null })).find((x) => x.id === card.id)!.currentDebt).toBe(
      '0.000000',
    );
  });

  it('refuses to pay an archived card from an archived account', async () => {
    const { card, pay } = await cardWithDebt();
    await cards.archive(A.householdId, card.id);
    await accounts.archive(A.householdId, pay.id);
    const stmt = await prisma.cardStatement.findFirstOrThrow({ where: { cardId: card.id } });
    await expect(
      await refusalOf(
        transactions.payCardStatement(A.householdId, {
          cardId: card.id,
          fromAccountId: pay.id,
          amount: '10.00',
          date: today,
          statementId: stmt.id,
        }),
      ),
    ).toMatch(/arquivada/);
  });

  it('isolation: another household cannot edit, archive, reactivate or read statements', async () => {
    const { card } = await cardWithDebt();
    await expect(cards.update(B.householdId, card.id, { name: 'hack' })).rejects.toBeInstanceOf(NotFoundException);
    await expect(cards.archive(B.householdId, card.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(cards.reactivate(B.householdId, card.id)).rejects.toBeInstanceOf(NotFoundException);
    await expect(cards.listStatements(B.householdId, card.id, { role: 'OWNER', personId: null })).rejects.toBeInstanceOf(NotFoundException);
    expect((await prisma.card.findUniqueOrThrow({ where: { id: card.id } })).status).toBe('ACTIVE');
    // conta de pagamento de outro household
    const foreign = await newAccount(B.householdId);
    await expect(cards.update(A.householdId, card.id, { paymentAccountId: foreign.id })).rejects.toBeInstanceOf(NotFoundException);
  });
});

describe('concurrency: archive vs. in-flight movement', () => {
  it('archiving waits for an in-flight movement instead of letting a posting land after the archive', async () => {
    const acc = await newAccount();
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let archived = false;

    const inflight = prisma.$transaction(async (tx) => {
      await ledger.createTransaction(
        {
          householdId: A.householdId,
          kind: 'EXPENSE',
          description: 'em voo',
          date: today,
          postings: [
            { accountId: acc.id, amount: '-1.00', currency: 'EUR' },
            { categoryId: A.expenseCategoryId, amount: '1.00', currency: 'EUR' },
          ],
        },
        tx,
      );
      await gate; // a transação continua aberta
    });
    await new Promise((r) => setTimeout(r, 200));
    const archiving = accounts.archive(A.householdId, acc.id).then(() => (archived = true));
    await new Promise((r) => setTimeout(r, 500));
    expect(archived).toBe(false); // bloqueado pelo movimento em curso
    release();
    await inflight;
    await archiving;
    expect(archived).toBe(true);
  });

  it('a movement started after the archive committed is refused', async () => {
    const acc = await newAccount();
    await accounts.archive(A.householdId, acc.id);
    await expect(await refusalOf(expense(A, acc.id))).toMatch(/arquivada/);
  });

  it('two simultaneous archives: one wins, the other conflicts, a single audit event', async () => {
    const acc = await newAccount();
    const results = await Promise.allSettled([accounts.archive(A.householdId, acc.id), accounts.archive(A.householdId, acc.id)]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const events = await prisma.auditEvent.count({ where: { entityId: acc.id, action: 'account.archived' } });
    expect(events).toBe(1);
  });
});

describe('card concurrency and history preservation at volume', () => {
  it('archiving a card waits for an in-flight card purchase (no purchase lands on an archived card)', async () => {
    const card = await cards.create(A.householdId, { name: 'Visa corrida', currency: 'EUR', closingDay: 25, dueDay: 8 });
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    let archived = false;
    const inflight = prisma.$transaction(async (tx) => {
      await ledger.createTransaction(
        {
          householdId: A.householdId,
          kind: 'EXPENSE',
          description: 'em voo',
          date: today,
          postings: [
            { accountId: card.accountId, amount: '-1.00', currency: 'EUR' },
            { categoryId: A.expenseCategoryId, amount: '1.00', currency: 'EUR' },
          ],
        },
        tx,
      );
      await gate;
    });
    await new Promise((r) => setTimeout(r, 200));
    const archiving = cards.archive(A.householdId, card.id).then(() => (archived = true));
    await new Promise((r) => setTimeout(r, 500));
    expect(archived).toBe(false);
    release();
    await inflight;
    await archiving;
    expect((await prisma.financialAccount.findUniqueOrThrow({ where: { id: card.accountId } })).status).toBe('ARCHIVED');
  });

  it('repeated archive/reactivate cycles never change postings, statements or balances (300 movements)', async () => {
    const acc = await newAccount(A.householdId, 'EUR', '1000.00');
    const card = await cards.create(A.householdId, {
      name: 'Visa volume',
      currency: 'EUR',
      closingDay: 25,
      dueDay: 8,
      creditLimit: '100000.00',
      paymentAccountId: acc.id,
    });
    for (let i = 0; i < 150; i++) {
      await transactions.createExpense(A.householdId, {
        accountId: acc.id,
        amount: '1.50',
        currency: 'EUR',
        date: new Date(2026, i % 12, (i % 27) + 1),
        description: `c${i}`,
        categoryId: A.expenseCategoryId,
      });
      await transactions.createExpense(A.householdId, {
        cardId: card.id,
        amount: '2.25',
        currency: 'EUR',
        date: new Date(2026, i % 12, (i % 27) + 1),
        description: `k${i}`,
        categoryId: A.expenseCategoryId,
      });
    }
    const snapshot = async () => ({
      postings: await prisma.posting.findMany({
        where: { OR: [{ accountId: acc.id }, { accountId: card.accountId }] },
        orderBy: { id: 'asc' },
        select: { id: true, amount: true, currency: true, transactionId: true },
      }),
      statements: await prisma.cardStatement.findMany({ where: { cardId: card.id }, orderBy: { id: 'asc' } }),
      cardRow: await prisma.card.findUniqueOrThrow({
        where: { id: card.id },
        select: { closingDay: true, dueDay: true, currency: true, creditLimit: true },
      }),
      balances: (await accounts.listWithBalances(A.householdId, { role: 'OWNER', personId: null }))
        .filter((x) => x.id === acc.id || x.id === card.accountId)
        .map((x) => [x.id, x.balance]),
      debt: (await cards.list(A.householdId, { role: 'OWNER', personId: null })).find((c) => c.id === card.id)!.currentDebt,
    });
    const before = await snapshot();
    expect(before.postings).toHaveLength(300);
    for (let i = 0; i < 3; i++) {
      await accounts.archive(A.householdId, acc.id);
      await cards.archive(A.householdId, card.id);
      await cards.update(A.householdId, card.id, { name: `Visa volume ${i}`, creditLimit: `${100000 + i}.00` });
      await accounts.reactivate(A.householdId, acc.id);
      await cards.reactivate(A.householdId, card.id);
    }
    const after = await snapshot();
    expect(after.postings).toEqual(before.postings);
    expect(
      after.statements.map((s) => [
        s.id,
        s.totalAmount.toString(),
        s.paidAmount.toString(),
        s.closingDate.toISOString(),
        s.dueDate.toISOString(),
      ]),
    ).toEqual(
      before.statements.map((s) => [
        s.id,
        s.totalAmount.toString(),
        s.paidAmount.toString(),
        s.closingDate.toISOString(),
        s.dueDate.toISOString(),
      ]),
    );
    expect([after.cardRow.closingDay, after.cardRow.dueDay, after.cardRow.currency]).toEqual([25, 8, 'EUR']);
    expect(after.balances).toEqual(before.balances);
    expect(after.debt).toBe(before.debt);
  });

  it('detects stale forms and prevents silent data loss (UI-018)', async () => {
    const acc = await newAccount();
    const v1 = acc.updatedAt;

    // Simulate another session updating the account
    await new Promise((resolve) => setTimeout(resolve, 1100)); // Ensure time difference > 1 second
    const updated = await accounts.update(A.householdId, acc.id, { notes: 'Updated by another session' });
    expect(updated.updatedAt.getTime()).toBeGreaterThan(v1.getTime());

    // The stale form tries to save with the old version
    const staleSave = accounts.update(A.householdId, acc.id, { name: 'Stale update', expectedUpdatedAt: v1.toISOString() });

    const refusal = (await staleSave.catch((error: unknown) => error)) as HttpException;
    expect(refusal.getStatus()).toBe(409);
    expect(refusal.getResponse()).toMatchObject({ messageCode: 'ACCOUNT_CHANGED_IN_OTHER_TAB' });
    // The text comes from the errors catalog, the way a screen reads it.
    await expect(
      await refusalOf(accounts.update(A.householdId, acc.id, { name: 'Stale update', expectedUpdatedAt: v1.toISOString() })),
    ).toMatch(/alterada noutro separador/);
  });
});
