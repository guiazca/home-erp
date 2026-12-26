import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { refusalOf } from './refusal-text';
import { connect, makeHousehold } from './helpers';
import { BudgetsService } from '../../src/modules/finance/budgets/budgets.service';
import { Prisma } from '@prisma/client';

const { prisma, accounts, cards, transactions, ledger } = connect();
const budgets = new BudgetsService(prisma);

let A: Awaited<ReturnType<typeof makeHousehold>>;
let B: Awaited<ReturnType<typeof makeHousehold>>;
beforeAll(async () => {
  await prisma.$connect();
  A = await makeHousehold(prisma, 'BUD-A');
  B = await makeHousehold(prisma, 'BUD-B');
});
afterAll(async () => {
  await prisma.$disconnect();
});

// Cada teste usa o seu ano (as parcelas espalham-se pelos meses seguintes), e o
// ano base muda a cada execução, para nada se misturar numa base partilhada.
const BASE_YEAR = 2100 + Math.floor(Math.random() * 7000);
let seq = 0;
const nextMonth = () => new Date(Date.UTC(BASE_YEAR + seq++, 2, 15));
const day = (m: Date, d: number) => new Date(Date.UTC(m.getUTCFullYear(), m.getUTCMonth(), d));
const newAcc = (h = A, currency = 'EUR') =>
  accounts.create(h.householdId, { name: 'Conta', kind: 'ASSET', type: 'CHECKING', currency, openingBalance: '10000.00' });
const spend = (h: typeof A, accountId: string, amount: string, date: Date, currency = 'EUR') =>
  transactions.createExpense(h.householdId, { accountId, amount, currency, date, description: 'Despesa', categoryId: h.expenseCategoryId });
const status = (m: Date, h = A) => budgets.status(h.householdId, m, { role: 'OWNER', personId: null });
const forCurrency = async (m: Date, currency = 'EUR', h = A) => (await status(m, h)).byCurrency.find((c) => c.currency === currency)!;
const line = async (m: Date, currency = 'EUR', h = A) => (await forCurrency(m, currency, h)).lines[0]!;

