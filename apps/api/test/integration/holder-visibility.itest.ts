/**
 * Visibilidade por titular (ADR-0046) contra PostgreSQL real. Dados fictícios.
 *
 * Cada teste negativo garante que um membro sem a titularidade não vê a conta,
 * o cartão ou o movimento de outra pessoa, nem os totais que dependem deles.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { DashboardService } from '../../src/dashboard/dashboard.controller';
import { CalendarService } from '../../src/calendar/calendar.service';
import { ReportsService } from '../../src/reports/reports.service';
import { ExchangeRatesService } from '../../src/exchange-rates/exchange-rates.service';
import { newId } from '../../src/shared/id';
import type { Viewer } from '../../src/visibility/holder-visibility';

const { prisma, accounts, transactions, cards } = connect();
const dashboard = new DashboardService(prisma, accounts, new CalendarService(prisma));
const reports = new ReportsService(prisma, new ExchangeRatesService(prisma));

const OWNER: Viewer = { role: 'OWNER', personId: null };

const MONTH = new Date('2026-11-15T12:00:00Z');
const ON = (day: string) => new Date(`${day}T12:00:00Z`);

/** Household com duas pessoas, uma conta partilhada e uma conta de cada uma. */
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
  const sharedViewer: Viewer = { role: 'VIEWER', personId: null };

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

  const sharedExpense = await expense(shared, '5.00', 'Mercado partilhado');
  const brunoExpense = await expense(brunoAccount, '10.00', 'Compra do Bruno');
  const anaExpense = await expense(anaAccount, '1.00', 'Compra da Ana');
  const transferToBruno = (
    await transactions.createTransfer(h.householdId, {
      fromAccountId: shared,
      toAccountId: brunoAccount,
      amount: '20.00',
      currency: 'EUR',
      date: ON('2026-11-12'),
      description: 'Transferência para o Bruno',
    })
  ).id;

  return {
    h,
    ana,
    bruno,
    anaViewer,
    sharedViewer,
    shared,
    anaAccount,
    brunoAccount,
    sharedExpense,
    brunoExpense,
    anaExpense,
    transferToBruno,
  };
}

async function idsOf(householdId: string, viewer: Viewer): Promise<string[]> {
  const page = await transactions.list(householdId, viewer, {});
  return page.items.map((t) => t.id);
}

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('contas por titular', () => {
  it('o OWNER vê todas as contas; um membro vê as partilhadas e as suas', async () => {
    const w = await world('VIS-ACC');
    const names = async (viewer: Viewer) => (await accounts.listWithBalances(w.h.householdId, viewer)).map((a) => a.name);

    expect(await names(OWNER)).toEqual(expect.arrayContaining(['Conta partilhada', 'Conta da Ana', 'Conta do Bruno']));
    expect(await names(w.anaViewer)).toEqual(expect.arrayContaining(['Conta partilhada', 'Conta da Ana']));
    expect(await names(w.anaViewer)).not.toContain('Conta do Bruno');
    expect(await names(w.sharedViewer)).toEqual(['Conta partilhada']);
  });

  it('uma conta de outra pessoa não se abre nem se altera, mesmo conhecendo o id', async () => {
    const w = await world('VIS-OPEN');

    await expect(accounts.findVisible(w.h.householdId, w.brunoAccount, w.anaViewer)).rejects.toBeInstanceOf(NotFoundException);
    await expect(accounts.assertVisible(w.h.householdId, w.brunoAccount, w.anaViewer)).rejects.toBeInstanceOf(NotFoundException);
    await expect(accounts.assertVisible(w.h.householdId, w.anaAccount, w.anaViewer)).resolves.toBeUndefined();
    await expect(accounts.assertVisible(w.h.householdId, w.shared, w.anaViewer)).resolves.toBeUndefined();
  });

  it('os totais por moeda só somam o que o utilizador vê', async () => {
    const w = await world('VIS-TOT');
    // Saldos iniciais 0. Partilhada: -5,00 e -20,00 (transferência para o Bruno). Bruno: -10,00 + 20,00. Ana: -1,00.
    // O saldo da conta partilhada inclui a transferência, por isso a Ana vê -26,00 (limite documentado no ADR-0046).
    expect((await accounts.totalsByCurrency(w.h.householdId, OWNER)).EUR).toBe('-16.000000');
    expect((await accounts.totalsByCurrency(w.h.householdId, w.anaViewer)).EUR).toBe('-26.000000');
  });
});

