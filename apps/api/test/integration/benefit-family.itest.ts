/** Family use of benefit cards: statement import, monthly report and concurrency. Synthetic data only. */
import { mkdtempSync } from 'node:fs';
import { refusalOf } from './refusal-text';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { BenefitCardsService } from '../../src/modules/finance/benefit-cards/benefit-cards.service';
import { ImportsService } from '../../src/modules/finance/imports/imports.service';
import { FilesystemStorage } from '../../src/platform/storage/filesystem-storage';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { PeopleService } from '../../src/platform/people/people.service';

const { prisma, ledger, accounts, transactions, cards } = connect();
const benefits = new BenefitCardsService(prisma, ledger, accounts);
const imports = new ImportsService(prisma, ledger, new FilesystemStorage(mkdtempSync(join(tmpdir(), 'benefit-it-'))), cards, transactions);
const reports = new ReportsService(prisma, new ExchangeRatesService(prisma));
const people = new PeopleService(prisma);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOV = day('2026-11-15');
const card = async (h: string, opening = '0', holderPersonId?: string) =>
  (
    await benefits.create(h, {
      name: `Cartão ${Math.random().toString(36).slice(2, 8)}`,
      currency: 'EUR',
      openingBalance: opening,
      openingBalanceDate: day('2026-01-01'),
      holderPersonId,
    })
  ).id;
const balance = async (h: string, id: string) =>
  (await accounts.listWithBalances(h, { role: 'OWNER', personId: null })).find((a) => a.id === id)!.balance;

const STATEMENT = [
  'date;description;amount',
  '2026-11-03;Carregamento ficticio;180.00',
  '2026-11-05;Supermercado ficticio;-42.50',
  '2026-11-06;Cafe ficticio;-2.50',
  '2026-11-06;Cafe ficticio;-2.50',
].join('\n');
const upload = (h: string, accountId: string, content = STATEMENT) =>
  imports.createBatch(h, {
    accountId,
    filename: 'extrato.csv',
    content,
    mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' },
  });
type Preview = Awaited<ReturnType<typeof upload>>;
/** The person confirms every line: positives as top-ups, the rest as expenses. */
const choices = (preview: Preview, categoryId: string) =>
  preview.records.map((r) =>
    r.amount!.startsWith('-') ? { recordId: r.id, categoryId } : { recordId: r.id, benefitKind: 'TOP_UP' as const },
  );

