/**
 * The two declarations of a confirmation, each overriding only what it says
 * (TRC-006) on a real PostgreSQL. Synthetic data only.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { refusalOf } from './refusal-text';
import { connect, makeHousehold } from './helpers';
import { ImportsService, type PreviewRecord } from '../../src/imports/imports.service';
import { newId } from '../../src/shared/id';

const { prisma, ledger, accounts, cards, transactions } = connect();
const storage = {
  put: () => Promise.resolve(),
  get: () => Promise.resolve(Buffer.from('')),
  delete: () => Promise.resolve(),
  exists: () => Promise.resolve(true),
  checksum: () => Promise.resolve('x'),
};
const imports = new ImportsService(prisma, ledger, storage as never, cards, transactions);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const ROUNDS = 4;
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const MAPPING = { date: 'date', description: 'description', amount: 'amount' };
const csv = (...lines: string[]) => `date,description,amount\n${lines.join('\n')}\n`;
/** A bank account and a card owing 300 on one statement. */
async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  const bank = (
    await accounts.create(H.householdId, {
      name: `Banco ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000',
      openingBalanceDate: day('2026-01-01'),
    })
  ).id;
  const cardId = (await cards.create(H.householdId, { name: 'Cartao sintetico', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
  const cardAccount = (await prisma.card.findUniqueOrThrow({ where: { id: cardId } })).accountId;
  const buy = (amount: string, description: string) =>
    transactions.createExpense(H.householdId, {
      cardId,
      categoryId: H.expenseCategoryId,
      amount,
      currency: 'EUR',
      date: day('2026-11-04'),
      description,
    });
  const statementId = (await buy('300', 'Compra sintetica')).cardStatementId!;
  const load = (accountId: string, ...lines: string[]) =>
    imports.createBatch(H.householdId, { accountId, filename: 'synthetic.csv', content: csv(...lines), mapping: MAPPING });
  const payLine = (record: PreviewRecord) => ({
    recordId: record.id,
    cardLine: 'PAYMENT' as const,
    paymentFromAccountId: bank,
    statementId,
  });
  const manualPayment = () =>
    transactions.payCardStatement(H.householdId, {
      cardId,
      fromAccountId: bank,
      amount: '100',
      date: day('2026-11-24'),
      statementId,
    });
  /** Active movements that took this exact amount out of (or into) an account. */
  const moved = (accountId: string, amount: string) =>
    prisma.posting.count({
      where: { accountId, amount, transaction: { householdId: H.householdId, status: { not: 'CANCELLED' } } },
    });
  return { ...H, bank, cardId, cardAccount, statementId, buy, load, payLine, manualPayment, moved };
}

const overrides = (householdId: string) =>
  prisma.auditEvent.count({ where: { householdId, action: 'import.duplicate_overridden' } });

describe('"not that recorded movement" never overrides an imported line (TRC-006)', () => {
  it('two previews of one bank line with a recorded card payment book it once', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      const W = await world(`DECL-BANK-${round}`);
      await W.manualPayment();
      const line = '2026-11-24,Transferencia,-100.00';
      const batches = [await W.load(W.bank, line), await W.load(W.bank, line)];

      const results = await Promise.all(
        batches.map((b) =>
          imports.confirm(W.householdId, b.batchId, [
            { recordId: b.records[0]!.id, categoryId: W.expenseCategoryId, notRecordedMovement: true },
          ]),
        ),
      );

      // The manual payment and one expense. Second batch has exact duplicate (descarded).
      expect(await W.moved(W.bank, '-100')).toBe(2);
      expect(results.map((r) => r.imported).sort()).toEqual([0, 1]);
      // TRC-013 (D9): exact duplicates are silently discarded to skippedLines, not errors
      expect(results.flatMap((r) => r.skippedLines)).toHaveLength(1);
      expect(results.flatMap((r) => r.skippedLines)[0]!.reason).toEqual(expect.objectContaining({ code: 'IMPORT_REASON_ALREADY_IMPORTED' }));
      expect(await overrides(W.householdId)).toBe(1);
    }
  });

  it('"it repeats an imported line" does not answer the recorded card payment', async () => {
    const W = await world('DECL-REPEAT');
    await W.manualPayment();
    const batch = await W.load(W.bank, '2026-11-24,Transferencia,-100.00');

    const result = await imports.confirm(W.householdId, batch.batchId, [
      { recordId: batch.records[0]!.id, categoryId: W.expenseCategoryId, separateMovement: true },
    ]);

    expect(result.imported).toBe(0);
    expect(result.errors[0]!.message).toMatch(/^Possível duplicado de movimento registado:/);
    expect(await W.moved(W.bank, '-100')).toBe(1);
  });

  it('a card payment line needs each declaration for its own refusal', async () => {
    const W = await world('DECL-CARD');
    const line = '2026-11-24,Pagamento sintetico,100.00';
    const [first, second] = [await W.load(W.cardAccount, line), await W.load(W.cardAccount, line)];
    await imports.confirm(W.householdId, first.batchId, [W.payLine(first.records[0]!)]);
    await W.manualPayment();
    const pay = async (declarations: { separateMovement?: boolean; notRecordedMovement?: boolean }) =>
      imports.confirm(W.householdId, second.batchId, [{ ...W.payLine(second.records[0]!), ...declarations }]);

    expect((await pay({ notRecordedMovement: true })).errors[0]!.message).toMatch(/^Possível duplicado de linha importada:/);
    expect((await pay({ separateMovement: true })).errors[0]!.message).toMatch(/^Possível duplicado de movimento registado:/);
    expect(await W.moved(W.bank, '-100')).toBe(2);
    expect(await pay({ separateMovement: true, notRecordedMovement: true })).toMatchObject({ imported: 1 });
    expect(await W.moved(W.bank, '-100')).toBe(3);
    expect(await overrides(W.householdId)).toBe(1);
  });
});

describe('a declaration that overrode nothing is still recorded (REM-004)', () => {
  const audits = (householdId: string) =>
    prisma.auditEvent.findMany({
      where: { householdId, action: { in: ['import.duplicate_declared', 'import.duplicate_overridden'] } },
      select: { action: true, entityType: true, entityId: true, reason: true },
    });

  it.each([{ separateMovement: true }, { notRecordedMovement: true }, { separateMovement: true, notRecordedMovement: true }])(
    'audits a booked line once: %o',
    async (declarations) => {
      const W = await world('DECL-ONLY');
      const batch = await W.load(W.bank, '2026-11-10,Loja sintetica,-25.00');
      const recordId = batch.records[0]!.id;

      await imports.confirm(W.householdId, batch.batchId, [{ recordId, categoryId: W.expenseCategoryId, ...declarations }]);

      expect(await audits(W.householdId)).toEqual([
        { action: 'import.duplicate_declared', entityType: 'ImportBatch', entityId: batch.batchId, reason: `importedRecord=${recordId}` },
      ]);
    },
  );

  it('audits a declared card payment line once', async () => {
    const W = await world('DECL-ONLY-CARD');
    const batch = await W.load(W.cardAccount, '2026-11-24,Pagamento sintetico,100.00');

    await imports.confirm(W.householdId, batch.batchId, [{ ...W.payLine(batch.records[0]!), notRecordedMovement: true }]);

    expect((await audits(W.householdId)).map((a) => a.action)).toEqual(['import.duplicate_declared']);
  });

  it('audits nothing when nothing is booked, or nothing is declared', async () => {
    const W = await world('DECL-ONLY-NONE');
    const batch = await W.load(W.bank, '2026-11-10,Loja sintetica,-25.00');
    const recordId = batch.records[0]!.id;

    // Refused after the duplicate checks: a category of income for money out.
    const income = await prisma.category.create({
      data: { id: newId(), householdId: W.householdId, name: 'Receita sintetica', type: 'INCOME' },
    });
    const refused = await imports.confirm(W.householdId, batch.batchId, [{ recordId, categoryId: income.id, separateMovement: true }]);
    expect(refused.imported).toBe(0);
    expect(await audits(W.householdId)).toEqual([]);

    await imports.confirm(W.householdId, batch.batchId, [{ recordId, categoryId: W.expenseCategoryId }]);
    expect(await audits(W.householdId)).toEqual([]);
  });
});

describe('a movement recorded after the preview (TRC-013, D9)', () => {
  const LINE = '2026-11-10,Loja sintetica,-25.00';
  const manual = (W: Awaited<ReturnType<typeof world>>, date: string) =>
    transactions.createExpense(W.householdId, {
      accountId: W.bank,
      categoryId: W.expenseCategoryId,
      amount: '25',
      currency: 'EUR',
      date: day(date),
      description: 'Despesa manual',
    });

  it('refuses the line until the person says it is another movement, and audits that', async () => {
    const W = await world('DECL-D9');
    const batch = await W.load(W.bank, LINE);
    await manual(W, '2026-11-13');
    const choice = { recordId: batch.records[0]!.id, categoryId: W.expenseCategoryId };

    for (const declarations of [{}, { separateMovement: true }]) {
      const refused = await imports.confirm(W.householdId, batch.batchId, [{ ...choice, ...declarations }]);
      expect(refused.errors[0]!.message).toMatch(/^Possível duplicado de movimento registado: depois desta pré-visualização/);
    }
    expect(await W.moved(W.bank, '-25')).toBe(1);
    expect(await overrides(W.householdId)).toBe(0);

    expect(await imports.confirm(W.householdId, batch.batchId, [{ ...choice, notRecordedMovement: true }])).toMatchObject({ imported: 1 });
    expect(await overrides(W.householdId)).toBe(1);
  });

  it('does not refuse a movement cancelled after the preview, or one four days away', async () => {
    for (const [label, before, after, cancel] of [
      ['CANCELLED', null, '2026-11-10', true],
      ['FAR', null, '2026-11-14', false],
    ] as const) {
      const W = await world(`DECL-D9-${label}`);
      if (before) await manual(W, before);
      const batch = await W.load(W.bank, LINE);
      if (after) {
        const created = await manual(W, after);
        if (cancel) await transactions.cancel(W.householdId, created.id, 'sintetico');
      }
      expect(
        await imports.confirm(W.householdId, batch.batchId, [{ recordId: batch.records[0]!.id, categoryId: W.expenseCategoryId }]),
      ).toMatchObject({ imported: 1, errors: [] });
    }
  });

  it('never refuses what this same confirmation created', async () => {
    const W = await world('DECL-D9-SAME');
    const batch = await W.load(W.bank, LINE, LINE);
    expect(
      await imports.confirm(
        W.householdId,
        batch.batchId,
        batch.records.map((r) => ({ recordId: r.id, categoryId: W.expenseCategoryId })),
      ),
    ).toMatchObject({ imported: 2, errors: [] });
  });
});

describe('a movement recorded before the preview is a possible duplicate too (IMP-010)', () => {
  const LINE = '2026-11-10,Loja sintetica,-25.00';
  const manual = (W: Awaited<ReturnType<typeof world>>, date: string, amount = '25') =>
    transactions.createExpense(W.householdId, {
      accountId: W.bank,
      categoryId: W.expenseCategoryId,
      amount,
      currency: 'EUR',
      date: day(date),
      description: 'Despesa manual',
    });

  it('refuses the line the preview flagged until the person says it is another movement, and audits that', async () => {
    const W = await world('DECL-IMP010');
    await manual(W, '2026-11-10');
    const batch = await W.load(W.bank, LINE);
    const choice = { recordId: batch.records[0]!.id, categoryId: W.expenseCategoryId };

    for (const declarations of [{}, { separateMovement: true }]) {
      const refused = await imports.confirm(W.householdId, batch.batchId, [{ ...choice, ...declarations }]);
      expect(refused.errors[0]!.message).toMatch(/^Possível duplicado de movimento registado: nesta conta há um movimento/);
      expect(refused.imported).toBe(0);
    }
    expect(await W.moved(W.bank, '-25')).toBe(1);
    expect(await overrides(W.householdId)).toBe(0);

    expect(await imports.confirm(W.householdId, batch.batchId, [{ ...choice, notRecordedMovement: true }])).toMatchObject({ imported: 1 });
    expect(await W.moved(W.bank, '-25')).toBe(2);
    expect(await overrides(W.householdId)).toBe(1);
  });

  it('flags both edges of the ±3 day window the same way', async () => {
    const W = await world('DECL-IMP010-EDGE');
    await manual(W, '2026-11-07');
    const batch = await W.load(W.bank, '2026-11-04,Loja sintetica,-25.00', LINE);
    const choices = batch.records.map((r) => ({ recordId: r.id, categoryId: W.expenseCategoryId }));
    const result = await imports.confirm(W.householdId, batch.batchId, choices);
    expect(result.imported).toBe(0);
    expect(result.errors).toHaveLength(2);
    expect(result.errors.every((e) => /^Possível duplicado de movimento registado:/.test(e.message))).toBe(true);
  });

  it('does not flag a movement that is cancelled, four days away, or in another amount or account', async () => {
    const W = await world('DECL-IMP010-NOT');
    const cancelled = await manual(W, '2026-11-10');
    await transactions.cancel(W.householdId, cancelled.id, 'sintetico');
    await manual(W, '2026-11-14');
    await manual(W, '2026-11-10', '26');
    const batch = await W.load(W.bank, LINE);
    expect(
      await imports.confirm(W.householdId, batch.batchId, [{ recordId: batch.records[0]!.id, categoryId: W.expenseCategoryId }]),
    ).toMatchObject({ imported: 1, errors: [] });
  });

  it('a movement that already holds a line of this account is not a possible duplicate of another', async () => {
    const W = await world('DECL-IMP010-HELD');
    const first = await W.load(W.bank, LINE);
    await imports.confirm(W.householdId, first.batchId, [{ recordId: first.records[0]!.id, categoryId: W.expenseCategoryId }]);
    const second = await W.load(W.bank, '2026-11-11,Loja sintetica,-25.00');
    expect(
      await imports.confirm(W.householdId, second.batchId, [{ recordId: second.records[0]!.id, categoryId: W.expenseCategoryId }]),
    ).toMatchObject({ imported: 1, errors: [] });
  });
});

describe('linking has a date window (TRC-019)', () => {
  it('links a movement five days away, either side, and refuses six with the reason', async () => {
    for (const [date, linked] of [
      ['2026-11-05', true],
      ['2026-11-15', true],
      ['2026-11-04', false],
      ['2026-11-16', false],
    ] as const) {
      const W = await world(`DECL-LINK-${date}`);
      const movement = await transactions.createExpense(W.householdId, {
        accountId: W.bank,
        categoryId: W.expenseCategoryId,
        amount: '9',
        currency: 'EUR',
        date: day(date),
        description: 'Despesa manual',
      });
      const batch = await W.load(W.bank, '2026-11-10,Linha sintetica,-9.00');

      const result = await imports.confirm(W.householdId, batch.batchId, [
        { recordId: batch.records[0]!.id, linkToTransactionId: movement.id },
      ]);

      expect(result.imported).toBe(linked ? 1 : 0);
      if (!linked) expect(result.errors[0]!.message).toMatch(/mais de 5 dias/);
    }
  });
});

describe('what became of each line of a past import (TRC-008)', () => {
  it('says which lines were imported and the movement of each, own or linked, with its status', async () => {
    const W = await world('DECL-HISTORY');
    const payment = await W.manualPayment();
    const bank = await W.load(
      W.bank,
      '2026-11-10,Loja A,-11.00',
      '2026-11-24,Debito cartao,-100.00',
      '2026-11-12,Loja B,-12.00',
    );
    const card = await W.load(W.cardAccount, '2026-11-24,Pagamento sintetico,100.00');
    await imports.confirm(W.householdId, card.batchId, [
      { recordId: card.records[0]!.id, cardLine: 'PAYMENT', linkToTransactionId: payment.id },
    ]);
    await imports.confirm(W.householdId, bank.batchId, [
      { recordId: bank.records[0]!.id, categoryId: W.expenseCategoryId },
      // The movement already holds the card line: this one is a link of its own.
      { recordId: bank.records[1]!.id, linkToTransactionId: payment.id },
    ]);
    const own = await prisma.transaction.findFirstOrThrow({
      where: { householdId: W.householdId, importedRecordId: bank.records[0]!.id },
    });
    await transactions.cancel(W.householdId, own.id, 'sintetico');

    const read = await imports.getPreview(W.householdId, bank.batchId, { role: 'OWNER', personId: null });

    expect(read.records.map((r) => r.destination)).toEqual([
      { imported: true, transaction: { id: own.id, status: 'CANCELLED' }, refusal: null },
      { imported: true, transaction: { id: payment.id, status: expect.not.stringMatching('CANCELLED') }, refusal: null },
      { imported: false, transaction: null, refusal: null },
    ]);
    const stranger = await makeHousehold(prisma, 'DECL-HISTORY-OTHER');
    await expect(await refusalOf(imports.getPreview(stranger.householdId, bank.batchId, { role: 'OWNER', personId: null }))).toContain('Importação não encontrada.');
  });
});
