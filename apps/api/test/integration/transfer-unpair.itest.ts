/** Unpairing transfers (issue #112, phase 1) and the full snapshot kept on cancellation. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { TransferPairingService } from '../../src/modules/finance/transfers/transfer-pairing.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, cards, transactions } = connect();
const ACTOR = newId();
const OTHER_ACTOR = newId();
const pairing = new TransferPairingService(prisma, transactions, new ExchangeRatesService(prisma), cards);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const bankAccount = async (h: string, currency = 'EUR') =>
  (
    await accounts.create(h, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency,
      openingBalance: '1000',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
const balance = async (h: string, id: string) =>
  (await accounts.listWithBalances(h, { role: 'OWNER', personId: null })).find((a) => a.id === id)!.balance;

describe('1. cancellation keeps the full state of the movement (issue #112, item 2)', () => {
  it('the revision written on cancellation holds the fields that describe the movement, not only status and postings', async () => {
    const H = await makeHousehold(prisma, 'SNAP');
    const bank = await bankAccount(H.householdId);
    const id = (
      await transactions.createExpense(H.householdId, {
        accountId: bank,
        categoryId: H.expenseCategoryId,
        amount: '12.50',
        currency: 'EUR',
        date: day('2026-11-10'),
        description: 'Mercearia',
      })
    ).id;
    await prisma.transaction.update({
      where: { id },
      data: { notes: 'nota de teste', tags: ['casa'], bookedDate: day('2026-11-11') },
    });

    await transactions.cancel(H.householdId, id, 'teste de snapshot', undefined);

    const revision = await prisma.transactionRevision.findFirstOrThrow({ where: { transactionId: id }, orderBy: { revision: 'desc' } });
    const previous = revision.previousState as Record<string, unknown>;
    expect(previous).toMatchObject({
      status: 'CLEARED',
      description: 'Mercearia',
      kind: 'EXPENSE',
      notes: 'nota de teste',
      tags: ['casa'],
      provenance: 'MANUAL',
    });
    expect(String(previous.date)).toContain('2026-11-10');
    expect(String(previous.bookedDate)).toContain('2026-11-11');
  });
});

const spend = (
  h: { householdId: string; expenseCategoryId: string },
  accountId: string,
  amount: string,
  date = '2026-11-10',
  currency = 'EUR',
) =>
  transactions
    .createExpense(h.householdId, {
      accountId,
      categoryId: h.expenseCategoryId,
      amount,
      currency,
      date: day(date),
      description: `Saída ${amount}`,
    })
    .then((t) => t.id);
const receive = (
  h: { householdId: string; incomeCategoryId: string },
  accountId: string,
  amount: string,
  date = '2026-11-11',
  currency = 'EUR',
) =>
  transactions
    .createIncome(h.householdId, {
      accountId,
      categoryId: h.incomeCategoryId,
      amount,
      currency,
      date: day(date),
      description: `Entrada ${amount}`,
    })
    .then((t) => t.id);
const statusOf = async (id: string) => (await prisma.transaction.findUniqueOrThrow({ where: { id } })).status;

describe('2. pairing and unpairing a plain transfer between bank accounts (issue #112, item 1)', () => {
  it('unpairing gives back both originals as they were and cancels the transfer, keeping every record', async () => {
    const H = await makeHousehold(prisma, 'UNP-BASIC');
    const a = await bankAccount(H.householdId);
    const b = await bankAccount(H.householdId);
    const debit = await spend(H, a, '100');
    const credit = await receive(H, b, '100');
    const before = { a: await balance(H.householdId, a), b: await balance(H.householdId, b) };

    const { transferId } = await pairing.pair(H.householdId, debit, credit, ACTOR);
    expect(await statusOf(debit)).toBe('CANCELLED');
    expect(await statusOf(credit)).toBe('CANCELLED');
    expect(
      await prisma.transferPair.count({ where: { householdId: H.householdId, transferTransactionId: transferId, reversedAt: null } }),
    ).toBe(1);
    // The list says which movement came from a pairing, so the screen can offer to undo it (FIN-019).
    const listed = async () =>
      (await transactions.list(H.householdId, { role: 'OWNER', personId: null }, {})).items.map((t) => [t.id, t.paired]);
    expect(await listed()).toEqual([[transferId, true]]);

    await pairing.unpair(H.householdId, transferId, 'Par errado, a teste', ACTOR);
    expect((await listed()).map(([, paired]) => paired)).toEqual([false, false]);

    expect(await statusOf(debit)).toBe('CLEARED');
    expect(await statusOf(credit)).toBe('CLEARED');
    expect(await statusOf(transferId)).toBe('CANCELLED');
    expect({ a: await balance(H.householdId, a), b: await balance(H.householdId, b) }).toEqual(before);
    const pair = await prisma.transferPair.findFirstOrThrow({ where: { transferTransactionId: transferId } });
    expect(pair.reversedAt).not.toBeNull();
    expect(pair.reversalReason).toBe('Par errado, a teste');
    // Nothing deleted: the transfer and both originals are still there, with their revisions.
    expect(await prisma.transactionRevision.count({ where: { transactionId: debit } })).toBe(2);
    expect(
      await prisma.auditEvent.count({ where: { householdId: H.householdId, action: 'transfer.unpaired', entityId: transferId } }),
    ).toBe(1);
  });

  it('a second unpairing of the same transfer is refused and writes nothing', async () => {
    const H = await makeHousehold(prisma, 'UNP-TWICE');
    const a = await bankAccount(H.householdId);
    const b = await bankAccount(H.householdId);
    const { transferId } = await pairing.pair(H.householdId, await spend(H, a, '40'), await receive(H, b, '40'));
    await pairing.unpair(H.householdId, transferId, 'primeira vez', ACTOR);

    await expect(pairing.unpair(H.householdId, transferId, 'segunda vez', ACTOR)).rejects.toBeInstanceOf(ConflictException);
    expect(
      await prisma.auditEvent.count({ where: { householdId: H.householdId, action: 'transfer.unpaired', entityId: transferId } }),
    ).toBe(1);
  });

  it('two unpairings at the same time: exactly one succeeds', async () => {
    const H = await makeHousehold(prisma, 'UNP-RACE');
    const a = await bankAccount(H.householdId);
    const b = await bankAccount(H.householdId);
    const { transferId } = await pairing.pair(H.householdId, await spend(H, a, '25'), await receive(H, b, '25'));

    const results = await Promise.allSettled([
      pairing.unpair(H.householdId, transferId, 'um', ACTOR),
      pairing.unpair(H.householdId, transferId, 'dois', ACTOR),
    ]);
    expect(results.filter((r) => r.status === 'fulfilled')).toHaveLength(1);
    expect(
      await prisma.auditEvent.count({ where: { householdId: H.householdId, action: 'transfer.unpaired', entityId: transferId } }),
    ).toBe(1);
  });

  it('another household cannot unpair it, and nothing changes', async () => {
    const H = await makeHousehold(prisma, 'UNP-OWN');
    const O = await makeHousehold(prisma, 'UNP-OTHER');
    const a = await bankAccount(H.householdId);
    const b = await bankAccount(H.householdId);
    const debit = await spend(H, a, '60');
    const { transferId } = await pairing.pair(H.householdId, debit, await receive(H, b, '60'));

    await expect(pairing.unpair(O.householdId, transferId, 'alheio', OTHER_ACTOR)).rejects.toBeInstanceOf(NotFoundException);
    expect(await statusOf(transferId)).toBe('CLEARED');
    expect(await statusOf(debit)).toBe('CANCELLED');
  });
});

describe('what unpairing restores (financial audit, FIN-018)', () => {
  async function paired(label: string) {
    const H = await makeHousehold(prisma, label);
    const a = await bankAccount(H.householdId);
    const b = await bankAccount(H.householdId);
    const debit = await spend(H, a, '25');
    const credit = await receive(H, b, '25');
    const { transferId } = await pairing.pair(H.householdId, debit, credit, ACTOR);
    return { ...H, a, b, debit, credit, transferId };
  }

  it('records one audit event for each original, tied to the unpairing', async () => {
    const W = await paired('UNP-AUDIT');
    await pairing.unpair(W.householdId, W.transferId, 'par errado', ACTOR);

    const events = await prisma.auditEvent.findMany({ where: { householdId: W.householdId, action: 'transaction.restored' } });
    expect(events.map((e) => e.entityId).sort()).toEqual([W.debit, W.credit].sort());
    const unpaired = await prisma.auditEvent.findFirstOrThrow({ where: { householdId: W.householdId, action: 'transfer.unpaired' } });
    expect(events.every((e) => e.correlationId !== null && e.correlationId === unpaired.correlationId)).toBe(true);
  });

  it('refuses to put a movement back on an archived account, and writes nothing', async () => {
    const W = await paired('UNP-ARCH');
    await accounts.archive(W.householdId, W.b);

    await expect(pairing.unpair(W.householdId, W.transferId, 'conta arquivada', ACTOR)).rejects.toBeInstanceOf(BadRequestException);

    expect(await statusOf(W.transferId)).toBe('CLEARED');
    expect(await statusOf(W.debit)).toBe('CANCELLED');
    expect(await statusOf(W.credit)).toBe('CANCELLED');
    expect(await prisma.auditEvent.count({ where: { householdId: W.householdId, action: 'transaction.restored' } })).toBe(0);
  });
});

describe('3. the fee of a transfer is an expense, and pairing writes no exchange rate (issue #112, items 3 and 4)', () => {
  it('a bank fee paired in the same currency becomes an expense of its category; unpairing removes it with the transfer', async () => {
    const H = await makeHousehold(prisma, 'FEE-SAME');
    const a = await bankAccount(H.householdId);
    const b = await bankAccount(H.householdId);
    const debit = await spend(H, a, '100');
    const credit = await receive(H, b, '95');

    const { transferId } = await pairing.pair(H.householdId, debit, credit, ACTOR, undefined, undefined, {
      amount: '5',
      categoryId: H.expenseCategoryId,
    });

    expect(await balance(H.householdId, a)).toBe('900.000000');
    const feePostings = await prisma.posting.findMany({
      where: { categoryId: H.expenseCategoryId, transaction: { id: transferId, status: 'CLEARED' } },
    });
    expect(feePostings.map((p) => p.amount.toFixed(6))).toEqual(['5.000000']);
    expect(await balance(H.householdId, b)).toBe('1095.000000');

    await pairing.unpair(H.householdId, transferId, 'sem tarifa', ACTOR);
    expect(
      await prisma.posting.count({ where: { categoryId: H.expenseCategoryId, transaction: { id: transferId, status: 'CLEARED' } } }),
    ).toBe(0);
  });

  it('refuses a fee that is not smaller than the debit, writing nothing', async () => {
    const H = await makeHousehold(prisma, 'FEE-BAD');
    const a = await bankAccount(H.householdId);
    const b = await bankAccount(H.householdId);
    const debit = await spend(H, a, '100');
    const credit = await receive(H, b, '100');

    await expect(
      pairing.pair(H.householdId, debit, credit, ACTOR, undefined, undefined, { amount: '100', categoryId: H.expenseCategoryId }),
    ).rejects.toBeInstanceOf(BadRequestException);
    expect(await statusOf(debit)).toBe('CLEARED');
  });

  it('a cross-currency pair writes no exchange rate row, so the reporting rates are not touched', async () => {
    const H = await makeHousehold(prisma, 'FX-NORATE');
    const eur = await bankAccount(H.householdId, 'EUR');
    const brl = await bankAccount(H.householdId, 'BRL');
    const debit = await spend(H, eur, '100');
    const credit = await receive(H, brl, '590', '2026-11-11', 'BRL');
    const ratesBefore = await prisma.exchangeRate.count();

    const { transferId } = await pairing.pair(H.householdId, debit, credit, ACTOR);

    expect(await prisma.exchangeRate.count()).toBe(ratesBefore);
    const received = await prisma.posting.findFirst({ where: { transactionId: transferId, accountId: brl, currency: 'BRL' } });
    expect(received?.amount.toFixed(6)).toBe('590.000000');
  });
});

describe('4. what cannot be unpaired in this phase is refused (issue #112, item 1, phase 1 limits)', () => {
  it('a card payment made from a pair is not cancelled directly, and unpairing gives back both originals', async () => {
    const H = await makeHousehold(prisma, 'UNP-CARD');
    const bank = await bankAccount(H.householdId);
    const card = (await cards.create(H.householdId, { name: 'Cartão', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
    const cardAccount = (await prisma.card.findUniqueOrThrow({ where: { id: card } })).accountId;
    const debit = await spend(H, bank, '30');
    const credit = await receive(H, cardAccount, '30');
    const statements = () =>
      prisma.cardStatement.findMany({
        where: { cardId: card },
        orderBy: { closingDate: 'asc' },
        select: { id: true, totalAmount: true, paidAmount: true, status: true },
      });
    const before = await statements();
    const { transferId } = await pairing.pair(H.householdId, debit, credit, ACTOR, undefined, true);

    await expect(transactions.cancel(H.householdId, transferId, 'engano', ACTOR)).rejects.toBeInstanceOf(BadRequestException);
    expect(await statusOf(transferId)).toBe('CLEARED');

    const other = await makeHousehold(prisma, 'UNP-CARD-B');
    await expect(pairing.unpair(other.householdId, transferId, 'alheio', OTHER_ACTOR)).rejects.toBeInstanceOf(NotFoundException);

    await pairing.unpair(H.householdId, transferId, 'par errado', ACTOR);
    expect(await statusOf(transferId)).toBe('CANCELLED');
    expect(await statusOf(debit)).toBe('CLEARED');
    expect(await statusOf(credit)).toBe('CLEARED');
    expect(await balance(H.householdId, bank)).toBe('970.000000');
    expect(await balance(H.householdId, cardAccount)).toBe('30.000000');
    // The payment may have opened the last closed statement; the one the credit was on is as before.
    expect(await statements()).toEqual(expect.arrayContaining(before));
  });

  it('an imported line that was given to the transfer comes back to the original it belonged to', async () => {
    const H = await makeHousehold(prisma, 'UNP-IMP');
    const a = await bankAccount(H.householdId);
    const b = await bankAccount(H.householdId);
    const batch = newId();
    await prisma.importBatch.create({
      data: { id: batch, householdId: H.householdId, format: 'csv', adapter: 'generic-csv', status: 'CONFIRMED' },
    });
    const debit = await spend(H, a, '80');
    const credit = await receive(H, b, '80');
    const recordDebit = newId();
    const recordCredit = newId();
    await prisma.importedRecord.createMany({
      data: [
        { id: recordDebit, batchId: batch, rawData: { line: 'd' }, lineNumber: 1, isImported: true },
        { id: recordCredit, batchId: batch, rawData: { line: 'c' }, lineNumber: 2, isImported: true },
      ],
    });
    await prisma.transaction.update({ where: { id: debit }, data: { importedRecordId: recordDebit } });
    await prisma.transaction.update({ where: { id: credit }, data: { importedRecordId: recordCredit } });

    const { transferId } = await pairing.pair(H.householdId, debit, credit, ACTOR);
    expect((await prisma.importedRecordLink.findUniqueOrThrow({ where: { importedRecordId: recordDebit } })).transactionId).toBe(
      transferId,
    );

    await pairing.unpair(H.householdId, transferId, 'linhas de volta', ACTOR);
    expect((await prisma.importedRecordLink.findUniqueOrThrow({ where: { importedRecordId: recordDebit } })).transactionId).toBe(debit);
    expect((await prisma.importedRecordLink.findUniqueOrThrow({ where: { importedRecordId: recordCredit } })).transactionId).toBe(credit);
  });
});
