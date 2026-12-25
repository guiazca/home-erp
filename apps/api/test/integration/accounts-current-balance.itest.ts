/**
 * FIN-017: "today's balance" counts only movements up to the household's civil
 * date; the projected balance also counts future ones; cancelled movements count
 * in neither; a currency other than the account's never counts towards it.
 * Real PostgreSQL, synthetic data only.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { connect, makeHousehold } from './helpers';
import { newId } from '../../src/shared/id';

const { prisma, accounts, transactions } = connect();
const day = (s: string) => new Date(`${s}T00:00:00.000Z`);
/** 12:00 on 13 December 2026 in São Paulo: the household's today is 13/12. */
const TODAY_NOON_SP = '2026-12-13T15:00:00Z';

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});
afterEach(() => {
  vi.useRealTimers();
});

function freezeAt(instant: string) {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(instant));
}

async function world(label: string) {
  const H = await makeHousehold(prisma, label);
  await prisma.household.update({ where: { id: H.householdId }, data: { timezone: 'America/Sao_Paulo' } });
  return H;
}

async function eurAccount(h: string, openingBalance: string, openingBalanceDate: string) {
  return (
    await accounts.create(h, {
      name: `Conta ${newId().slice(-6)}`,
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance,
      openingBalanceDate: day(openingBalanceDate),
    })
  ).id;
}

async function balanceOf(h: string, accountId: string) {
  const row = (await accounts.listWithBalances(h, { role: 'OWNER', personId: null })).find((a) => a.id === accountId);
  if (!row) throw new Error('conta não encontrada na lista');
  return { balance: row.balance, currentBalance: row.currentBalance };
}

describe('FIN-017: saldo de hoje e saldo previsto', () => {
  it('counts past and today, leaves future out of the current balance, and keeps both in the projection', async () => {
    const H = await world('FIN17-FUTURO');
    const h = H.householdId;
    const conta = await eurAccount(h, '1000', '2026-01-01');
    await transactions.createExpense(h, {
      accountId: conta,
      categoryId: H.expenseCategoryId,
      amount: '100',
      currency: 'EUR',
      date: day('2026-12-10'),
      description: 'Passado',
    });
    await transactions.createExpense(h, {
      accountId: conta,
      categoryId: H.expenseCategoryId,
      amount: '200',
      currency: 'EUR',
      date: day('2026-12-13'),
      description: 'Hoje',
    });
    await transactions.createExpense(h, {
      accountId: conta,
      categoryId: H.expenseCategoryId,
      amount: '300',
      currency: 'EUR',
      date: day('2026-12-14'),
      description: 'Futuro',
    });

    freezeAt(TODAY_NOON_SP);
    expect(await balanceOf(h, conta)).toEqual({ currentBalance: '700.000000', balance: '400.000000' });
    expect((await accounts.totalsByCurrency(h, { role: 'OWNER', personId: null })).EUR).toBe('700.000000');
  });

  it('a movement dated tomorrow in the household time zone is still future when UTC has already moved on', async () => {
    const H = await world('FIN17-FUSO');
    const h = H.householdId;
    const conta = await eurAccount(h, '500', '2026-01-01');
    // 23:30 on 13/12 in São Paulo is already 14/12 in UTC: the household's today is still 13/12.
    await transactions.createExpense(h, {
      accountId: conta,
      categoryId: H.expenseCategoryId,
      amount: '50',
      currency: 'EUR',
      date: day('2026-12-14'),
      description: 'Amanhã',
    });
    freezeAt('2026-12-14T02:30:00Z');
    expect(await balanceOf(h, conta)).toEqual({ currentBalance: '500.000000', balance: '450.000000' });
  });

  it('cancelled movements count in neither balance', async () => {
    const H = await world('FIN17-CANCELADO');
    const h = H.householdId;
    const conta = await eurAccount(h, '1000', '2026-01-01');
    const cancelada = await transactions.createExpense(h, {
      accountId: conta,
      categoryId: H.expenseCategoryId,
      amount: '80',
      currency: 'EUR',
      date: day('2026-12-12'),
      description: 'Anulada',
    });
    const futuraCancelada = await transactions.createExpense(h, {
      accountId: conta,
      categoryId: H.expenseCategoryId,
      amount: '40',
      currency: 'EUR',
      date: day('2026-12-20'),
      description: 'Futura anulada',
    });
    await transactions.cancel(h, cancelada.id, 'Teste FIN-017');
    await transactions.cancel(h, futuraCancelada.id, 'Teste FIN-017');

    freezeAt(TODAY_NOON_SP);
    expect(await balanceOf(h, conta)).toEqual({ currentBalance: '1000.000000', balance: '1000.000000' });
  });

  it('a cross-currency transfer dated in the future does not change the current balance of either account', async () => {
    const H = await world('FIN17-MOEDAS');
    const h = H.householdId;
    const eur = await eurAccount(h, '1000', '2026-01-01');
    const usd = (
      await accounts.create(h, {
        name: `Conta USD ${newId().slice(-6)}`,
        kind: 'ASSET',
        type: 'CHECKING',
        currency: 'USD',
        openingBalance: '300',
        openingBalanceDate: day('2026-01-01'),
      })
    ).id;
    await transactions.createTransfer(h, {
      fromAccountId: eur,
      toAccountId: usd,
      amount: '100',
      currency: 'EUR',
      receivedAmount: '110',
      receivedCurrency: 'USD',
      date: day('2026-12-20'),
      description: 'Transferência futura',
    });
    await transactions.createExpense(h, {
      accountId: usd,
      categoryId: H.expenseCategoryId,
      amount: '25',
      currency: 'USD',
      date: day('2026-12-01'),
      description: 'Compra USD',
    });

    freezeAt(TODAY_NOON_SP);
    expect(await balanceOf(h, eur)).toEqual({ currentBalance: '1000.000000', balance: '900.000000' });
    expect(await balanceOf(h, usd)).toEqual({ currentBalance: '275.000000', balance: '385.000000' });
    const totals = await accounts.totalsByCurrency(h, { role: 'OWNER', personId: null });
    expect(totals.EUR).toBe('1000.000000');
    expect(totals.USD).toBe('275.000000');
  });

  it('the opening balance counts from its opening date (FIN-47), and a movement on the opening date is counted once', async () => {
    const H = await world('FIN17-SALDO-INICIAL');
    const h = H.householdId;
    // Opening balance dated today: included, and a movement dated today is included once.
    const hoje = await eurAccount(h, '1000', '2026-12-13');
    await transactions.createExpense(h, {
      accountId: hoje,
      categoryId: H.expenseCategoryId,
      amount: '100',
      currency: 'EUR',
      date: day('2026-12-13'),
      description: 'Hoje',
    });
    // Opening balance dated in the future, no movements yet (FIN-47): it counts from its opening date.
    // Today's balance leaves it out; the all-time balance keeps it.
    const futuro = await eurAccount(h, '1000', '2027-01-01');

    freezeAt(TODAY_NOON_SP);
    expect(await balanceOf(h, hoje)).toEqual({ currentBalance: '900.000000', balance: '900.000000' });
    expect(await balanceOf(h, futuro)).toEqual({ currentBalance: '0.000000', balance: '1000.000000' });
  });
});