describe('manual statement import into a benefit card', () => {
  it('creates top-ups and purchases, keeps repeated lines of one file, and preserves the originals', async () => {
    const H = await makeHousehold(prisma, 'BIMP-1');
    const id = await card(H.householdId);
    const preview = await upload(H.householdId, id);
    const originals = () =>
      prisma.importedRecord.findMany({
        where: { batchId: preview.batchId },
        orderBy: { lineNumber: 'asc' },
        select: { rawData: true, parsedAmount: true, parsedDescription: true },
      });
    const before = await originals();

    const result = await imports.confirm(H.householdId, preview.batchId, choices(preview, H.expenseCategoryId));

    expect(result).toEqual({ imported: 4, skipped: 0, errors: [], skippedLines: [] }); // two identical coffees are two coffees
    expect(await balance(H.householdId, id)).toBe('132.500000');
    expect(await originals()).toEqual(before);
    const month = await reports.monthly(H.householdId, NOV, { role: 'OWNER', personId: null });
    expect([month.income, month.expenses]).toEqual(['0.000000', '47.500000']);
    expect(await prisma.fileObject.count({ where: { householdId: H.householdId } })).toBe(1);
  });

  it('importing the same statement again never moves the balance, even when every line is confirmed', async () => {
    const H = await makeHousehold(prisma, 'BIMP-2');
    const id = await card(H.householdId);
    const first = await upload(H.householdId, id);
    await imports.confirm(H.householdId, first.batchId, choices(first, H.expenseCategoryId));

    const again = await upload(H.householdId, id);
    expect(again.records.every((r) => r.verdict === 'EXACT')).toBe(true);
    const result = await imports.confirm(H.householdId, again.batchId, choices(again, H.expenseCategoryId));

    // Nothing is booked; exact duplicates are silently discarded (TRC-013/D9).
    expect(result).toMatchObject({ imported: 0, skipped: 4, errors: [] });
    expect(result.skippedLines).toHaveLength(4);
    expect(result.skippedLines.map((l) => l.reason)).toEqual(Array(4).fill({ code: 'IMPORT_REASON_ALREADY_IMPORTED' }));
    expect(await balance(H.householdId, id)).toBe('132.500000');
  });

  it('two confirmations of the same file at the same time load it once', async () => {
    const H = await makeHousehold(prisma, 'BIMP-3');
    const id = await card(H.householdId);
    const [a, b] = await Promise.all([upload(H.householdId, id), upload(H.householdId, id)]);

    await Promise.all([a, b].map((p) => imports.confirm(H.householdId, p!.batchId, choices(p!, H.expenseCategoryId))));

    expect(await prisma.transaction.count({ where: { householdId: H.householdId, kind: 'BENEFIT_LOAD' } })).toBe(1);
    expect(await prisma.transaction.count({ where: { householdId: H.householdId, description: 'Cafe ficticio' } })).toBe(2);
    expect(await balance(H.householdId, id)).toBe('132.500000');
  });

  it('an overlapping later export adds only the genuinely new identical line', async () => {
    const H = await makeHousehold(prisma, 'BIMP-OVERLAP');
    const id = await card(H.householdId, '100');
    const coffee = '2026-11-06;Cafe ficticio;-2.50';
    const load = async (lines: string[]) => {
      const preview = await upload(H.householdId, id, ['date;description;amount', ...lines].join('\n'));
      return imports.confirm(H.householdId, preview.batchId, choices(preview, H.expenseCategoryId));
    };

    expect(await load([coffee])).toMatchObject({ imported: 1, skipped: 0 });
    expect(await load([coffee, coffee])).toMatchObject({ imported: 1, skipped: 1 });
    expect(await load([coffee, coffee])).toMatchObject({ imported: 0, skipped: 2 });
    expect(await load([coffee])).toMatchObject({ imported: 0, skipped: 1 });
    expect(await balance(H.householdId, id)).toBe('95.000000');
  });

  // D8 is for what a person types. A statement line is taken as the bank wrote it.
  it('imports a refund line with more decimals than the currency, as before', async () => {
    const H = await makeHousehold(prisma, 'BIMP-DEC');
    const id = await card(H.householdId, '100');
    const purchase = await benefits.purchase(H.householdId, id, {
      amount: '10.00',
      categoryId: H.expenseCategoryId,
      date: day('2026-11-01'),
      description: 'Compra',
    });
    const preview = await upload(H.householdId, id, 'date;description;amount\n2026-11-04;Estorno;1.2345');
    const result = await imports.confirm(H.householdId, preview.batchId, [
      { recordId: preview.records[0]!.id, benefitKind: 'REVERSAL', reversalOfTransactionId: purchase.id },
    ]);
    expect(result).toMatchObject({ imported: 1, skipped: 0, errors: [] });
    expect(await balance(H.householdId, id)).toBe('91.234500');
  });

  it('never guesses what a positive line is; a refund is linked to its purchase and capped', async () => {
    const H = await makeHousehold(prisma, 'BIMP-4');
    const id = await card(H.householdId, '100');
    const purchase = await benefits.purchase(H.householdId, id, {
      amount: '20',
      categoryId: H.expenseCategoryId,
      date: day('2026-11-01'),
      description: 'Compra',
    });
    const preview = await upload(
      H.householdId,
      id,
      'date;description;amount\n2026-11-04;Devolucao;15.00\n2026-11-04;Devolucao grande;30.00',
    );
    const [small, big] = preview.records;

    expect(await imports.confirm(H.householdId, preview.batchId, [{ recordId: small!.id, categoryId: H.incomeCategoryId }])).toMatchObject({
      imported: 0,
      skipped: 1,
    });
    const again = await upload(H.householdId, id, 'date;description;amount\n2026-11-04;Devolucao;15.00');
    await imports.confirm(H.householdId, again.batchId, [
      { recordId: again.records[0]!.id, benefitKind: 'REVERSAL', reversalOfTransactionId: purchase.id },
    ]);
    expect(await balance(H.householdId, id)).toBe('95.000000');
    expect(await prisma.transaction.count({ where: { reversalOfId: purchase.id } })).toBe(1);

    const third = await upload(H.householdId, id, 'date;description;amount\n2026-11-04;Devolucao grande;30.00');
    expect(
      (
        await imports.confirm(H.householdId, third.batchId, [
          { recordId: third.records[0]!.id, benefitKind: 'REVERSAL', reversalOfTransactionId: purchase.id },
        ])
      ).errors[0]!.message,
    ).toContain('excede');
    expect(await balance(H.householdId, id)).toBe('95.000000');
    expect(big).toBeDefined();
  });

  it('another household cannot refund into its card a purchase of this one', async () => {
    const A = await makeHousehold(prisma, 'BIMP-ISO-A');
    const B = await makeHousehold(prisma, 'BIMP-ISO-B');
    const cardA = await card(A.householdId, '100');
    const cardB = await card(B.householdId, '100');
    const purchaseA = await benefits.purchase(A.householdId, cardA, {
      amount: '20',
      categoryId: A.expenseCategoryId,
      date: day('2026-11-01'),
      description: 'Compra',
    });
    const preview = await upload(B.householdId, cardB, 'date;description;amount\n2026-11-04;x;5.00');
    expect(
      (
        await imports.confirm(B.householdId, preview.batchId, [
          { recordId: preview.records[0]!.id, benefitKind: 'REVERSAL', reversalOfTransactionId: purchaseA.id },
        ])
      ).errors[0]!.message,
    ).toContain('não encontrada');
    await expect(await refusalOf(upload(B.householdId, cardA))).toMatch(/não encontrada/);
    expect(await balance(A.householdId, cardA)).toBe('80.000000');
  });
});

