/**
 * Visibilidade global do agregado (ADR-0050) contra PostgreSQL real. Dados fictícios.
 *
 * Um membro sem a titularidade vê as mesmas contas, cartões, movimentos, totais e
 * sugestões que o OWNER. O isolamento entre agregados continua a ser testado: a
 * outra casa não vê nada disto.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { DashboardService } from '../../src/modules/finance/dashboard/dashboard.controller';
import { CalendarService } from '../../src/modules/finance/calendar/calendar.service';
import { ReportsService } from '../../src/modules/finance/reports/reports.service';
import { ExchangeRatesService } from '../../src/modules/finance/exchange-rates/exchange-rates.service';
import { TransferPairingService } from '../../src/modules/finance/transfers/transfer-pairing.service';
import { newId } from '../../src/shared/id';
import type { Viewer } from '../../src/platform/visibility/holder-visibility';

const { prisma, accounts, transactions, cards, refunds } = connect();
const dashboard = new DashboardService(
  prisma,
  accounts,
  new CalendarService(prisma),
  new ReportsService(prisma, new ExchangeRatesService(prisma)),
);
const reports = new ReportsService(prisma, new ExchangeRatesService(prisma));
const pairing = new TransferPairingService(prisma, transactions, new ExchangeRatesService(prisma), cards);

const OWNER: Viewer = { role: 'OWNER', personId: null };
const MONTH = new Date('2026-11-15T12:00:00Z');
const ON = (day: string) => new Date(`${day}T12:00:00Z`);

/** Household com a Ana e o Bruno: contas partilhada e de cada um, movimentos e um crédito. */
async function world(label: string) {
  const h = await makeHousehold(prisma, label);
  const ana = newId();
  const bruno = newId();
  await prisma.person.createMany({
    data: [
      { id: ana, householdId: h.householdId, displayName: 'Ana fictícia' },
      { id: bruno, householdId: h.householdId, displayName: 'Bruno fictício' },
    ],
  });
  const anaViewer: Viewer = { role: 'MEMBER', personId: ana };

  const shared = (await accounts.create(h.householdId, { name: 'Conta partilhada', kind: 'ASSET', type: 'CHECKING', currency: 'EUR' })).id;
  const anaAccount = (
    await accounts.create(h.householdId, { name: 'Conta da Ana', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', holderPersonId: ana })
  ).id;
  const brunoAccount = (
    await accounts.create(h.householdId, {
      name: 'Conta do Bruno',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      holderPersonId: bruno,
    })
  ).id;

  const expense = async (accountId: string, amount: string, description: string) =>
    (
      await transactions.createExpense(h.householdId, {
        accountId,
        categoryId: h.expenseCategoryId,
        amount,
        currency: 'EUR',
        date: ON('2026-11-10'),
        description,
      })
    ).id;
  const income = async (accountId: string, amount: string, description: string) =>
    (
      await transactions.createIncome(h.householdId, {
        accountId,
        categoryId: h.incomeCategoryId,
        amount,
        currency: 'EUR',
        date: ON('2026-11-12'),
        description,
      })
    ).id;

  const sharedExpense = await expense(shared, '5.00', 'Mercado partilhado');
  const brunoExpense = await expense(brunoAccount, '10.00', 'Compra do Bruno');
  const anaExpense = await expense(anaAccount, '1.00', 'Compra da Ana');
  const brunoDebit = await expense(brunoAccount, '40.00', 'Saída do Bruno');
  const sharedCredit = await income(shared, '40.00', 'Entrada partilhada');
  const brunoCredit = await income(brunoAccount, '30.00', 'Reembolso do Bruno');

  return {
    h,
    anaViewer,
    shared,
    anaAccount,
    brunoAccount,
    sharedExpense,
    brunoExpense,
    anaExpense,
    brunoDebit,
    sharedCredit,
    brunoCredit,
  };
}

const idsOf = async (householdId: string, viewer: Viewer) => (await transactions.list(householdId, viewer, {})).items.map((t) => t.id);

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('visibilidade global do agregado (ADR-0050)', () => {
  it('um membro vê todas as contas do agregado, as de outras pessoas incluídas', async () => {
    const w = await world('GV-ACC');
    const names = async (viewer: Viewer) => (await accounts.listWithBalances(w.h.householdId, viewer)).map((a) => a.name).sort();

    const all = ['Conta da Ana', 'Conta do Bruno', 'Conta partilhada'];
    expect(await names(OWNER)).toEqual(all);
    expect(await names(w.anaViewer)).toEqual(all);
  });

  it('uma conta de outra pessoa abre-se e altera-se, como as restantes', async () => {
    const w = await world('GV-OPEN');
    await expect(accounts.assertVisible(w.h.householdId, w.brunoAccount, w.anaViewer)).resolves.toBeUndefined();
    await expect(accounts.assertVisible(w.h.householdId, w.shared, w.anaViewer)).resolves.toBeUndefined();
  });

  it('os totais por moeda são os mesmos para o OWNER e para um membro', async () => {
    const w = await world('GV-TOT');
    // Saldos iniciais 0. Partilhada: -5,00 e +40,00. Bruno: -10,00, -40,00 e +30,00. Ana: -1,00.
    const owner = (await accounts.totalsByCurrency(w.h.householdId, OWNER)).EUR;
    expect(owner).toBe('14.000000');
    expect((await accounts.totalsByCurrency(w.h.householdId, w.anaViewer)).EUR).toBe(owner);
  });

  it('um movimento de outra pessoa aparece na lista e abre-se', async () => {
    const w = await world('GV-TX');
    const seenByAna = await idsOf(w.h.householdId, w.anaViewer);
    expect(seenByAna).toEqual(expect.arrayContaining([w.sharedExpense, w.brunoExpense, w.anaExpense, w.brunoDebit, w.sharedCredit]));
    await expect(transactions.assertVisible(w.h.householdId, w.brunoExpense, w.anaViewer)).resolves.toBeUndefined();
    await expect(transactions.assertAccountsVisible(w.h.householdId, [w.brunoAccount], w.anaViewer)).resolves.toBeUndefined();
  });

  it('um cartão de outra pessoa aparece e abre-se', async () => {
    const w = await world('GV-CARD');
    const brunoCard = await cards.create(w.h.householdId, {
      name: 'Cartão do Bruno',
      currency: 'EUR',
      closingDay: 5,
      dueDay: 15,
      holderPersonId:
        (w.brunoAccount && (await prisma.financialAccount.findUniqueOrThrow({ where: { id: w.brunoAccount } })).holderPersonId) ??
        undefined,
    });
    expect((await cards.list(w.h.householdId, w.anaViewer)).map((c) => c.name)).toContain('Cartão do Bruno');
    await expect(cards.assertCardVisible(w.h.householdId, brunoCard.id, w.anaViewer)).resolves.toBeUndefined();
  });

  it('o dashboard e o relatório mensal contam o mesmo para o OWNER e para um membro', async () => {
    const w = await world('GV-DASH');
    const ownerSummary = await dashboard.summary(w.h.householdId, OWNER, MONTH);
    const anaSummary = await dashboard.summary(w.h.householdId, w.anaViewer, MONTH);
    expect(anaSummary.month.expense).toBe(ownerSummary.month.expense);
    expect(ownerSummary.month.expense).toBe('56.000000');

    const ownerReport = await reports.monthly(w.h.householdId, MONTH, OWNER);
    const anaReport = await reports.monthly(w.h.householdId, MONTH, w.anaViewer);
    expect(anaReport.expenses).toBe(ownerReport.expenses);
  });

  it('as sugestões de reembolso incluem despesas de outra pessoa', async () => {
    const w = await world('GV-REF');
    const ids = (await refunds.candidates(w.h.householdId, w.sharedCredit, w.anaViewer)).items.map((i) => i.transactionId);
    expect(ids).toContain(w.brunoExpense);
    await expect(refunds.detail(w.h.householdId, w.brunoExpense, w.anaViewer)).resolves.toBeDefined();
  });

  it('os pares de transferência incluem movimentos de outra pessoa', async () => {
    const w = await world('GV-PAIR');
    const r = await pairing.candidates(w.h.householdId, w.anaViewer, ON('2026-11-01'), ON('2026-11-30'));
    const pairs = r.candidates.map((c) => [c.debit.transactionId, c.credit.transactionId]);
    expect(pairs).toContainEqual([w.brunoDebit, w.sharedCredit]);
  });

  it('isolamento entre agregados mantém-se: outra casa não vê nada disto', async () => {
    const A = await world('GV-ISO-A');
    const B = await makeHousehold(prisma, 'GV-ISO-B');
    const outsider: Viewer = { role: 'OWNER', personId: null };

    await expect(accounts.assertVisible(B.householdId, A.brunoAccount, outsider)).rejects.toBeInstanceOf(NotFoundException);
    await expect(transactions.assertVisible(B.householdId, A.brunoExpense, outsider)).rejects.toBeInstanceOf(NotFoundException);
  });
});
