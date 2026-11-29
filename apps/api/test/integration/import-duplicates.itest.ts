/**
 * One duplicate rule for preview and confirmation (QA-001 IMP-001, TRC-004,
 * IMP-002, IMP-008) against a real PostgreSQL. Synthetic data only. The
 * confirmation bodies are built the way apps/web/src/pages/ImportPage.tsx and
 * CardLineChoice.tsx build them.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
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

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const MAPPING = { date: 'date', description: 'description', amount: 'amount' };
const COFFEE = '2026-11-03,Cafe sintetico,-2.50';
const csv = (...lines: string[]) => `date,description,amount\n${lines.join('\n')}\n`;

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
  return { ...H, bank };
}

const load = (householdId: string, accountId: string, content: string, mapping: Record<string, string> = MAPPING) =>
  imports.createBatch(householdId, {
    accountId,
    filename: 'synthetic.csv',
    content,
    mapping: mapping as unknown as Parameters<ImportsService['createBatch']>[1]['mapping'],
  });

/**
 * ImportPage: `selected` keeps the order in which lines were ticked, and a
 * ticked line shown as "Duplicado" carries `separateMovement`.
 */
const webBody = (records: PreviewRecord[], tickedInOrder: PreviewRecord[], categoryId: string) =>
  tickedInOrder.map(({ id }) => ({
    recordId: id,
    categoryId,
    ...(records.find((r) => r.id === id)?.verdict === 'EXACT' ? { separateMovement: true } : {}),
  }));

const expenses = (householdId: string, accountId: string) =>
  prisma.transaction.count({
    where: { householdId, kind: 'EXPENSE', status: { not: 'CANCELLED' }, postings: { some: { accountId } } },
  });

describe('equal lines (IMP-001)', () => {
  it('does not call two equal lines of a first statement already imported', async () => {
    const W = await world('DUP-FIRST');
    const preview = await load(W.householdId, W.bank, csv(COFFEE, COFFEE));
    expect(preview.records.map((r) => r.verdict)).not.toContain('EXACT');
  });

  it('marks as many lines as already imported as the account holds, and no more', async () => {
    const W = await world('DUP-OVERLAP');
    const first = await load(W.householdId, W.bank, csv(COFFEE, COFFEE));
    // Through the API without the flag, so that the base holds the two coffees.
    await imports.confirm(
      W.householdId,
      first.batchId,
      first.records.map((r) => ({ recordId: r.id, categoryId: W.expenseCategoryId })),
    );
    expect(await expenses(W.householdId, W.bank)).toBe(2);

    const longer = await load(W.householdId, W.bank, csv(COFFEE, COFFEE, COFFEE));

    expect(longer.records.map((r) => r.verdict === 'EXACT')).toEqual([true, true, false]);
    const fresh = longer.records.filter((r) => r.verdict !== 'EXACT');
    await imports.confirm(W.householdId, longer.batchId, webBody(longer.records, fresh, W.expenseCategoryId));
    expect(await expenses(W.householdId, W.bank)).toBe(3);
  });
});

describe('selection order (TRC-004)', () => {
  it.each([
    ['top to bottom', [0, 1]],
    ['bottom to top', [1, 0]],
  ])('imports both equal lines ticked %s', async (_name, order) => {
    const W = await world('DUP-ORDER');
    const preview = await load(W.householdId, W.bank, csv(COFFEE, COFFEE));

    const result = await imports.confirm(
      W.householdId,
      preview.batchId,
      webBody(preview.records, order.map((i) => preview.records[i]!), W.expenseCategoryId),
    );

    expect(result).toMatchObject({ imported: 2, skipped: 0, errors: [] });
    expect(await expenses(W.householdId, W.bank)).toBe(2);
  });
});

describe('repeated bank identifier (IMP-002)', () => {
  const WITH_ID = { ...MAPPING, externalId: 'ref' };
  const file = (...lines: string[]) => `date,description,amount,ref\n${lines.join('\n')}\n`;

  it('does not drop different lines that share an identifier inside one file', async () => {
    const W = await world('DUP-ID-FILE');
    const preview = await load(
      W.householdId,
      W.bank,
      file('2026-11-02,Loja A,-5.00,DOC-1', '2026-11-09,Loja B,-6.00,DOC-1', '2026-11-16,Loja C,-7.00,DOC-1'),
      WITH_ID,
    );
    expect(preview.records.map((r) => r.verdict)).toEqual(['NEW', 'NEW', 'NEW']);

    const result = await imports.confirm(
      W.householdId,
      preview.batchId,
      webBody(preview.records, preview.records, W.expenseCategoryId),
    );

    expect(result).toMatchObject({ imported: 3, skipped: 0, errors: [] });
    expect(await expenses(W.householdId, W.bank)).toBe(3);
  });

  it('does not call a line of another value already imported because the identifier repeats', async () => {
    const W = await world('DUP-ID-LATER');
    const first = await load(W.householdId, W.bank, file('2026-11-02,Loja A,-5.00,DOC-2'), WITH_ID);
    await imports.confirm(W.householdId, first.batchId, webBody(first.records, first.records, W.expenseCategoryId));

    const later = await load(W.householdId, W.bank, file('2026-11-20,Loja B,-9.00,DOC-2'), WITH_ID);

    expect(later.records[0]!.verdict).not.toBe('EXACT');
  });
});

