/** Context and group of divergence alerts (issue #286). Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { ContractsService } from '../../src/modules/finance/contracts/contracts.service';
import { ContractAuditService } from '../../src/modules/finance/contracts/contract-audit.service';
import { ProvidersService } from '../../src/modules/finance/providers/providers.service';
import { RecurringService } from '../../src/modules/finance/recurring/recurring.service';
import { InboxService } from '../../src/modules/finance/inbox/inbox.controller';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
const contracts = new ContractsService(prisma);
const audit = new ContractAuditService(prisma);
const providers = new ProvidersService(prisma);
const recurring = new RecurringService(prisma);
const inbox = new InboxService(prisma, recurring);

const OWNER = { role: 'OWNER', personId: null } as const;

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);

/** A household with one contract at 39.90 and the bank debits given (amount, date). */
async function setup(label: string, debits: Array<{ amount: string; date: string }>, providerName = 'Telecom Ficticia') {
  const H = await makeHousehold(prisma, label);
  const provider = await providers.create(H.householdId, { name: providerName, serviceType: 'telecom' });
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
  const ids: string[] = [];
  for (const d of debits) {
    const tx = await transactions.createExpense(H.householdId, {
      accountId: bank.id,
      categoryId: H.expenseCategoryId,
      amount: d.amount,
      currency: 'EUR',
      date: day(d.date),
      description: 'Débito fictício',
    });
    ids.push(tx.id);
    await audit.auditDebit(H.householdId, contract.id, tx.id, true);
  }
  return { ...H, contractId: contract.id, providerId: provider.id, debits: ids };
}

/** Everything an answer must never modify. */
const originals = async (householdId: string) => ({
  contracts: await prisma.contract.findMany({ where: { householdId }, orderBy: { id: 'asc' } }),
  postings: await prisma.posting.findMany({ where: { transaction: { householdId } }, orderBy: { id: 'asc' } }),
  transactions: await prisma.transaction.findMany({ where: { householdId }, orderBy: { id: 'asc' } }),
  discrepancies: await prisma.discrepancy.findMany({ where: { householdId }, orderBy: { id: 'asc' } }),
});

async function openItems(householdId: string) {
  const page = await inbox.list(householdId, OWNER, 'OPEN', { limit: 200 });
  return page.items;
}

/** Item de uma lista, com falha explícita se não existir (o TypeScript não garante índices). */
function at<T>(items: readonly T[], index: number): T {
  const item = items[index];
  if (item === undefined) throw new Error(`no item at index ${index}`);
  return item;
}