describe('budget limits: create, edit, delete, audit', () => {
  it('creates, edits and deletes a limit with a before/after audit trail, never touching transactions', async () => {
    const m = nextMonth();
    const acc = await newAcc();
    await spend(A, acc.id, '10.00', day(m, 3));
    const txBefore = await prisma.transaction.findMany({
      where: { householdId: A.householdId },
      include: { postings: true },
      orderBy: { id: 'asc' },
    });

    const base = { month: m, categoryId: A.expenseCategoryId, currency: 'EUR' };
    expect((await budgets.setLimit(A.householdId, { ...base, plannedAmount: '100.00' })).changed).toBe(true);
    expect((await budgets.setLimit(A.householdId, { ...base, plannedAmount: '150.50' })).changed).toBe(true);
    expect((await budgets.setLimit(A.householdId, { ...base, plannedAmount: '150.50' })).changed).toBe(false); // sem alteração: sem auditoria
    expect((await line(m)).planned).toBe('150.500000');
    await budgets.removeLimit(A.householdId, base);
    expect((await status(m)).byCurrency[0]!.lines).toHaveLength(0);

    const budget = await prisma.budget.findFirstOrThrow({ where: { householdId: A.householdId, periodStart: day(m, 1) } });
    const events = await prisma.auditEvent.findMany({ where: { entityId: budget.id }, orderBy: { id: 'asc' } });
    expect(events.map((e) => e.action)).toEqual(['budget.limit.created', 'budget.limit.updated', 'budget.limit.removed']);
    expect(events[1]!.reason).toContain('previous=100.000000 new=150.500000');
    expect(events[2]!.reason).toContain('previous=150.500000');

    const txAfter = await prisma.transaction.findMany({
      where: { householdId: A.householdId },
      include: { postings: true },
      orderBy: { id: 'asc' },
    });
    expect(txAfter).toEqual(txBefore); // histórico intacto
  });

  it('rejects zero limits, income categories and categories of other households', async () => {
    const m = nextMonth();
    const base = { month: m, categoryId: A.expenseCategoryId, currency: 'EUR' };
    await expect(budgets.setLimit(A.householdId, { ...base, plannedAmount: '0' })).rejects.toBeInstanceOf(BadRequestException);
    await expect(budgets.setLimit(A.householdId, { ...base, categoryId: A.incomeCategoryId, plannedAmount: '10' })).rejects.toBeInstanceOf(
      BadRequestException,
    );
    await expect(budgets.setLimit(A.householdId, { ...base, categoryId: B.expenseCategoryId, plannedAmount: '10' })).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(budgets.removeLimit(A.householdId, base)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('isolation: another household neither sees, edits nor removes the limits', async () => {
    const m = nextMonth();
    const base = { month: m, categoryId: A.expenseCategoryId, currency: 'EUR' };
    await budgets.setLimit(A.householdId, { ...base, plannedAmount: '100.00' });
    expect((await status(m, B)).exists).toBe(false);
    expect((await status(m, B)).byCurrency).toEqual([]);
    await expect(budgets.removeLimit(B.householdId, base)).rejects.toBeInstanceOf(NotFoundException);
    await expect(budgets.setLimit(B.householdId, { ...base, plannedAmount: '5' })).rejects.toBeInstanceOf(NotFoundException);
    expect((await line(m)).planned).toBe('100.000000');
    expect((await budgets.listPeriods(B.householdId)).items.some((p) => p.periodStart === day(m, 1).toISOString().slice(0, 10))).toBe(
      false,
    );
  });

  it('simultaneous creations in a new month give one budget and one line, no error', async () => {
    const m = nextMonth();
    const base = { month: m, categoryId: A.expenseCategoryId, currency: 'EUR' };
    const results = await Promise.allSettled([
      budgets.setLimit(A.householdId, { ...base, plannedAmount: '100.00' }),
      budgets.setLimit(A.householdId, { ...base, plannedAmount: '120.00' }),
      budgets.setLimit(A.householdId, { ...base, plannedAmount: '130.00' }),
    ]);
    expect(results.filter((r) => r.status === 'rejected').map((r) => String((r as PromiseRejectedResult).reason))).toEqual([]);
    expect(await prisma.budget.count({ where: { householdId: A.householdId, periodStart: day(m, 1) } })).toBe(1);
    const b = await prisma.budget.findFirstOrThrow({
      where: { householdId: A.householdId, periodStart: day(m, 1) },
      include: { lines: true },
    });
    expect(b.lines).toHaveLength(1);
    expect(await prisma.auditEvent.count({ where: { entityId: b.id } })).toBe(3); // 1 criação + 2 edições
  });
});

describe('what counts as spending', () => {
  it('counts expenses and card purchases; ignores transfers, card payments and cancelled; reports spend even without a budget', async () => {
    const m = nextMonth();
    const acc = await newAcc();
    const other = await newAcc();
    await spend(A, acc.id, '40.00', day(m, 5));
    await transactions.createTransfer(A.householdId, {
      fromAccountId: acc.id,
      toAccountId: other.id,
      amount: '500.00',
      currency: 'EUR',
      date: day(m, 6),
      description: 'Transferência',
    });
    const card = await cards.create(A.householdId, { name: 'Visa', currency: 'EUR', closingDay: 25, dueDay: 8, paymentAccountId: acc.id });
    await transactions.createExpense(A.householdId, {
      cardId: card.id,
      amount: '60.00',
      currency: 'EUR',
      date: day(m, 7),
      description: 'Compra cartão',
      categoryId: A.expenseCategoryId,
    });
    const stmt = await prisma.cardStatement.findFirstOrThrow({ where: { cardId: card.id }, orderBy: { closingDate: 'desc' } });
    await transactions.payCardStatement(A.householdId, {
      cardId: card.id,
      fromAccountId: acc.id,
      amount: '60.00',
      date: day(m, 20),
      statementId: stmt.id,
    });
    const cancelled = await spend(A, acc.id, '999.00', day(m, 8));
    await prisma.transaction.update({ where: { id: cancelled.id }, data: { status: 'CANCELLED' } });

    const s = await status(m);
    expect(s.exists).toBe(false);
    // 40 (conta) + 60 (cartão, na data da compra); não 500 (transferência), 60 (pagamento) nem 999 (cancelada)
    expect(s.byCurrency).toHaveLength(1);
    expect(s.byCurrency[0]!.totals.totalSpent).toBe('100.000000');
    expect(s.byCurrency[0]!.totals.unbudgetedSpend).toBe('100.000000');
  });

  it('refunds (negative expense lines) reduce the spend; the limit tracks the net', async () => {
    const m = nextMonth();
    const acc = await newAcc();
    await budgets.setLimit(A.householdId, { month: m, categoryId: A.expenseCategoryId, currency: 'EUR', plannedAmount: '100.00' });
    await spend(A, acc.id, '90.00', day(m, 2));
    expect((await line(m)).status).toBe('NEAR');
    await ledger.createTransaction({
      householdId: A.householdId,
      kind: 'EXPENSE',
      description: 'Estorno',
      date: day(m, 9),
      postings: [
        { accountId: acc.id, amount: '30.00', currency: 'EUR' },
        { categoryId: A.expenseCategoryId, amount: '-30.00', currency: 'EUR' },
      ],
    });
    const l = await line(m);
    expect([l.spent, l.available, l.usedPercent, l.status]).toEqual(['60.000000', '40.000000', '60.0', 'OK']);
  });

  it('installments count in the month of each installment, never as a lump sum', async () => {
    const m = nextMonth();
    const card = await cards.create(A.householdId, { name: 'Visa parcelas', currency: 'EUR', closingDay: 25, dueDay: 8 });
    await transactions.createInstallmentPurchase(A.householdId, {
      cardId: card.id,
      description: 'TV',
      totalAmount: '100.00',
      installmentCount: 3,
      currency: 'EUR',
      purchaseDate: day(m, 10),
      categoryId: A.expenseCategoryId,
    });
    const rows = await prisma.transaction.findMany({
      where: { householdId: A.householdId, installment: { plan: { cardId: card.id } } },
      include: { postings: { where: { categoryId: { not: null } } } },
    });
    expect(rows).toHaveLength(3);
    const byMonth = new Map<string, Prisma.Decimal>();
    for (const t of rows) {
      const k = t.date.toISOString().slice(0, 7);
      byMonth.set(k, (byMonth.get(k) ?? new Prisma.Decimal(0)).plus(t.postings[0]!.amount));
    }
    expect(byMonth.size).toBeGreaterThan(1); // repartido por meses, não 100 num só
    for (const [k, expected] of byMonth) {
      const [y, mo] = k.split('-').map(Number);
      const s = await status(new Date(Date.UTC(y!, mo! - 1, 15)));
      // Só estas parcelas existem nesse mês (ano aleatório por execução).
      expect(new Prisma.Decimal(s.byCurrency.find((c) => c.currency === 'EUR')!.totals.totalSpent).toFixed(6)).toBe(expected.toFixed(6));
    }
  });

  it('spend on an account that is later archived (or a card later archived) still counts: history is preserved', async () => {
    const m = nextMonth();
    const acc = await newAcc();
    const card = await cards.create(A.householdId, { name: 'Visa arquivar', currency: 'EUR', closingDay: 25, dueDay: 8 });
    await budgets.setLimit(A.householdId, { month: m, categoryId: A.expenseCategoryId, currency: 'EUR', plannedAmount: '100.00' });
    await spend(A, acc.id, '30.00', day(m, 2));
    await transactions.createExpense(A.householdId, {
      cardId: card.id,
      amount: '20.00',
      currency: 'EUR',
      date: day(m, 3),
      description: 'Cartão',
      categoryId: A.expenseCategoryId,
    });
    const before = await line(m);
    await accounts.archive(A.householdId, acc.id);
    await cards.archive(A.householdId, card.id);
    expect(await line(m)).toEqual(before);
    expect(before.spent).toBe('50.000000');
    // e a conta arquivada não aceita novas despesas, logo o orçamento não pode crescer por aí
    await expect(await refusalOf(spend(A, acc.id, '1.00', day(m, 4)))).toMatch(/arquivada/);
    expect((await line(m)).spent).toBe('50.000000');
  });

  it('a category without movements shows zero and OK', async () => {
    const m = nextMonth();
    await budgets.setLimit(A.householdId, { month: m, categoryId: A.expenseCategoryId, currency: 'EUR', plannedAmount: '250.00' });
    const l = await line(m);
    expect([l.spent, l.available, l.usedPercent, l.status]).toEqual(['0.000000', '250.000000', '0.0', 'OK']);
  });
});

describe('thresholds and multi-currency (PostgreSQL)', () => {
  it('80% warns, 100% is reached, exactly, with cents', async () => {
    const m = nextMonth();
    const acc = await newAcc();
    await budgets.setLimit(A.householdId, { month: m, categoryId: A.expenseCategoryId, currency: 'EUR', plannedAmount: '100.00' });
    await spend(A, acc.id, '79.99', day(m, 1));
    expect((await line(m)).status).toBe('OK');
    await spend(A, acc.id, '0.01', day(m, 2));
    expect((await line(m)).status).toBe('NEAR'); // 80.00 exatos
    await spend(A, acc.id, '19.99', day(m, 3));
    const near = await line(m);
    expect([near.status, near.usedPercent]).toEqual(['NEAR', '99.9']); // truncado: nunca 100.0 antes de 100%
    await spend(A, acc.id, '0.01', day(m, 4));
    const l = await line(m);
    expect([l.spent, l.available, l.status]).toEqual(['100.000000', '0.000000', 'OVER']);
    await spend(A, acc.id, '5.00', day(m, 5));
    expect((await line(m)).available).toBe('-5.000000');
  });

  it('EUR and BRL are never added: separate limits, spend and totals per currency', async () => {
    const m = nextMonth();
    const eurAcc = await newAcc(A, 'EUR');
    const brlAcc = await newAcc(A, 'BRL');
    await spend(A, eurAcc.id, '50.00', day(m, 2), 'EUR');
    await spend(A, brlAcc.id, '300.00', day(m, 3), 'BRL');
    await budgets.setLimit(A.householdId, { month: m, categoryId: A.expenseCategoryId, currency: 'EUR', plannedAmount: '100.00' });
    let s = await status(m);
    expect(s.currencies).toEqual(['BRL', 'EUR']);
    const e = s.byCurrency.find((c) => c.currency === 'EUR')!;
    const b = s.byCurrency.find((c) => c.currency === 'BRL')!;
    expect([e.totals.spent, e.totals.usedPercent, e.totals.status]).toEqual(['50.000000', '50.0', 'OK']);
    expect([b.lines.length, b.totals.unbudgetedSpend, b.totals.totalSpent]).toEqual([0, '300.000000', '300.000000']);

    // a mesma categoria ganha também um limite em BRL (um por moeda)
    await budgets.setLimit(A.householdId, { month: m, categoryId: A.expenseCategoryId, currency: 'BRL', plannedAmount: '320.00' });
    s = await status(m);
    const b2 = s.byCurrency.find((c) => c.currency === 'BRL')!;
    expect([b2.lines[0]!.spent, b2.lines[0]!.status]).toEqual(['300.000000', 'NEAR']);
    expect(s.byCurrency.find((c) => c.currency === 'EUR')!.totals.spent).toBe('50.000000');
    await budgets.removeLimit(A.householdId, { month: m, categoryId: A.expenseCategoryId, currency: 'BRL' });
    expect((await forCurrency(m, 'EUR')).lines).toHaveLength(1);
  });

  it("another household's spending does not leak into the budget", async () => {
    const m = nextMonth();
    const accB = await newAcc(B);
    await spend(B, accB.id, '700.00', day(m, 2));
    await budgets.setLimit(A.householdId, { month: m, categoryId: A.expenseCategoryId, currency: 'EUR', plannedAmount: '100.00' });
    expect((await line(m)).spent).toBe('0.000000');
    expect((await forCurrency(m, 'EUR', B)).totals.totalSpent).toBe('700.000000');
  });

  it('refuses a limit with more decimals than the currency (FIN-032)', async () => {
    const m = nextMonth();
    const limit = { month: m, categoryId: A.expenseCategoryId };
    for (const [currency, plannedAmount] of [
      ['EUR', '100.005'],
      ['JPY', '100.5'],
    ] as const) {
      const error = await budgets.setLimit(A.householdId, { ...limit, currency, plannedAmount }).catch((e: unknown) => e);
      expect(error).toBeInstanceOf(BadRequestException);
    }
    expect((await status(m)).byCurrency).toEqual([]);
  });
});
