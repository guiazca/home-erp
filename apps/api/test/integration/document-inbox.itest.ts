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

describe('a document whose purchase is already recorded (financial audit, FIN-007)', () => {
  /** The statement brought the purchase two days after the invoice date. */
  async function recorded(label: string) {
    const S = await setup(label);
    const movement = await transactions.createExpense(S.householdId, {
      accountId: S.accountId,
      categoryId: S.expenseCategoryId,
      amount: '123.00',
      currency: 'EUR',
      date: new Date('2026-12-03T00:00:00.000Z'),
      description: 'Compra no extrato',
    });
    const body = { accountId: S.accountId, categoryId: S.expenseCategoryId, currency: 'EUR' };
    const count = () => prisma.transaction.count({ where: { householdId: S.householdId } });
    const status = async () => (await prisma.documentInboxItem.findUniqueOrThrow({ where: { id: S.itemId } })).status;
    return { S, movement, body, count, status };
  }

  it('offers the movement and refuses a silent second expense', async () => {
    const r = await recorded('INBOX-SIMILAR');

    expect((await inbox.similar(r.S.householdId, r.S.itemId, r.body)).map((m) => m.id)).toEqual([r.movement.id]);
    await expect(inbox.approve(r.S.householdId, HUMAN(r.S.userId), r.S.itemId, r.body)).rejects.toMatchObject({
      response: { messageCode: 'DOCUMENT_SIMILAR_MOVEMENT' },
    });
    expect(await r.count()).toBe(1);
    expect(await r.status()).toBe('PENDING');
  });

  it('linking closes the document without booking anything, and the movement is not offered again', async () => {
    const r = await recorded('INBOX-LINK');

    const result = await inbox.approve(r.S.householdId, HUMAN(r.S.userId), r.S.itemId, {
      ...r.body,
      linkToTransactionId: r.movement.id,
    });

    expect(result.transactionId).toBe(r.movement.id);
    expect(await r.count()).toBe(1);
    expect(await r.status()).toBe('IMPORTED');
    const second = await inbox.submitQr(
      r.S.householdId,
      HUMAN(r.S.userId),
      RAW.replace('G:FT SINT/1', 'G:FT SINT/2').replace('H:ATSINT-1', 'H:ATSINT-2'),
    );
    expect(await inbox.similar(r.S.householdId, second.id, r.body)).toEqual([]);
  });

  it('books a second expense when the person says it is another one', async () => {
    const r = await recorded('INBOX-SEPARATE');

    await inbox.approve(r.S.householdId, HUMAN(r.S.userId), r.S.itemId, { ...r.body, separateMovement: true });

    expect(await r.count()).toBe(2);
  });

  it('refuses a link to a movement of another household', async () => {
    const r = await recorded('INBOX-LINK-A');
    const other = await recorded('INBOX-LINK-B');

    await expect(
      inbox.approve(r.S.householdId, HUMAN(r.S.userId), r.S.itemId, { ...r.body, linkToTransactionId: other.movement.id }),
    ).rejects.toMatchObject({ response: { messageCode: 'DOCUMENT_LINK_NOT_SIMILAR' } });
    expect(await r.status()).toBe('PENDING');
    expect(await inbox.similar(r.S.householdId, r.S.itemId, { accountId: other.S.accountId })).toEqual([]);
  });
});

describe('approval registers the durable products of the purchase (garantias)', () => {
  it('creates the products with the expense, dated from the document, and leaves the rest out', async () => {
    const S = await setup('INBOX-PROD-OK');
    const result = await inbox.approve(S.householdId, HUMAN(S.userId), S.itemId, {
      accountId: S.accountId,
      categoryId: S.expenseCategoryId,
      currency: 'EUR',
      products: [
        {
          name: 'Máquina de lavar',
          brand: 'Marca',
          warranties: [{ kind: 'LEGAL', startDate: '2026-12-01', endDate: '2029-12-01' }],
        },
      ],
    });
    const products = await prisma.warrantyProduct.findMany({
      where: { householdId: S.householdId },
      include: { warranties: true },
    });
    expect(products).toHaveLength(1);
    expect(result.productIds).toEqual([products[0]?.id]);
    expect(products[0]?.transactionId).toBe(result.transactionId);
    expect(products[0]?.purchaseDate?.toISOString().slice(0, 10)).toBe('2026-12-01');
    expect(products[0]?.warranties).toHaveLength(1);
    expect(products[0]?.warranties[0]?.householdId).toBe(S.householdId);
  });

  it('a product with a warranty that ends before it starts refuses the whole approval', async () => {
    const S = await setup('INBOX-PROD-BAD');
    await expect(
      inbox.approve(S.householdId, HUMAN(S.userId), S.itemId, {
        accountId: S.accountId,
        categoryId: S.expenseCategoryId,
        currency: 'EUR',
        products: [{ name: 'Torradeira', warranties: [{ kind: 'LEGAL', startDate: '2027-01-01', endDate: '2026-01-01' }] }],
      }),
    ).rejects.toMatchObject({ response: { messageCode: 'WARRANTY_END_BEFORE_START' } });
    expect(await prisma.transaction.count({ where: { householdId: S.householdId } })).toBe(0);
    expect(await prisma.warrantyProduct.count({ where: { householdId: S.householdId } })).toBe(0);
    expect((await prisma.documentInboxItem.findUnique({ where: { id: S.itemId } }))?.status).toBe('PENDING');
  });
});
