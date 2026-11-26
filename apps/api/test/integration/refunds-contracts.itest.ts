/**
 * Linked refunds (ADR-0019) in the contract audit and in service bills, against
 * a real PostgreSQL. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { RefundsService } from '../../src/refunds/refunds.service';
import { ContractAuditService } from '../../src/contracts/contract-audit.service';
import { CalendarService } from '../../src/calendar/calendar.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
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
  const bank = (await accounts.create(h, { name: `Banco ${newId().slice(-6)}`, kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000', openingBalanceDate: day('2026-01-01') })).id;
  const providerId = newId();
  await prisma.provider.create({ data: { id: providerId, householdId: h, name: `Fornecedor ${providerId.slice(-6)}` } });
  const contractId = newId();
  await prisma.contract.create({ data: { id: contractId, householdId: h, providerId, name: 'Internet', contractedAmount: '39.90', currency: 'EUR', startDate: day('2026-01-01') } });
  const bill = async (total: string) => {
    const id = newId();
    await prisma.bill.create({ data: { id, householdId: h, providerId, contractId, periodStart: day('2026-10-01'), periodEnd: day('2026-10-31'), issueDate: day('2026-11-01'), dueDate: day('2026-11-10'), totalAmount: total, currency: 'EUR' } });
    return id;
  };
  const debit = async (amount: string) =>
    (await transactions.createExpense(h, { accountId: bank, categoryId: H.expenseCategoryId, amount, currency: 'EUR', date: day('2026-11-08'), description: `Débito ${amount}` })).id;
  const giveBack = async (expense: string, amount: string) => {
    const credit = (await transactions.createIncome(h, { accountId: bank, categoryId: H.incomeCategoryId, amount, currency: 'EUR', date: day('2026-11-15'), description: `Devolução ${amount}` })).id;
    const { linkIds } = await refunds.link(h, { creditTransactionId: credit, allocations: [{ expenseTransactionId: expense, amount }] });
    return { credit, linkId: linkIds[0]! };
  };
  const openAlerts = () => prisma.reviewItem.count({ where: { householdId: h, status: 'OPEN', kind: 'DISCREPANCY' } });
  const billEvent = async (id: string) =>
    (await calendar.events(h, { from: day('2026-11-01'), to: day('2026-11-30') }, NOW)).events.find((e) => e.id === `bill:${id}`)!;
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
    expect(result.findings.map((f) => f.type)).toEqual(['CONTRACT_MISMATCH']);
    // Question C7: the money is back, but whether the bill is owed again is not decided.
    expect(result.debited).toBe('49.900000');
    expect(result.notes.join(' ')).toMatch(/10\.00 EUR.*abaixo do faturado/);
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

  it('a refund below the bill leaves it as it was (question C7)', async () => {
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