describe('card payment lines (IMP-008)', () => {
  /** A card owing 300 on one statement, and a card statement file with a payment of 100. */
  async function cardWorld(label: string) {
    const W = await world(label);
    const cardId = (await cards.create(W.householdId, { name: 'Cartao sintetico', currency: 'EUR', closingDay: 20, dueDay: 28 })).id;
    const cardAccount = (await prisma.card.findUniqueOrThrow({ where: { id: cardId } })).accountId;
    const purchase = await transactions.createExpense(W.householdId, {
      cardId,
      categoryId: W.expenseCategoryId,
      amount: '300',
      currency: 'EUR',
      date: day('2026-11-04'),
      description: 'Compra sintetica',
    });
    const content = csv('2026-11-24,Pagamento sintetico,100.00');
    // CardLineChoice.cardSelection, with "Confirmo que não é um movimento já registado" unticked.
    const body = (record: PreviewRecord) => [
      {
        recordId: record.id,
        cardLine: 'PAYMENT' as const,
        paymentFromAccountId: W.bank,
        statementId: purchase.cardStatementId!,
      },
    ];
    const payments = () =>
      prisma.transaction.count({ where: { householdId: W.householdId, kind: 'CARD_PAYMENT', status: { not: 'CANCELLED' } } });
    return { ...W, cardAccount, content, body, payments };
  }

  it('does not pay again when the same card line is loaded a second time', async () => {
    const W = await cardWorld('DUP-PAY');
    const first = await load(W.householdId, W.cardAccount, W.content);
    await imports.confirm(W.householdId, first.batchId, W.body(first.records[0]!));
    expect(await W.payments()).toBe(1);

    const again = await load(W.householdId, W.cardAccount, W.content);
    expect(again.records[0]!.verdict).toBe('EXACT');
    const result = await imports.confirm(W.householdId, again.batchId, W.body(again.records[0]!));

    expect(await W.payments()).toBe(1);
    expect(result.imported).toBe(0);
    expect(result.errors).toHaveLength(1);
  });

  it('pays once when two previews of the same card line are confirmed together', async () => {
    const W = await cardWorld('DUP-PAY-RACE');
    const batches = [
      await load(W.householdId, W.cardAccount, W.content),
      await load(W.householdId, W.cardAccount, W.content),
    ];

    const results = await Promise.all(
      batches.map((b) => imports.confirm(W.householdId, b.batchId, W.body(b.records[0]!))),
    );

    expect(await W.payments()).toBe(1);
    expect(results.map((r) => r.imported).sort()).toEqual([0, 1]);
    expect(results.flatMap((r) => r.errors)).toHaveLength(1);
  });
});

describe('both phases compare the same way (IMP-012)', () => {
  it('does not call two different non-Latin descriptions the same line', async () => {
    const W = await world('DUP-SCRIPT');
    const preview = await load(W.householdId, W.bank, csv('2026-11-03,Магазин,-2.50', '2026-11-03,Аптека,-2.50'));
    await imports.confirm(W.householdId, preview.batchId, webBody(preview.records, [preview.records[0]!], W.expenseCategoryId));

    const other = await load(W.householdId, W.bank, csv('2026-11-03,Аптека,-2.50'));

    expect(other.records[0]!.verdict).not.toBe('EXACT');
  });

  it('refuses at confirmation exactly the line the preview calls imported, punctuation apart', async () => {
    const W = await world('DUP-PUNCT');
    const first = await load(W.householdId, W.bank, csv('2026-11-03,Café sintético,-2.50'));
    await imports.confirm(W.householdId, first.batchId, webBody(first.records, first.records, W.expenseCategoryId));

    const again = await load(W.householdId, W.bank, csv('2026-11-03,CAFE - SINTETICO!,-2.50'));
    expect(again.records[0]!.verdict).toBe('EXACT');
    const result = await imports.confirm(W.householdId, again.batchId, [
      { recordId: again.records[0]!.id, categoryId: W.expenseCategoryId },
    ]);

    expect(result.imported).toBe(0);
    expect(await expenses(W.householdId, W.bank)).toBe(1);
  });
});

describe('one movement is proposed to one line (TRC-014)', () => {
  it('offers a recorded movement to only one of two equal lines', async () => {
    const W = await world('DUP-ONE');
    await transactions.createExpense(W.householdId, {
      accountId: W.bank,
      categoryId: W.expenseCategoryId,
      amount: '2.50',
      currency: 'EUR',
      date: day('2026-11-03'),
      description: 'Lancamento manual sintetico',
    });

    const preview = await load(W.householdId, W.bank, csv(COFFEE, COFFEE));

    expect(preview.records.filter((r) => r.linkCandidate !== null)).toHaveLength(1);
  });
});
