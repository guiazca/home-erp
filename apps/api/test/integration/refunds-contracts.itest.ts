/**
 * Linked refunds (ADR-0019) in the contract audit and in service bills, against
 * a real PostgreSQL. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusalOf } from './refusal-text';
import { connect, makeHousehold, fixedAmount } from './helpers';
import { RefundsService } from '../../src/modules/finance/refunds/refunds.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { newId } from '../../src/shared/id';
import { BillAdjustmentsService } from '../../src/modules/finance/contracts/bill-adjustments.service';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';

const { prisma, ledger, accounts, transactions } = connect();
const refunds = new RefundsService(prisma);
const audit = new ContractAuditService(prisma);
const calendar = new CalendarService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOW = day('2026-11-26');

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const bank = (
    await accounts.create(h, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
  const providerId = newId();
  await prisma.provider.create({ data: { id: providerId, householdId: h, name: `Fornecedor ${providerId.slice(-6)}` } });
  const contractId = newId();
  await prisma.contract.create({
    data: {
      id: contractId,
      householdId: h,
      providerId,
      name: 'Internet',
      contractedAmount: '39.90',
      currency: 'EUR',
      startDate: day('2026-01-01'),
    },
  });
  const bill = async (total: string) => {
    const id = newId();
    await prisma.bill.create({
      data: {
        id,
        householdId: h,
        providerId,
        contractId,
        periodStart: day('2026-10-01'),
        periodEnd: day('2026-10-31'),
        issueDate: day('2026-11-01'),
        dueDate: day('2026-11-10'),
        totalAmount: total,
        currency: 'EUR',
      },
    });
    return id;
  };
  const debit = async (amount: string) =>
    (
      await transactions.createExpense(h, {
        accountId: bank,
        categoryId: H.expenseCategoryId,
        amount,
        currency: 'EUR',
        date: day('2026-11-08'),
        description: `Débito ${amount}`,
      })
    ).id;
  const giveBack = async (expense: string, amount: string) => {
    const credit = (
      await transactions.createIncome(h, {
        accountId: bank,
        categoryId: H.incomeCategoryId,
        amount,
        currency: 'EUR',
        date: day('2026-11-15'),
        description: `Devolução ${amount}`,
      })
    ).id;
    const { linkIds } = await refunds.link(h, { creditTransactionId: credit, allocations: [{ expenseTransactionId: expense, amount }] });
    return { credit, linkId: linkIds[0]! };
  };
  const openAlerts = () => prisma.reviewItem.count({ where: { householdId: h, status: 'OPEN', kind: 'DISCREPANCY' } });
  const billEvent = async (id: string) =>
    (await calendar.events(h, { from: day('2026-11-01'), to: day('2026-11-30') }, NOW, { role: 'OWNER', personId: null })).events.find(
      (e) => e.id === `bill:${id}`,
    )!;
  return { ...H, h, contractId, bill, debit, giveBack, openAlerts, billEvent };
}

describe('contract audit with linked refunds', () => {
  it('a returned overcharge clears the payment alert by itself, and undoing the link brings it back', async () => {
    const w = await world('RC-OVER');
    const [bill, debit] = [await w.bill('39.90'), await w.debit('49.90')];
    await audit.linkPayment(w.h, bill, debit);
    expect((await audit.auditBill(w.h, bill, true, NOW)).findings.map((f) => f.type)).toEqual(['PAYMENT_MISMATCH']);
    expect(await w.openAlerts()).toBe(1);

    const { linkId } = await w.giveBack(debit, '10.00');
    await audit.reauditAfterRefundChange(w.h, [debit]);
    const after = await audit.auditBill(w.h, bill, false, NOW);
    expect([after.status, after.debited, after.payments[0]!.amount]).toEqual(['CONFORMANT', '39.900000', '39.900000']);
    expect(await w.openAlerts()).toBe(0);

    await refunds.unlink(w.h, linkId, 'engano');
    await audit.reauditAfterRefundChange(w.h, [debit]);
    expect(await w.openAlerts()).toBe(1);
  });

  it('the result is the same when the refund is linked before the bill', async () => {
    const w = await world('RC-ORDER');
    const [bill, debit] = [await w.bill('39.90'), await w.debit('49.90')];
    await w.giveBack(debit, '10.00');
    await audit.linkPayment(w.h, bill, debit);
    expect((await audit.auditBill(w.h, bill, false, NOW)).status).toBe('CONFORMANT');
  });

  it('cancelling the money received reopens the alert', async () => {
    const w = await world('RC-CANCEL');
    const [bill, debit] = [await w.bill('39.90'), await w.debit('49.90')];
    await audit.linkPayment(w.h, bill, debit);
    const { credit } = await w.giveBack(debit, '10.00');
    await audit.reauditAfterRefundChange(w.h, [debit]);
    await transactions.cancel(w.h, credit, 'lançado em duplicado');
    await audit.reauditAfterRefundChange(w.h, [credit]);
    expect((await audit.auditBill(w.h, bill, true, NOW)).status).toBe('DIVERGENT');
    expect(await w.openAlerts()).toBe(1);
  });

  it('a debit without a bill is compared net of what came back', async () => {
    const w = await world('RC-NOBILL');
    const debit = await w.debit('49.90');
    expect((await audit.auditDebit(w.h, w.contractId, debit, true)).status).toBe('DIVERGENT');
    await w.giveBack(debit, '10.00');
    await audit.reauditAfterRefundChange(w.h, [debit]);
    expect(await w.openAlerts()).toBe(0);
    expect((await audit.auditDebit(w.h, w.contractId, debit, false)).debited).toBe('39.900000');
  });

  it('a refund never changes what was billed: contract against bill stays divergent', async () => {
    const w = await world('RC-BILLED');
    const [bill, debit] = [await w.bill('49.90'), await w.debit('49.90')];
    await audit.linkPayment(w.h, bill, debit);
    await w.giveBack(debit, '10.00');
    const result = await audit.auditBill(w.h, bill, false, NOW);
    expect(result.findings.map((f) => f.type)).toEqual(['CONTRACT_MISMATCH', 'SETTLEMENT_PENDING']);
    // C7-C: the money is back, but whether the bill is owed again is not assumed.
    expect(result.debited).toBe('49.900000');
    expect(result.settlement).toMatchObject({ billed: '49.900000', pending: '10.000000', outstanding: '0.000000' });
  });
});

describe('service bills with linked refunds', () => {
  it('shows the bill paid by what is left after returning an overpayment', async () => {
    const w = await world('RC-CAL');
    const [bill, debit] = [await w.bill('39.90'), await w.debit('49.90')];
    await audit.linkPayment(w.h, bill, debit);
    await w.giveBack(debit, '10.00');
    expect(await w.billEvent(bill)).toMatchObject({ status: 'PAID', outstanding: '0.000000' });
  });

  it('a refund below the bill keeps it paid and asks (C7-C)', async () => {
    const w = await world('RC-CAL-C7');
    const [bill, debit] = [await w.bill('49.90'), await w.debit('49.90')];
    await audit.linkPayment(w.h, bill, debit);
    await w.giveBack(debit, '49.90');
    expect(await w.billEvent(bill)).toMatchObject({ status: 'PAID', outstanding: '0.000000' });
  });

  it('one debit for two bills: only the one that received too much is reduced', async () => {
    const w = await world('RC-TWO');
    const [first, second, debit] = [await w.bill('40.00'), await w.bill('50.00'), await w.debit('100.00')];
    await audit.linkPayment(w.h, first, debit, undefined, '40.00');
    await audit.linkPayment(w.h, second, debit);
    await w.giveBack(debit, '10.00');
    expect((await audit.auditBill(w.h, first, false, NOW)).debited).toBe('40.000000');
    expect((await audit.auditBill(w.h, second, false, NOW)).debited).toBe('50.000000');
    expect(await w.billEvent(second)).toMatchObject({ status: 'PAID' });
  });

  it('another household’s changes never audit this one', async () => {
    const a = await world('RC-ISO-A');
    const b = await world('RC-ISO-B');
    const [bill, debit] = [await a.bill('39.90'), await a.debit('49.90')];
    await audit.linkPayment(a.h, bill, debit);
    expect(await audit.reauditAfterRefundChange(b.h, [debit])).toEqual({ bills: 0, debits: 0 });
    expect(await a.openAlerts()).toBe(0);
  });
});

describe('bill reduced or owed again (decision C7-C)', () => {
  const adjustments = new BillAdjustmentsService(prisma);
  const state = (b: Awaited<ReturnType<typeof adjustments.detail>>) =>
    [b.billTotal, b.billed, b.paid, b.outstanding, b.pending].map((v) => fixedAmount(v, 2));

  /** A bill of 50 paid by a debit of 50, 20 of which came back. */
  async function returned(label: string) {
    const w = await world(label);
    const [bill, debit] = [await w.bill('50.00'), await w.debit('50.00')];
    await audit.linkPayment(w.h, bill, debit);
    const back = await w.giveBack(debit, '20.00');
    await audit.reauditAfterRefundChange(w.h, [debit]);
    return { ...w, billId: bill, debitId: debit, back };
  }
  const settlementAlerts = (h: string) =>
    prisma.reviewItem.count({ where: { householdId: h, status: 'OPEN', discrepancy: { type: 'SETTLEMENT_PENDING' } } });

  it('while unexplained: stays paid, warns in the calendar and the inbox, assumes no debt', async () => {
    const w = await returned('C7-PENDING');
    expect(state(await adjustments.detail(w.h, w.billId))).toEqual(['50.00', '50.00', '50.00', '0.00', '20.00']);
    const event = await w.billEvent(w.billId);
    expect(event).toMatchObject({ status: 'PAID', outstanding: '0.000000' });
    expect(event.detail).toMatch(/Regularização pendente.*20,00 EUR/);
    expect(await settlementAlerts(w.h)).toBe(1);
  });

  it('bill reduced: less was billed and nothing is owed; the original total is kept', async () => {
    const w = await returned('C7-REDUCED');
    await adjustments.create(w.h, w.billId, { kind: 'REDUCTION', amount: '20' });
    await audit.auditBill(w.h, w.billId, true, NOW);
    expect(state(await adjustments.detail(w.h, w.billId))).toEqual(['50.00', '30.00', '30.00', '0.00', '0.00']);
    expect(await w.billEvent(w.billId)).toMatchObject({ status: 'PAID', amount: '30.000000', outstanding: '0.000000' });
    expect(await settlementAlerts(w.h)).toBe(0);
    expect((await prisma.bill.findUniqueOrThrow({ where: { id: w.billId } })).totalAmount.toFixed(2)).toBe('50.00');
  });

  it('owed again: the bill is overdue by that amount', async () => {
    const w = await returned('C7-REOPENED');
    await adjustments.create(w.h, w.billId, { kind: 'REOPENED', amount: '20' });
    expect(state(await adjustments.detail(w.h, w.billId))).toEqual(['50.00', '50.00', '30.00', '20.00', '0.00']);
    expect(await w.billEvent(w.billId)).toMatchObject({ status: 'OVERDUE', outstanding: '20.000000' });
    await audit.auditBill(w.h, w.billId, true, NOW);
    expect(await settlementAlerts(w.h)).toBe(0);
  });

  it('can be split, never above what is pending, and revoked with a reason', async () => {
    const w = await returned('C7-SPLIT');
    const { id } = await adjustments.create(w.h, w.billId, { kind: 'REDUCTION', amount: '5' });
    await expect(await refusalOf(adjustments.create(w.h, w.billId, { kind: 'REOPENED', amount: '15.01' }))).toMatch(/excede/);
    await adjustments.create(w.h, w.billId, { kind: 'REOPENED', amount: '10' });
    expect(state(await adjustments.detail(w.h, w.billId))).toEqual(['50.00', '45.00', '35.00', '10.00', '5.00']);
    await expect(await refusalOf(adjustments.revoke(w.h, w.billId, id, ' '))).toMatch(/motivo/);
    await adjustments.revoke(w.h, w.billId, id, 'engano');
    await expect(await refusalOf(adjustments.revoke(w.h, w.billId, id, 'outra vez'))).toMatch(/já foi anulada/);
    expect(state(await adjustments.detail(w.h, w.billId))).toEqual(['50.00', '50.00', '40.00', '10.00', '10.00']);
    expect(await prisma.billAdjustment.count({ where: { billId: w.billId } })).toBe(2);
    expect(await prisma.auditEvent.count({ where: { householdId: w.h, action: { startsWith: 'bill.adjustment' } } })).toBe(3);
  });

  it('two simultaneous decisions never explain more than was returned', async () => {
    for (let round = 0; round < 5; round++) {
      const w = await returned('C7-RACE');
      const results = await Promise.allSettled([
        adjustments.create(w.h, w.billId, { kind: 'REDUCTION', amount: '20' }),
        adjustments.create(w.h, w.billId, { kind: 'REOPENED', amount: '20' }),
      ]);
      expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    }
  });

  for (const [label, undo] of [
    ['undoing the refund link', (w: Awaited<ReturnType<typeof returned>>) => refunds.unlink(w.h, w.back.linkId, 'engano')],
    ['cancelling the money received', (w: Awaited<ReturnType<typeof returned>>) => transactions.cancel(w.h, w.back.credit, 'engano')],
    [
      'unlinking the debit from the bill',
      (w: Awaited<ReturnType<typeof returned>>) => audit.unlinkPayment(w.h, w.billId, w.debitId, 'engano'),
    ],
  ] as const) {
    it(`${label} withdraws a decision that lost its money, and says so`, async () => {
      const w = await returned('C7-STALE');
      await adjustments.create(w.h, w.billId, { kind: 'REOPENED', amount: '20' });
      await undo(w);
      const detail = await adjustments.detail(w.h, w.billId);
      expect(detail.adjustments[0]!.revokeReason).toMatch(/Anulada automaticamente/);
      expect([detail.reopened, detail.pending]).toEqual(['0.000000', '0.000000']);
    });
  }

  it('the order of paying and returning does not change the result', async () => {
    const results: string[][] = [];
    for (const linkFirst of [true, false]) {
      const w = await world('C7-ORDER');
      const [bill, debit] = [await w.bill('50.00'), await w.debit('50.00')];
      if (linkFirst) await audit.linkPayment(w.h, bill, debit);
      await w.giveBack(debit, '20.00');
      if (!linkFirst) await audit.linkPayment(w.h, bill, debit);
      results.push(state(await adjustments.detail(w.h, bill)));
    }
    expect(results[0]).toEqual(results[1]);
  });

  it('a benefit card reversal asks the same question, in either order, and cancelling it withdraws the answer', async () => {
    const benefits = new BenefitCardsService(prisma, ledger, accounts);
    for (const linkFirst of [true, false]) {
      const w = await world('C7-BENEFIT');
      const card = (
        await benefits.create(w.h, { name: 'Refeição', currency: 'EUR', openingBalance: '100', openingBalanceDate: day('2026-01-01') })
      ).id;
      const bill = await w.bill('40.00');
      const purchase = await benefits.purchase(w.h, card, {
        amount: '40',
        categoryId: w.expenseCategoryId,
        date: day('2026-11-02'),
        description: 'c',
      });
      if (linkFirst) await audit.linkPayment(w.h, bill, purchase.id);
      const reversal = await benefits.reverse(w.h, card, purchase.id, { amount: '15', date: day('2026-11-03') });
      if (!linkFirst) await audit.linkPayment(w.h, bill, purchase.id);
      expect(state(await adjustments.detail(w.h, bill))).toEqual(['40.00', '40.00', '40.00', '0.00', '15.00']);
      await adjustments.create(w.h, bill, { kind: 'REDUCTION', amount: '15' });
      await transactions.cancel(w.h, reversal.id, 'engano');
      expect(state(await adjustments.detail(w.h, bill))).toEqual(['40.00', '40.00', '40.00', '0.00', '0.00']);
    }
  });

  it('another household can neither read nor decide', async () => {
    const w = await returned('C7-ISO');
    const other = await returned('C7-ISO-B');
    await expect(await refusalOf(adjustments.detail(other.h, w.billId))).toMatch(/não encontrada/);
    await expect(await refusalOf(adjustments.create(other.h, w.billId, { kind: 'REOPENED', amount: '1' }))).toMatch(/não encontrada/);
    const { id } = await adjustments.create(w.h, w.billId, { kind: 'REOPENED', amount: '1' });
    await expect(await refusalOf(adjustments.revoke(other.h, w.billId, id, 'x'))).toMatch(/não encontrada/);
    await expect(await refusalOf(adjustments.revoke(other.h, other.billId, id, 'x'))).toMatch(/não encontrada/);
  });
});
