/** FIN-001 and FIN-003: what a transfer looks like in the list and in the simple export. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';

const { prisma, accounts, transactions } = connect();
const reports = new ReportsService(prisma, new ExchangeRatesService(prisma));

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const FROM = day('2026-11-01');
const TO = day('2026-11-30');

/** Every account has the same name: only the id tells them apart. */
async function world() {
  const H = await makeHousehold(prisma, 'FIN003');
  const h = H.householdId;
  const account = async (currency: string) =>
    (
      await accounts.create(h, {
        name: 'Poupança',
        kind: 'ASSET',
        type: 'CHECKING',
        currency,
        openingBalance: '5000',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;
  const [from, to, brl] = [await account('EUR'), await account('EUR'), await account('BRL')];
  const send = (description: string, over: Partial<Parameters<typeof transactions.createTransfer>[1]>) =>
    transactions.createTransfer(h, {
      fromAccountId: from,
      toAccountId: to,
      amount: '500',
      currency: 'EUR',
      date: day('2026-11-10'),
      description,
      ...over,
    });
  await send('plain', {});
  await send('with fee', { feeAmount: '2.50', feeCategoryId: H.expenseCategoryId });
  await send('between currencies', { toAccountId: brl, amount: '100', receivedAmount: '620', receivedCurrency: 'BRL' });
  await send('between currencies with fee', {
    toAccountId: brl,
    amount: '100',
    receivedAmount: '620',
    receivedCurrency: 'BRL',
    feeAmount: '4',
    feeCategoryId: H.expenseCategoryId,
  });
  return { ...H, h, from, to, brl };
}

describe('the transaction list shows what was sent (FIN-001)', () => {
  it('amount and currency are the capital sent, never the fee or a counterpart leg', async () => {
    const w = await world();
    const { items } = await transactions.list(w.h, { role: 'OWNER', personId: null }, {});
    const got = Object.fromEntries(
      items.map((t) => [t.description, [t.amount, t.currency, t.category, t.accounts.map((a) => [a.id, a.amount])]]),
    );
    const eur = [
      [w.from, '-500.000000'],
      [w.to, '500.000000'],
    ];
    const fx = [
      [w.from, '-100.000000'],
      [w.brl, '620.000000'],
    ];
    expect(got).toEqual({
      plain: ['500.000000', 'EUR', null, eur],
      'with fee': ['500.000000', 'EUR', null, eur],
      'between currencies': ['100.000000', 'EUR', null, fx],
      'between currencies with fee': ['100.000000', 'EUR', null, fx],
    });
  });

  it('another household lists none of it, not even by account id', async () => {
    const w = await world();
    const other = await makeHousehold(prisma, 'FIN003-B');
    expect((await transactions.list(other.householdId, { role: 'OWNER', personId: null }, { accountId: w.from })).items).toEqual([]);
  });
});

describe('the simple export between accounts with the same name (FIN-003)', () => {
  it('keeps destination, destination amount and currency, with the fee apart', async () => {
    const w = await world();
    const { rows } = await reports.exportTransactionsJson(w.h, FROM, TO, { mode: 'simple' }, { role: 'OWNER', personId: null });
    const got = Object.fromEntries(
      rows.map((r) => {
        const s = r as Record<string, string>;
        return [
          s.description,
          [s.account, s.amount, s.currency, s.to_account, s.to_amount, s.to_currency, s.category, s.fee_amount, s.fee_category],
        ];
      }),
    );
    // Every exported amount has the same six decimals (senior review, 01b FIN-35).
    const eur = ['Poupança', '-500.000000', 'EUR', 'Poupança', '500.000000', 'EUR', ''];
    const fx = ['Poupança', '-100.000000', 'EUR', 'Poupança', '620.000000', 'BRL', ''];
    expect(got).toEqual({
      plain: [...eur, '', ''],
      'with fee': [...eur, '2.500000', 'Despesa'],
      'between currencies': [...fx, '', ''],
      'between currencies with fee': [...fx, '4.000000', 'Despesa'],
    });
  });

  it('another household exports only the header, not even by account id', async () => {
    const w = await world();
    const other = await makeHousehold(prisma, 'FIN003-B');
    const csv = await reports.exportTransactionsCsv(
      other.householdId,
      FROM,
      TO,
      { mode: 'simple', accountId: w.from },
      { role: 'OWNER', personId: null },
    );
    expect(csv.split('\r\n').filter(Boolean)).toHaveLength(1);
  });
});