describe('movimentos por titular', () => {
  it('um movimento que toca numa conta oculta fica oculto por inteiro', async () => {
    const w = await world('VIS-TX');
    const seenByAna = await idsOf(w.h.householdId, w.anaViewer);
    const seenByOwner = await idsOf(w.h.householdId, OWNER);

    expect(seenByAna).toContain(w.sharedExpense);
    expect(seenByAna).toContain(w.anaExpense);
    expect(seenByAna).not.toContain(w.brunoExpense);
    // A transferência da conta partilhada para a do Bruno toca numa conta oculta: sai da lista inteira.
    expect(seenByAna).not.toContain(w.transferToBruno);

    expect(seenByOwner).toEqual(expect.arrayContaining([w.sharedExpense, w.brunoExpense, w.anaExpense, w.transferToBruno]));
  });

  it('um movimento oculto responde como inexistente', async () => {
    const w = await world('VIS-TXOPEN');
    await expect(transactions.assertVisible(w.h.householdId, w.brunoExpense, w.anaViewer)).rejects.toBeInstanceOf(NotFoundException);
    await expect(transactions.assertVisible(w.h.householdId, w.transferToBruno, w.anaViewer)).rejects.toBeInstanceOf(NotFoundException);
    await expect(transactions.assertVisible(w.h.householdId, w.anaExpense, w.anaViewer)).resolves.toBeUndefined();
  });

  it('não se paga nem se transfere a partir de uma conta oculta', async () => {
    const w = await world('VIS-PAY');
    await expect(transactions.assertAccountsVisible(w.h.householdId, [w.brunoAccount], w.anaViewer)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(transactions.assertAccountsVisible(w.h.householdId, [w.shared, w.anaAccount], w.anaViewer)).resolves.toBeUndefined();
  });
});

describe('cartões por titular', () => {
  it('um cartão de outra pessoa não aparece nem abre', async () => {
    const w = await world('VIS-CARD');
    const bruCard = await cards.create(w.h.householdId, {
      name: 'Cartão do Bruno',
      currency: 'EUR',
      closingDay: 5,
      dueDay: 15,
      holderPersonId: w.bruno,
    });
    const anaCard = await cards.create(w.h.householdId, {
      name: 'Cartão da Ana',
      currency: 'EUR',
      closingDay: 5,
      dueDay: 15,
      holderPersonId: w.ana,
    });

    const names = (await cards.list(w.h.householdId, w.anaViewer)).map((c) => c.name);
    expect(names).toContain('Cartão da Ana');
    expect(names).not.toContain('Cartão do Bruno');

    await expect(cards.assertCardVisible(w.h.householdId, bruCard.id, w.anaViewer)).rejects.toBeInstanceOf(NotFoundException);
    await expect(cards.assertCardVisible(w.h.householdId, anaCard.id, w.anaViewer)).resolves.toBeUndefined();
  });
});

describe('totais por titular', () => {
  it('o dashboard e o relatório mensal só contam o que o utilizador vê', async () => {
    const w = await world('VIS-DASH');

    const ownerSummary = await dashboard.summary(w.h.householdId, OWNER, MONTH);
    const anaSummary = await dashboard.summary(w.h.householdId, w.anaViewer, MONTH);
    expect(ownerSummary.month.expense).toBe('16.000000');
    expect(anaSummary.month.expense).toBe('6.000000');

    const ownerReport = await reports.monthly(w.h.householdId, MONTH, OWNER);
    const anaReport = await reports.monthly(w.h.householdId, MONTH, w.anaViewer);
    expect(ownerReport.expenses).toBe('16.000000');
    expect(anaReport.expenses).toBe('6.000000');
  });
});
