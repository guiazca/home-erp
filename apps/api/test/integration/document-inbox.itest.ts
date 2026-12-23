import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { DocumentInboxService } from '../../src/modules/finance/documents/document-inbox.service';
import { newId } from '../../src/shared/id';

// Synthetic QR: every value is invented.
const RAW =
  'A:123456789*B:999999990*C:PT*D:FT*E:N*F:20261201*G:FT SINT/1*H:ATSINT-1*I1:PT*I7:100.00*I8:23.00*N:23.00*O:123.00*Q:abcd*R:1234';

const { prisma, transactions, accounts } = connect();
const inbox = new DocumentInboxService(prisma, transactions);
const HUMAN = (userId: string) => ({ userId, actor: 'HUMAN' as const });

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

/** Household com conta e um documento pendente. */
async function setup(label: string) {
  const H = await makeHousehold(prisma, label);
  const userId = newId();
  const account = await accounts.create(H.householdId, {
    name: 'Conta',
    kind: 'ASSET',
    type: 'CHECKING',
    currency: 'EUR',
    openingBalance: '0',
  });
  const submitted = await inbox.submitQr(H.householdId, HUMAN(userId), RAW);
  return { ...H, userId, accountId: account.id, itemId: submitted.id };
}

describe('document inbox review (#231, ADR-0038)', () => {
  it('approving creates one expense with the document amount and marks the item imported', async () => {
    const S = await setup('INBOX-OK');
    const result = await inbox.approve(S.householdId, HUMAN(S.userId), S.itemId, {
      accountId: S.accountId,
      categoryId: S.expenseCategoryId,
      currency: 'EUR',
    });

    const tx = await prisma.transaction.findUnique({ where: { id: result.transactionId } });
    expect(tx?.householdId).toBe(S.householdId);
    // O montante vive nos lançamentos (Posting), não na linha da transação.
    const postings = await prisma.posting.findMany({ where: { transactionId: result.transactionId } });
    expect(postings.some((p) => p.accountId === S.accountId && p.amount.abs().toString() === '123')).toBe(true);
    expect(await prisma.transaction.count({ where: { householdId: S.householdId } })).toBe(1);
    const item = await prisma.documentInboxItem.findUnique({ where: { id: S.itemId } });
    expect(item?.status).toBe('IMPORTED');
  });

  it('approving twice creates still one expense, and the second call is refused', async () => {
    const S = await setup('INBOX-TWICE');
    const body = { accountId: S.accountId, categoryId: S.expenseCategoryId, currency: 'EUR' };
    await inbox.approve(S.householdId, HUMAN(S.userId), S.itemId, body);
    await expect(inbox.approve(S.householdId, HUMAN(S.userId), S.itemId, body)).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.transaction.count({ where: { householdId: S.householdId } })).toBe(1);
  });

  it('another household cannot approve the document and creates nothing', async () => {
    const A = await setup('INBOX-ISO-A');
    const B = await setup('INBOX-ISO-B');
    await expect(
      inbox.approve(B.householdId, HUMAN(B.userId), A.itemId, { accountId: B.accountId, categoryId: B.expenseCategoryId, currency: 'EUR' }),
    ).rejects.toBeInstanceOf(NotFoundException);
    expect(await prisma.transaction.count({ where: { householdId: A.householdId } })).toBe(0);
    expect(await prisma.transaction.count({ where: { householdId: B.householdId } })).toBe(0);
    expect((await prisma.documentInboxItem.findUnique({ where: { id: A.itemId } }))?.status).toBe('PENDING');
  });

  it('another household cannot reject the document', async () => {
    const A = await setup('INBOX-REJ-A');
    const B = await setup('INBOX-REJ-B');
    await expect(inbox.reject(B.householdId, HUMAN(B.userId), A.itemId)).rejects.toBeInstanceOf(NotFoundException);
    expect((await prisma.documentInboxItem.findUnique({ where: { id: A.itemId } }))?.status).toBe('PENDING');
  });

  it('rejecting removes the document from the pending list without touching the finances', async () => {
    const S = await setup('INBOX-REJECT');
    await inbox.reject(S.householdId, HUMAN(S.userId), S.itemId);
    expect((await prisma.documentInboxItem.findUnique({ where: { id: S.itemId } }))?.status).toBe('REJECTED');
    expect(await prisma.transaction.count({ where: { householdId: S.householdId } })).toBe(0);
    const pending = await inbox.list(S.householdId);
    expect(pending.items.map((i) => i.id)).not.toContain(S.itemId);
  });
});