describe('context of a divergence alert', () => {
  it('shows supplier, contract, amounts, period and the attached document, read from stored records', async () => {
    const S = await setup('CTX-READ', [{ amount: '49.90', date: '2026-10-20' }]);
    const file = await prisma.fileObject.create({
      data: {
        id: newId(),
        householdId: S.householdId,
        storageKey: `k-${newId()}`,
        originalName: 'fatura-outubro.pdf',
        mimeDeclared: 'application/pdf',
        sizeBytes: 10,
        sha256: 'a'.repeat(64),
      },
    });
    await prisma.attachment.create({ data: { id: newId(), fileId: file.id, transactionId: S.debits[0], label: 'Fatura de outubro' } });

    const item = at(await openItems(S.householdId), 0);

    expect(item.context).toMatchObject({
      provider: { id: S.providerId, name: 'Telecom Ficticia' },
      contract: { name: 'Internet' },
      period: { start: '2026-10-20', end: '2026-10-20' },
      amounts: { currency: 'EUR', expected: '39.900000', debited: '49.900000', difference: '10.000000' },
      documents: [{ label: 'Fatura de outubro', source: 'TRANSACTION', sourceId: S.debits[0] }],
      transaction: { id: S.debits[0] },
      bill: null,
    });
    expect(item.group).toMatchObject({ size: 1 });
  });

  it('reads a bill alert from the bill: its period, billed amount and the documents of that bill', async () => {
    const H = await makeHousehold(prisma, 'CTX-BILL');
    const provider = await providers.create(H.householdId, { name: 'Água Ficticia', serviceType: 'water' });
    const contract = await contracts.create(H.householdId, {
      providerId: provider.id,
      name: 'Contrato de água',
      currency: 'EUR',
      startDate: '2026-01-01',
      contractedAmount: '30.00',
    });
    const billId = newId();
    await prisma.bill.create({
      data: {
        id: billId,
        householdId: H.householdId,
        providerId: provider.id,
        contractId: contract.id,
        periodStart: day('2026-09-01'),
        periodEnd: day('2026-09-30'),
        issueDate: day('2026-10-02'),
        dueDate: day('2026-10-15'),
        totalAmount: '61.50',
        currency: 'EUR',
      },
    });
    const discrepancyId = newId();
    await prisma.discrepancy.create({
      data: {
        id: discrepancyId,
        householdId: H.householdId,
        billId,
        type: 'AMOUNT_INCREASE',
        severity: 'HIGH',
        title: 'Fatura acima do histórico',
        explanation: 'Sobe face ao contrato.',
        expectedAmount: '30.00',
        actualAmount: '61.50',
        deltaAmount: '31.50',
        currency: 'EUR',
        detectedByRule: 'bill-variance-decomposition',
        ruleVersion: 1,
      },
    });
    await prisma.reviewItem.create({
      data: {
        id: newId(),
        householdId: H.householdId,
        kind: 'DISCREPANCY',
        title: 'Água subiu',
        subjectType: 'Bill',
        subjectId: billId,
        discrepancyId,
      },
    });
    const file = await prisma.fileObject.create({
      data: {
        id: newId(),
        householdId: H.householdId,
        storageKey: `k-${newId()}`,
        originalName: 'fatura-setembro.pdf',
        mimeDeclared: 'application/pdf',
        sizeBytes: 10,
        sha256: 'b'.repeat(64),
      },
    });
    await prisma.attachment.create({ data: { id: newId(), fileId: file.id, billId } });

    const item = at(await openItems(H.householdId), 0);

    expect(item.context).toMatchObject({
      provider: { name: 'Água Ficticia' },
      contract: { name: 'Contrato de água' },
      period: { start: '2026-09-01', end: '2026-09-30' },
      amounts: { currency: 'EUR', expected: '30.000000', billed: '61.500000', difference: '31.500000' },
      documents: [{ label: 'fatura-setembro.pdf', source: 'BILL', sourceId: billId }],
      bill: { id: billId },
      transaction: null,
    });
  });

  it("an alert of this household that names another household's bill shows none of its documents", async () => {
    const A = await makeHousehold(prisma, 'CTX-ISO-BILL-A');
    const B = await makeHousehold(prisma, 'CTX-ISO-BILL-B');
    const providerB = await providers.create(B.householdId, { name: 'Fornecedor Alheio', serviceType: 'water' });
    const foreignBill = newId();
    await prisma.bill.create({
      data: {
        id: foreignBill,
        householdId: B.householdId,
        providerId: providerB.id,
        periodStart: day('2026-09-01'),
        periodEnd: day('2026-09-30'),
        issueDate: day('2026-10-02'),
        dueDate: day('2026-10-15'),
        totalAmount: '61.50',
        currency: 'EUR',
      },
    });
    const foreignFile = await prisma.fileObject.create({
      data: {
        id: newId(),
        householdId: B.householdId,
        storageKey: `k-${newId()}`,
        originalName: 'fatura-alheia-secreta.pdf',
        mimeDeclared: 'application/pdf',
        sizeBytes: 10,
        sha256: 'c'.repeat(64),
      },
    });
    await prisma.attachment.create({ data: { id: newId(), fileId: foreignFile.id, billId: foreignBill, label: 'Fatura alheia' } });
    const billDiscrepancy = newId();
    await prisma.discrepancy.create({
      data: {
        id: billDiscrepancy,
        householdId: A.householdId,
        type: 'AMOUNT_INCREASE',
        title: 'Alerta sintético',
        explanation: 'Referência sintética de outra casa.',
        detectedByRule: 'bill-variance-decomposition',
        ruleVersion: 1,
      },
    });
    // O alerta é da casa A, mas aponta para a fatura da casa B.
    await prisma.reviewItem.create({
      data: {
        id: newId(),
        householdId: A.householdId,
        kind: 'DISCREPANCY',
        title: 'Alerta com referência alheia',
        subjectType: 'Bill',
        subjectId: foreignBill,
        discrepancyId: billDiscrepancy,
      },
    });

    const items = await openItems(A.householdId);
    const json = JSON.stringify(items);

    expect(items).toHaveLength(1);
    expect(at(items, 0).context?.documents).toEqual([]);
    expect(at(items, 0).context?.bill).toBeNull();
    // O id do alerta (subject) continua visível: é o que a própria linha de alerta guarda; não é conteúdo.
    expect(json).not.toContain('fatura-alheia-secreta.pdf');
  });

  it("an alert of this household that names another household's transaction shows none of its documents", async () => {
    const A = await makeHousehold(prisma, 'CTX-ISO-TX-A');
    const B = await setup('CTX-ISO-TX-B', [{ amount: '49.90', date: '2026-10-20' }]);
    const foreignTx = B.debits[0]!;
    const foreignFile = await prisma.fileObject.create({
      data: {
        id: newId(),
        householdId: B.householdId,
        storageKey: `k-${newId()}`,
        originalName: 'extrato-alheio-secreto.pdf',
        mimeDeclared: 'application/pdf',
        sizeBytes: 10,
        sha256: 'd'.repeat(64),
      },
    });
    await prisma.attachment.create({ data: { id: newId(), fileId: foreignFile.id, transactionId: foreignTx, label: 'Extrato alheio' } });
    const txDiscrepancy = newId();
    await prisma.discrepancy.create({
      data: {
        id: txDiscrepancy,
        householdId: A.householdId,
        type: 'AMOUNT_INCREASE',
        title: 'Alerta sintético',
        explanation: 'Referência sintética de outra casa.',
        detectedByRule: 'bill-variance-decomposition',
        ruleVersion: 1,
      },
    });
    await prisma.reviewItem.create({
      data: {
        id: newId(),
        householdId: A.householdId,
        kind: 'DISCREPANCY',
        title: 'Alerta com transação alheia',
        subjectType: 'Transaction',
        subjectId: foreignTx,
        discrepancyId: txDiscrepancy,
      },
    });

    const items = await openItems(A.householdId);
    const json = JSON.stringify(items);

    expect(items).toHaveLength(1);
    expect(at(items, 0).context?.documents).toEqual([]);
    expect(at(items, 0).context?.transaction).toBeNull();
    expect(json).not.toContain('extrato-alheio-secreto.pdf');
  });

  it('gives the same context to a repeated read and changes no recorded value', async () => {
    const S = await setup('CTX-STABLE', [{ amount: '49.90', date: '2026-10-20' }]);
    const before = await originals(S.householdId);

    const first = await openItems(S.householdId);
    const second = await openItems(S.householdId);

    expect(second).toEqual(first);
    expect(await originals(S.householdId)).toEqual(before);
  });
});