describe('monthly benefit report', () => {
  it('reconciles opening + movements = closing, per person and family, with spending power apart from net worth', async () => {
    const H = await makeHousehold(prisma, 'BREP');
    const a = (await people.create(H.householdId, { displayName: 'Pessoa A' })).id;
    const b = (await people.create(H.householdId, { displayName: 'Pessoa B' })).id;
    const bank = (
      await accounts.create(H.householdId, {
        name: 'Banco A',
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'EUR',
        openingBalance: '1000',
        openingBalanceDate: day('2026-01-01'),
        holderPersonId: a,
      })
    ).id;
    const a1 = await card(H.householdId, '100', a);
    const a2 = await card(H.householdId, '20', a); // two cards for one person
    const b1 = await card(H.householdId, '50', b);
    const buy = (id: string, amount: string, date: string) =>
      benefits.purchase(H.householdId, id, { amount, categoryId: H.expenseCategoryId, date: day(date), description: 'c' });
    await buy(a1, '30', '2026-10-20'); // previous month: part of the opening balance
    await benefits.topUp(H.householdId, a1, { amount: '180', date: day('2026-11-05') });
    const p = await buy(a1, '65', '2026-11-10');
    await benefits.reverse(H.householdId, a1, p.id, { amount: '15', date: day('2026-11-12') });
    await transactions.createTransfer(H.householdId, {
      fromAccountId: bank,
      toAccountId: a2,
      amount: '10',
      currency: 'EUR',
      date: day('2026-11-02'),
      description: 'próprio',
    });
    await buy(b1, '5', '2026-12-01'); // next month: not in November

    const family = await benefits.report(H.householdId, { role: 'OWNER', personId: null }, NOV);
    const mine = family.cards.find((c) => c.id === a1)!;
    expect(mine).toMatchObject({
      openingBalance: '70.000000',
      topUps: '180.000000',
      otherIn: '0.000000',
      purchases: '65.000000',
      reversals: '15.000000',
      closingBalance: '200.000000',
    });
    for (const c of family.cards) {
      expect(Number(c.openingBalance) + Number(c.topUps) + Number(c.otherIn) - Number(c.purchases) + Number(c.reversals)).toBeCloseTo(
        Number(c.closingBalance),
        6,
      );
    }
    expect(family.topUps.map((t) => t.amount)).toEqual(['180.000000']);
    expect(family.byCategory).toEqual([expect.objectContaining({ amount: '50.000000' })]);
    expect(family.spendingPower).toEqual([{ currency: 'EUR', money: '990.000000', benefits: '280.000000', total: '1270.000000' }]);
    expect((await reports.balances(H.householdId, NOV, { role: 'OWNER', personId: null })).netWorth).toBe('990.000000');

    const onlyB = await benefits.report(H.householdId, { role: 'OWNER', personId: null }, NOV, b);
    expect(onlyB.cards.map((c) => c.id)).toEqual([b1]);
    expect(onlyB.spendingPower).toEqual([{ currency: 'EUR', money: '0.000000', benefits: '50.000000', total: '50.000000' }]);
    expect((await benefits.overview(H.householdId, { role: 'OWNER', personId: null }, NOV, a)).cards.map((c) => c.id).sort()).toEqual(
      [a1, a2].sort(),
    );
  });
});

describe('concurrent purchases and refunds', () => {
  it('thirty purchases and refunds in parallel leave the exact balance', async () => {
    const H = await makeHousehold(prisma, 'BCONC');
    const id = await card(H.householdId, '500');
    const buy = (i: number) =>
      benefits.purchase(H.householdId, id, {
        amount: '7.35',
        categoryId: H.expenseCategoryId,
        date: day('2026-11-10'),
        description: `c${i}`,
        idempotencyKey: `conc-purchase-${i}`,
      });

    const bought = await Promise.all(Array.from({ length: 20 }, (_, i) => buy(i)));
    await Promise.all([
      ...bought
        .slice(0, 10)
        .map((p, i) =>
          benefits.reverse(H.householdId, id, p.id, { amount: '7.35', date: day('2026-11-11'), idempotencyKey: `conc-refund-${i}` }),
        ),
      ...Array.from({ length: 20 }, (_, i) => buy(i)), // retries of the same requests
    ]);

    expect(await balance(H.householdId, id)).toBe('426.500000'); // 500 - 20×7.35 + 10×7.35
  });
});
