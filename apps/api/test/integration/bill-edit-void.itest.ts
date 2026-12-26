/**
 * FIN-004 (financial audit): a service bill can be corrected, voided, and is not registered twice
 * by accident. Real PostgreSQL, synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { BillsService } from '../../src/modules/finance/bills/bills.service';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
const bills = new BillsService(prisma);
const calendar = new CalendarService(prisma);
const audit = new ContractAuditService(prisma);
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const OWNER = { role: 'OWNER' as const, personId: null };

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

async function setup(label: string) {
  const H = await makeHousehold(prisma, label);
  const h = H.householdId;
  const providerId = newId();
  await prisma.provider.create({ data: { id: providerId, householdId: h, name: `Fornecedor ${providerId.slice(-6)}` } });
  const account = await accounts.create(h, {
    name: 'Conta',
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '1000',
    openingBalanceDate: day('2026-01-01'),
  });
  const typed = {
    providerId,
    billNumber: 'F-1',
    periodStart: day('2026-11-01'),
    periodEnd: day('2026-11-30'),
    issueDate: day('2026-11-30'),
    dueDate: day('2026-12-05'),
    totalAmount: '142.30',
    currency: 'EUR',
  };
  const { providerId: _provider, currency: _currency, ...fields } = typed;
  const pay = async (billId: string, amount: string) => {
    const debit = await transactions.createExpense(h, {
      accountId: account.id,
      categoryId: H.expenseCategoryId,
      amount,
      currency: 'EUR',
      date: day('2026-12-04'),
      description: 'Débito',
    });
    await audit.linkPayment(h, billId, debit.id);
    return debit.id;
  };
  const event = async (billId: string) => {
    const { events } = await calendar.events(h, { from: day('2026-12-01'), to: day('2026-12-31') }, new Date(), OWNER);
    return events.find((e) => e.id === `bill:${billId}`);
  };
  return { h, providerId, typed, fields, pay, event };
}

describe('correcting a bill (FIN-004)', () => {
  it('reconciles a mistyped amount with the debit, and records who changed which field', async () => {
    const S = await setup('FIN4-EDIT');
    const bill = await bills.create(S.h, S.typed);
    await S.pay(bill.id, '42.30');
    expect((await S.event(bill.id))?.status).not.toBe('PAID');
    const actor = newId();

    await bills.update(S.h, bill.id, { ...S.fields, totalAmount: '42.30' }, actor);

    expect((await bills.findOne(S.h, bill.id)).totalAmount).toBe('42.300000');
    expect((await S.event(bill.id))?.status).toBe('PAID');
    const events = await prisma.auditEvent.findMany({ where: { householdId: S.h, action: 'bill.updated' } });
    expect(events.map((e) => [e.entityId, e.actorId, e.changedFields])).toEqual([[bill.id, actor, ['totalAmount']]]);
  });

  it('refuses another household, and leaves the bill as it was', async () => {
    const S = await setup('FIN4-ISO-A');
    const other = await setup('FIN4-ISO-B');
    const bill = await bills.create(S.h, S.typed);

    await expect(bills.update(other.h, bill.id, { ...S.fields, totalAmount: '1.00' })).rejects.toMatchObject({ status: 404 });
    await expect(bills.voidBill(other.h, bill.id, 'engano')).rejects.toMatchObject({ status: 404 });
    await expect(bills.findOne(other.h, bill.id)).rejects.toMatchObject({ status: 404 });
    expect((await bills.findOne(S.h, bill.id)).totalAmount).toBe('142.300000');
    // The same number in another household is not a duplicate.
    await expect(bills.create(other.h, other.typed)).resolves.toBeDefined();
  });
});

describe('voiding a bill (FIN-004)', () => {
  it('leaves the calendar and the totals, stays in the list and takes no payment', async () => {
    const S = await setup('FIN4-VOID');
    const bill = await bills.create(S.h, S.typed);

    await bills.voidBill(S.h, bill.id, 'registada por engano', newId());

    expect(await S.event(bill.id)).toBeUndefined();
    expect(await bills.history(S.h, S.providerId)).toEqual([]);
    expect((await bills.historyPage(S.h, S.providerId)).items.map((b) => [b.id, b.voided])).toEqual([[bill.id, true]]);
    await expect(S.pay(bill.id, '10.00')).rejects.toMatchObject({ response: { messageCode: 'BILL_VOIDED' } });
    await expect(bills.update(S.h, bill.id, S.fields)).rejects.toMatchObject({ response: { messageCode: 'BILL_VOIDED' } });
    await expect(bills.voidBill(S.h, bill.id, 'outra vez')).rejects.toMatchObject({ response: { messageCode: 'BILL_VOIDED' } });
    // Registering it again, well, is not a duplicate of the voided one.
    await expect(bills.create(S.h, S.typed)).resolves.toBeDefined();
  });

  it('is refused while money is linked to the bill', async () => {
    const S = await setup('FIN4-VOID-PAID');
    const bill = await bills.create(S.h, S.typed);
    const debitId = await S.pay(bill.id, '42.30');

    await expect(bills.voidBill(S.h, bill.id, 'engano')).rejects.toMatchObject({ response: { messageCode: 'BILL_HAS_PAYMENTS' } });

    await audit.unlinkPayment(S.h, bill.id, debitId, 'engano');
    await expect(bills.voidBill(S.h, bill.id, 'engano')).resolves.toBeDefined();
  });
});

describe('the same bill twice (FIN-004)', () => {
  it('warns on the same number or the same period and amount, and accepts it once confirmed', async () => {
    const S = await setup('FIN4-DUP');
    await bills.create(S.h, S.typed);
    const warned = { response: { messageCode: 'BILL_POSSIBLE_DUPLICATE' } };

    await expect(bills.create(S.h, { ...S.typed, totalAmount: '9.00' })).rejects.toMatchObject(warned);
    await expect(bills.create(S.h, { ...S.typed, billNumber: undefined })).rejects.toMatchObject(warned);
    await expect(bills.create(S.h, { ...S.typed, billNumber: 'F-2', totalAmount: '9.00' })).resolves.toBeDefined();
    await expect(bills.create(S.h, { ...S.typed, allowDuplicate: true })).resolves.toBeDefined();
  });

  it('two identical requests at once create one', async () => {
    const S = await setup('FIN4-RACE');

    const results = await Promise.allSettled([bills.create(S.h, S.typed), bills.create(S.h, S.typed)]);

    expect(results.map((r) => r.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(await prisma.bill.count({ where: { householdId: S.h } })).toBe(1);
  });
});