describe('groups of divergence alerts', () => {
  it('puts alerts on the same contract and kind in one group, with its size', async () => {
    const S = await setup('GRP-SIZE', [
      { amount: '49.90', date: '2026-10-20' },
      { amount: '44.90', date: '2026-11-20' },
    ]);

    const items = await openItems(S.householdId);

    expect(items).toHaveLength(2);
    expect(at(items, 0).group!.key).toBe(at(items, 1).group!.key);
    expect(items.map((i) => i.group!.size)).toEqual([2, 2]);
  });

  it('answers every open alert of the group once, audits each, and changes no recorded value', async () => {
    const S = await setup('GRP-APPLY', [
      { amount: '49.90', date: '2026-10-20' },
      { amount: '44.90', date: '2026-11-20' },
    ]);
    const before = await originals(S.householdId);
    const first = at(await openItems(S.householdId), 0);
    const actor = newId();

    const result = await inbox.answer(S.householdId, first.id, 'UNDUE_CHARGE', undefined, actor, { viewer: OWNER, applyToGroup: true });

    expect(result).toEqual({ id: first.id, answer: 'UNDUE_CHARGE', status: 'RESOLVED', applied: 2 });
    const rows = await prisma.reviewItem.findMany({ where: { householdId: S.householdId, kind: 'DISCREPANCY' } });
    expect(rows.map((r) => r.status)).toEqual(['RESOLVED', 'RESOLVED']);
    expect(rows.map((r) => r.answer)).toEqual(['UNDUE_CHARGE', 'UNDUE_CHARGE']);
    const events = await prisma.auditEvent.findMany({ where: { householdId: S.householdId, action: 'inbox.answered' } });
    expect(events).toHaveLength(2);
    expect(events.every((e) => e.actorId === actor)).toBe(true);
    expect(await openItems(S.householdId)).toEqual([]);
    expect(await originals(S.householdId)).toEqual(before);
  });

  it('applies «não sei» to the group without closing it', async () => {
    const S = await setup('GRP-DONTKNOW', [
      { amount: '49.90', date: '2026-10-20' },
      { amount: '44.90', date: '2026-11-20' },
    ]);
    const first = at(await openItems(S.householdId), 0);

    const result = await inbox.answer(S.householdId, first.id, 'DONT_KNOW', undefined, newId(), { viewer: OWNER, applyToGroup: true });

    expect(result).toMatchObject({ status: 'OPEN', applied: 2 });
    const items = await openItems(S.householdId);
    expect(items).toHaveLength(2);
    expect(items.every((i) => i.answer === 'DONT_KNOW')).toBe(true);
  });

  it('refuses a group answer «outro» without text, and changes nothing', async () => {
    const S = await setup('GRP-OTHER', [
      { amount: '49.90', date: '2026-10-20' },
      { amount: '44.90', date: '2026-11-20' },
    ]);
    const first = at(await openItems(S.householdId), 0);

    await expect(
      inbox.answer(S.householdId, first.id, 'OTHER', '   ', newId(), { viewer: OWNER, applyToGroup: true }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect((await openItems(S.householdId)).every((i) => i.answer === null)).toBe(true);
  });

  it('leaves a member decided meanwhile alone and still answers the rest', async () => {
    const S = await setup('GRP-RACE', [
      { amount: '49.90', date: '2026-10-20' },
      { amount: '44.90', date: '2026-11-20' },
    ]);
    const items = await openItems(S.householdId);
    const first = at(items, 0);
    const second = at(items, 1);
    await inbox.resolve(S.householdId, second.id, 'DISMISSED', undefined, newId());

    const result = await inbox.answer(S.householdId, first.id, 'UNDUE_CHARGE', undefined, newId(), { viewer: OWNER, applyToGroup: true });

    expect(result).toMatchObject({ status: 'RESOLVED', applied: 1 });
    const second_ = await prisma.reviewItem.findUniqueOrThrow({ where: { id: second.id } });
    expect(second_.answer).toBeNull();
    expect(second_.status).toBe('DISMISSED');
  });

  it('does not put a contract of another household in the group, nor answer it', async () => {
    const owner = await setup('GRP-OWNER', [{ amount: '49.90', date: '2026-10-20' }]);
    const other = await setup('GRP-OTHER-HH', [{ amount: '49.90', date: '2026-10-20' }], 'Telecom Ficticia');
    const ownerItem = at(await openItems(owner.householdId), 0);
    const otherItem = at(await openItems(other.householdId), 0);
    // Same supplier and contract name, but another household's contract: another group.
    expect(ownerItem.group!.key).not.toBe(otherItem.group!.key);
    expect(ownerItem.group!.size).toBe(1);
    const before = await prisma.reviewItem.findUniqueOrThrow({ where: { id: ownerItem.id } });

    // The other household answers the owner's alert as a group: refused as not found, nothing moves.
    const intruder = await makeHousehold(prisma, 'GRP-INTRUDER');
    await expect(
      inbox.answer(intruder.householdId, ownerItem.id, 'UNDUE_CHARGE', undefined, newId(), { viewer: OWNER, applyToGroup: true }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.reviewItem.findUniqueOrThrow({ where: { id: ownerItem.id } })).toEqual(before);
    expect(await openItems(intruder.householdId)).toEqual([]);
    expect((await openItems(owner.householdId)).map((i) => i.id)).toEqual([ownerItem.id]);
  });

  it('refuses a group answer without knowing who the viewer is', async () => {
    const S = await setup('GRP-NOVIEWER', [{ amount: '49.90', date: '2026-10-20' }]);
    const item = at(await openItems(S.householdId), 0);

    await expect(inbox.answer(S.householdId, item.id, 'UNDUE_CHARGE', undefined, newId(), { applyToGroup: true })).rejects.toThrow(
      /viewer/,
    );
    expect((await prisma.reviewItem.findUniqueOrThrow({ where: { id: item.id } })).status).toBe('OPEN');
  });
});
