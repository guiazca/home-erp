/** Explanations given to a divergence alert (issue #286). Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { BillsService } from '../../src/modules/finance/bills/bills.service';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { InboxService } from '../../src/modules/finance/inbox/inbox.controller';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
const contracts = new ContractsService(prisma);
const audit = new ContractAuditService(prisma);
const providers = new ProvidersService(prisma);
const bills = new BillsService(prisma);
const recurring = new RecurringService(prisma);
const inbox = new InboxService(prisma, recurring);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** A contract at 39.90 and one bank debit of 49.90: one divergence alert. */
async function setupDivergence(label: string) {
  const H = await makeHousehold(prisma, label);
  const provider = await providers.create(H.householdId, { name: 'Telecom Ficticia', serviceType: 'telecom' });
  const contract = await contracts.create(H.householdId, {
    providerId: provider.id,
    name: 'Internet',
    currency: 'EUR',
    startDate: '2026-01-01',
    contractedAmount: '39.90',
  });
  const bank = await accounts.create(H.householdId, {
    name: 'Banco',
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '1000',
  });
  const debit = (
    await transactions.createExpense(H.householdId, {
      accountId: bank.id,
      categoryId: H.expenseCategoryId,
      amount: '49.90',
      currency: 'EUR',
      date: day('2026-10-20'),
      description: 'Débito fictício',
    })
  ).id;
  await audit.auditDebit(H.householdId, contract.id, debit, true);
  const item = await prisma.reviewItem.findFirstOrThrow({ where: { householdId: H.householdId, kind: 'DISCREPANCY' } });
  return { ...H, contractId: contract.id, debit, itemId: item.id, providerId: provider.id };
}

/** Everything an answer must never modify. */
const originals = async (householdId: string) => ({
  bills: await prisma.bill.findMany({ where: { householdId }, orderBy: { id: 'asc' } }),
  contracts: await prisma.contract.findMany({ where: { householdId }, orderBy: { id: 'asc' } }),
  postings: await prisma.posting.findMany({ where: { transaction: { householdId } }, orderBy: { id: 'asc' } }),
  transactions: await prisma.transaction.findMany({ where: { householdId }, orderBy: { id: 'asc' } }),
  discrepancies: await prisma.discrepancy.findMany({ where: { householdId }, orderBy: { id: 'asc' } }),
});

