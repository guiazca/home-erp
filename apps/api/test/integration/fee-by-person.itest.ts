/** FIN-002: who a transfer fee belongs to in the person view. Synthetic data only. */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
const reports = new ReportsService(prisma, new ExchangeRatesService(prisma));

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
const NOV = day('2026-11-15');

async function world() {
  const H = await makeHousehold(prisma, 'FIN002');
  const h = H.householdId;
  const person = async (name: string) =>
    (await prisma.person.create({ data: { id: newId(), householdId: h, displayName: `${name} ${newId().slice(-6)}` } })).id;
  const [ana, rui] = [await person('Ana'), await person('Rui')];
  const account = async (holderPersonId: string, currency = 'EUR') =>
    (
      await accounts.create(h, {
        name: `Conta ${newId().slice(-6)}`,
        kind: 'ASSET',
        type: 'CHECKING',
        currency,
        openingBalance: '5000',
        openingBalanceDate: day('2026-01-01'),
        holderPersonId,
      })
    ).id;
  return { ...H, h, ana, rui, from: await account(ana), to: await account(rui), account };
}

/** Every share, by holder: a right total can hide two wrong parts. */
const shares = async (householdId: string, holderPersonId?: string) =>
  Object.fromEntries(
    (await reports.monthly(householdId, NOV, { role: 'OWNER', personId: null }, holderPersonId)).expensesByPerson.map((p) => [
      p.personId,
      p.total,
    ]),
  );

describe('expenses by person with a transfer fee (FIN-002)', () => {
  it('each holder gets exactly what they paid, never a negative part', async () => {
    const w = await world();
    await transactions.createExpense(w.h, {
      accountId: w.to,
      categoryId: w.expenseCategoryId,
      amount: '40',
      currency: 'EUR',
      date: day('2026-11-03'),
      description: 'Despesa do Rui',
    });
    await transactions.createTransfer(w.h, {
      fromAccountId: w.from,
      toAccountId: w.to,
      amount: '1000',
      currency: 'EUR',
      feeAmount: '2.50',
      feeCategoryId: w.expenseCategoryId,
      date: day('2026-11-10'),
      description: 'Com tarifa',
    });

    expect(await shares(w.h)).toEqual({ [w.ana]: '2.500000', [w.rui]: '40.000000' });
    expect(await shares(w.h, w.ana)).toEqual({ [w.ana]: '2.500000' });
    expect(await shares(w.h, w.rui)).toEqual({ [w.rui]: '40.000000' });
  });

  it('between currencies the payer still gets the whole fee', async () => {
    const w = await world();
    const brl = await w.account(w.rui, 'BRL');
    await transactions.createTransfer(w.h, {
      fromAccountId: w.from,
      toAccountId: brl,
      amount: '100',
      currency: 'EUR',
      receivedAmount: '620',
      receivedCurrency: 'BRL',
      feeAmount: '4',
      feeCategoryId: w.expenseCategoryId,
      date: day('2026-11-10'),
      description: 'Câmbio',
    });

    expect(await shares(w.h)).toEqual({ [w.ana]: '4.000000' });
    expect(await shares(w.h, w.ana)).toEqual({ [w.ana]: '4.000000' });
    expect(await shares(w.h, w.rui)).toEqual({});
  });

  it('another household sees none of it, even asking for the same person', async () => {
    const w = await world();
    const other = await world();
    await transactions.createTransfer(w.h, {
      fromAccountId: w.from,
      toAccountId: w.to,
      amount: '10',
      currency: 'EUR',
      feeAmount: '1',
      feeCategoryId: w.expenseCategoryId,
      date: day('2026-11-10'),
      description: 'Com tarifa',
    });

    expect(await shares(other.h)).toEqual({});
    expect(await shares(other.h, w.ana)).toEqual({});
  });
});
