/**
 * FIN-018: a service bill with no contract can be paid by linking the bank debit
 * that paid it, and the calendar then stops showing it as overdue. Real
 * PostgreSQL, synthetic data only.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
/** 12:00 on 13 December 2026 in São Paulo. */
const TODAY_NOON_SP = '2026-12-13T15:00:00Z';

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('FIN-018: fatura de serviço sem contrato paga por um débito ligado', () => {
  it('goes from overdue to paid in the calendar once the debit is linked', async () => {
    const H = await makeHousehold(prisma, 'FIN18-PAGA');
    const h = H.householdId;
    await prisma.household.update({ where: { id: h }, data: { timezone: 'America/Sao_Paulo' } });
    const providerId = newId();
    await prisma.provider.create({ data: { id: providerId, householdId: h, name: `Água ${providerId.slice(-6)}` } });
    const conta = (
      await accounts.create(h, {
        name: `Conta ${newId().slice(-6)}`,
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '1000',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;

    const billId = (
      await bills.create(h, {
        providerId,
        periodStart: day('2026-11-01'),
        periodEnd: day('2026-11-30'),
        issueDate: day('2026-11-30'),
        dueDate: day('2026-12-05'),
        totalAmount: '42.30',
        currency: 'EUR',
      })
    ).id;

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(TODAY_NOON_SP));
    const eventOf = async () => {
      const { events } = await calendar.events(h, { from: day('2026-12-01'), to: day('2026-12-31') }, new Date(), {
        role: 'OWNER',
        personId: null,
      });
      return events.find((e) => e.id === `bill:${billId}`);
    };

    const antes = await eventOf();
    expect(antes?.status).toBe('OVERDUE');

    const debito = await transactions.createExpense(h, {
      accountId: conta,
      categoryId: H.expenseCategoryId,
      amount: '42.30',
      currency: 'EUR',
      date: day('2026-12-06'),
      description: 'Débito SEPA água',
    });
    // The same two steps the bill-audit endpoint runs: link, then re-audit.
    await audit.linkPayment(h, billId, debito.id, undefined, undefined);
    await audit.auditBill(h, billId, true);

    const depois = await eventOf();
    expect(depois?.status).toBe('PAID');
    expect(depois?.outstanding).toBe('0.000000');
  });
});