describe('answers to a divergence alert', () => {
  it('stores the chosen reason, audits it and changes no recorded value', async () => {
    const S = await setupDivergence('ANS-REASON');
    const before = await originals(S.householdId);
    const actor = newId();

    const result = await inbox.answer(S.householdId, S.itemId, 'CONTRACT_CHANGE', '  Mudança de tarifa em setembro  ', actor);

    expect(result).toEqual({ id: S.itemId, answer: 'CONTRACT_CHANGE', status: 'RESOLVED', applied: 1 });
    const row = await prisma.reviewItem.findUniqueOrThrow({ where: { id: S.itemId } });
    expect(row).toMatchObject({
      status: 'RESOLVED',
      answer: 'CONTRACT_CHANGE',
      resolution: 'Mudança de tarifa em setembro',
      resolvedBy: actor,
    });
    expect(row.answeredAt).toBeInstanceOf(Date);
    const events = await prisma.auditEvent.findMany({ where: { householdId: S.householdId, action: 'inbox.answered' } });
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      actorId: actor,
      entityType: 'ReviewItem',
      entityId: S.itemId,
      reason: 'CONTRACT_CHANGE: Mudança de tarifa em setembro',
    });
    expect(await originals(S.householdId)).toEqual(before);
  });

  it('keeps the alert open for «não sei», so the investigation goes on', async () => {
    const S = await setupDivergence('ANS-DONTKNOW');

    const result = await inbox.answer(S.householdId, S.itemId, 'DONT_KNOW', undefined, newId());

    expect(result).toEqual({ id: S.itemId, answer: 'DONT_KNOW', status: 'OPEN', applied: 1 });
    const open = await inbox.list(S.householdId, { role: 'OWNER', personId: null });
    expect(open.items.map((i) => i.id)).toContain(S.itemId);
    expect(open.items.find((i) => i.id === S.itemId)).toMatchObject({ status: 'OPEN', answer: 'DONT_KNOW' });
    // A later, real answer still closes it.
    await expect(inbox.answer(S.householdId, S.itemId, 'UNDUE_CHARGE', undefined, newId())).resolves.toMatchObject({ status: 'RESOLVED' });
  });

  it('asks for a text reason when the answer is «outro», and writes nothing without it', async () => {
    const S = await setupDivergence('ANS-OTHER');

    await expect(inbox.answer(S.householdId, S.itemId, 'OTHER', '   ', newId())).rejects.toBeInstanceOf(BadRequestException);
    const row = await prisma.reviewItem.findUniqueOrThrow({ where: { id: S.itemId } });
    expect(row).toMatchObject({ status: 'OPEN', answer: null });
    expect(await prisma.auditEvent.count({ where: { householdId: S.householdId, action: 'inbox.answered' } })).toBe(0);
  });

  it('is not reopened by a later audit without new facts', async () => {
    const S = await setupDivergence('ANS-NOREOPEN');
    await inbox.answer(S.householdId, S.itemId, 'PERIOD_SETTLEMENT', undefined, newId());

    const again = await audit.auditDebit(S.householdId, S.contractId, S.debit, true);

    expect(again.alerts).toEqual({ created: 0, reopened: 0, closed: 0 });
    expect((await prisma.reviewItem.findUniqueOrThrow({ where: { id: S.itemId } })).status).toBe('RESOLVED');
  });

  it('refuses a second answer once the alert is closed', async () => {
    const S = await setupDivergence('ANS-CLOSED');
    await inbox.resolve(S.householdId, S.itemId, 'DISMISSED', undefined, newId());

    await expect(inbox.answer(S.householdId, S.itemId, 'UNDUE_CHARGE', undefined, newId())).rejects.toBeInstanceOf(BadRequestException);
    expect((await prisma.reviewItem.findUniqueOrThrow({ where: { id: S.itemId } })).answer).toBeNull();
  });

  it('only accepts divergence alerts, not other inbox items', async () => {
    const S = await setupDivergence('ANS-KIND');
    const other = await prisma.reviewItem.create({
      data: {
        id: newId(),
        householdId: S.householdId,
        kind: 'UNCATEGORIZED',
        title: 'Por categorizar',
        subjectType: 'Transaction',
        subjectId: S.debit,
      },
    });

    await expect(inbox.answer(S.householdId, other.id, 'DONT_KNOW', undefined, newId())).rejects.toBeInstanceOf(BadRequestException);
  });

  it('keeps households apart: another household cannot answer or see the alert', async () => {
    const owner = await setupDivergence('ANS-OWNER');
    const intruder = await makeHousehold(prisma, 'ANS-INTRUDER');
    const before = await prisma.reviewItem.findUniqueOrThrow({ where: { id: owner.itemId } });

    await expect(inbox.answer(intruder.householdId, owner.itemId, 'UNDUE_CHARGE', undefined, newId())).rejects.toBeInstanceOf(
      NotFoundException,
    );

    expect(await prisma.reviewItem.findUniqueOrThrow({ where: { id: owner.itemId } })).toEqual(before);
    expect((await inbox.list(intruder.householdId, { role: 'OWNER', personId: null })).items).toHaveLength(0);
    expect((await inbox.list(owner.householdId, { role: 'OWNER', personId: null })).items.map((i) => i.id)).toContain(owner.itemId);
  });

  it('does not overwrite a concurrent decision: one of two simultaneous answers wins', async () => {
    const S = await setupDivergence('ANS-RACE');
    const results = await Promise.allSettled([
      inbox.answer(S.householdId, S.itemId, 'UNDUE_CHARGE', undefined, newId()),
      inbox.answer(S.householdId, S.itemId, 'HIGHER_CONSUMPTION', undefined, newId()),
    ]);

    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    const row = await prisma.reviewItem.findUniqueOrThrow({ where: { id: S.itemId } });
    expect(['UNDUE_CHARGE', 'HIGHER_CONSUMPTION']).toContain(row.answer);
    expect(row.status).toBe('RESOLVED');
  });
});
