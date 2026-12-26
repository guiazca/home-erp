import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { BadRequestException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { householdToday } from '../../src/shared/household-today';
import { InboxService } from '../../src/modules/finance/inbox/inbox.controller';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { ReportsController } from '../../src/modules/finance/reports/reports.controller';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { newId } from '../../src/shared/id';

// Regression tests for the P4 findings of the financial audit.
const { prisma, accounts, cards, transactions, ledger } = connect();
const contracts = new ContractsService(prisma);
const recurring = new RecurringService(prisma);
const inbox = new InboxService(prisma, recurring);
const storage = { put: () => Promise.resolve(), delete: () => Promise.resolve() };
const imports = new ImportsService(prisma, ledger, storage as never, cards, transactions);

let H: Awaited<ReturnType<typeof makeHousehold>>;
let providerId: string;
beforeAll(async () => {
  await prisma.$connect();
  H = await makeHousehold(prisma, 'P4');
  providerId = newId();
  await prisma.provider.create({ data: { id: providerId, householdId: H.householdId, name: 'Fornecedor' } });
});
afterAll(async () => {
  await prisma.$disconnect();
});

const newContract = (currency = 'EUR') =>
  contracts.create(H.householdId, { providerId, name: 'Contrato', startDate: '2026-01-01', currency });

describe('contract amounts and a change of currency (FIN-044)', () => {
  it('validates the amounts with the currency of the same request', async () => {
    const { id } = await newContract('EUR');
    await expect(contracts.update(H.householdId, id, { currency: 'JPY', contractedAmount: '10.50' })).rejects.toThrow(BadRequestException);
    const { id: yen } = await newContract('JPY');
    await contracts.update(H.householdId, yen, { currency: 'EUR', contractedAmount: '10.50' });
    expect((await prisma.contract.findUniqueOrThrow({ where: { id: yen } })).contractedAmount?.toString()).toBe('10.5');
  });
});

describe('a new amount together with pause or resume (FIN-040)', () => {
  it('reaches the charge due today', async () => {
    const today = await householdToday(prisma, H.householdId);
    const { id } = await recurring.create(H.householdId, {
      name: 'Renda',
      categoryId: H.expenseCategoryId,
      expectedAmount: '10.00',
      currency: 'EUR',
      frequency: 'MONTHLY',
      dayOfMonth: today.getUTCDate(),
      startDate: today,
    });
    const dueToday = () => prisma.expectedCharge.findFirstOrThrow({ where: { ruleId: id, dueDate: today } });

    await recurring.update(H.householdId, id, { expectedAmount: '20.00', isActive: false });
    expect((await dueToday()).expectedAmount?.toString()).toBe('20');
    await recurring.update(H.householdId, id, { expectedAmount: '30.00', isActive: true });
    expect((await dueToday()).expectedAmount?.toString()).toBe('30');
  });
});

describe('inbox details (FIN-037)', () => {
  const alert = (data: Record<string, unknown>) =>
    prisma.reviewItem.create({
      data: { id: newId(), householdId: H.householdId, kind: 'UNCATEGORIZED', severity: 'HIGH', title: 't', ...data },
    });

  it('counts an expired snooze, refuses a past one and audits the automatic closing', async () => {
    const today = await householdToday(prisma, H.householdId);
    const yesterday = new Date(today.getTime() - 86_400_000);
    const owner = { role: 'OWNER', personId: null };
    const before = await inbox.counts(H.householdId, owner);
    const { id } = await alert({ status: 'SNOOZED', snoozedUntil: yesterday });
    expect((await inbox.counts(H.householdId, owner)).high).toBe(before.high + 1);

    await expect(inbox.snooze(H.householdId, id, yesterday, newId())).rejects.toThrow(BadRequestException);
    expect((await prisma.reviewItem.findUniqueOrThrow({ where: { id } })).snoozedUntil).toEqual(yesterday);

    // No movement behind it any more: the next check closes it by itself.
    await inbox.runChecks(H.householdId);
    expect((await prisma.reviewItem.findUniqueOrThrow({ where: { id } })).status).toBe('RESOLVED');
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { householdId: H.householdId, entityId: id } });
    expect([event.action, event.actorType]).toEqual(['inbox.auto_resolved', 'SYSTEM']);
  });
});

describe('an import whose preview fails (FIN-036)', () => {
  it('is not left as still being read', async () => {
    const account = await accounts.create(H.householdId, {
      name: 'Imp',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '0.00',
    });
    const preview = vi.spyOn(imports as unknown as { buildPreview: () => Promise<never> }, 'buildPreview');
    preview.mockRejectedValueOnce(new Error('synthetic'));
    await expect(
      imports.createBatch(H.householdId, {
        accountId: account.id,
        filename: 'synthetic.csv',
        content: 'date;description;amount\n01/10/2026;Linha;-1,00\n',
        mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'DMY', decimalSeparator: ',' },
      }),
    ).rejects.toThrow('synthetic');
    const batch = await prisma.importBatch.findFirstOrThrow({ where: { householdId: H.householdId, accountId: account.id } });
    expect(batch.status).toBe('FAILED');
  });
});

describe('an export of household data (FIN-038)', () => {
  it('leaves an audit event without its content', async () => {
    const controller = new ReportsController(new ReportsService(prisma, new ExchangeRatesService(prisma)));
    const userId = newId();
    await controller.exportTransactions(
      H.householdId,
      { userId, role: 'OWNER' } as never,
      { from: '2026-01-01', to: '2026-01-31' } as never,
    );
    const event = await prisma.auditEvent.findFirstOrThrow({ where: { householdId: H.householdId, action: 'report.exported' } });
    expect([event.actorId, event.reason]).toEqual([userId, 'transactions.csv from=2026-01-01 to=2026-01-31']);
  });
});

describe('the payments in a statement (FIN-042)', () => {
  it('show the amount booked on the card account', async () => {
    const h = H.householdId;
    const bank = await accounts.create(h, { name: 'Banco', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '500.00' });
    const card = await cards.create(h, { name: 'Cartão P4', currency: 'EUR', closingDay: 20, dueDay: 28 });
    await transactions.createExpense(h, {
      cardId: card.id,
      categoryId: H.expenseCategoryId,
      amount: '40.00',
      currency: 'EUR',
      date: new Date('2026-11-04'),
      description: 'Compra',
    });
    const statement = await prisma.cardStatement.findFirstOrThrow({ where: { cardId: card.id } });
    await transactions.payCardStatement(h, { cardId: card.id, fromAccountId: bank.id, amount: '15.00', date: new Date('2026-11-25') });
    const detail = await cards.statementDetail(h, statement.id, { role: 'OWNER', personId: null });
    expect(detail.transactions.map((t) => t.amount)).toEqual(['40.000000', '15.000000']);
  });
});
