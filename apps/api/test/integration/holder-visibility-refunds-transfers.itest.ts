/**
 * Visibilidade por titular (ADR-0046) em reembolsos e transferências, contra PostgreSQL real.
 * Dados fictícios.
 *
 * Cada teste negativo garante que um membro sem a titularidade não vê, não associa e não
 * recebe pistas (candidatos, detalhes, pares) sobre movimentos de outra pessoa.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { NotFoundException } from '@nestjs/common';
import { connect, makeHousehold } from './helpers';
import { ExchangeRatesService } from '../../src/exchange-rates/exchange-rates.service';
import { TransferPairingService } from '../../src/transfers/transfer-pairing.service';
import { newId } from '../../src/shared/id';
import type { Viewer } from '../../src/visibility/holder-visibility';

const { prisma, accounts, transactions, refunds } = connect();
const pairing = new TransferPairingService(prisma, transactions, new ExchangeRatesService(prisma));

const OWNER: Viewer = { role: 'OWNER', personId: null };
const ON = (day: string) => new Date(`${day}T12:00:00Z`);

/**
 * Household com a Ana e o Bruno, uma conta partilhada e uma conta de cada um.
 * Reembolso: crédito de 30,00 na partilhada; despesa de 10,00 do Bruno e despesa de 5,00 partilhada.
 * Transferência: despesa de 40,00 na conta do Bruno e receita de 40,00 na partilhada (par candidato).
 */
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
  const income = async (accountId: string, amount: string, description: string, day: string) =>
    (
      await transactions.createIncome(h.householdId, {
        accountId,
        categoryId: h.incomeCategoryId,
        amount,
        currency: 'EUR',
        date: ON(day),
        description,
      })
    ).id;

  const sharedCredit = await income(shared, '30.00', 'Reembolso partilhado', '2026-11-12');
  const sharedExpense = await expense(shared, '5.00', 'Mercado partilhado');
  const brunoExpense = await expense(brunoAccount, '10.00', 'Compra do Bruno');
  const brunoDebit = await expense(brunoAccount, '40.00', 'Saída do Bruno');
  const sharedPairCredit = await income(shared, '40.00', 'Entrada partilhada', '2026-11-12');
  const brunoCredit = await income(brunoAccount, '30.00', 'Reembolso do Bruno', '2026-11-12');

  return {
    h,
    anaViewer,
    shared,
    brunoAccount,
    sharedCredit,
    sharedExpense,
    brunoExpense,
    brunoDebit,
    sharedPairCredit,
    brunoCredit,
  };
}

beforeAll(async () => {
  await prisma.$connect();
});
afterAll(async () => {
  await prisma.$disconnect();
});

describe('reembolsos por titular', () => {
  it('as sugestões de reembolso não listam despesas de outra pessoa', async () => {
    const w = await world('VIS-REF-CAND');

    const anaView = await refunds.candidates(w.h.householdId, w.sharedCredit, w.anaViewer);
    const ids = anaView.items.map((i) => i.transactionId);
    expect(ids).toContain(w.sharedExpense);
    expect(ids).not.toContain(w.brunoExpense);

    const ownerView = await refunds.candidates(w.h.householdId, w.sharedCredit, OWNER);
    expect(ownerView.items.map((i) => i.transactionId)).toContain(w.brunoExpense);
  });

  it('um crédito de outra pessoa não permite pedir sugestões, mesmo conhecendo o id', async () => {
    const w = await world('VIS-REF-CREDIT');
    await expect(refunds.candidates(w.h.householdId, w.brunoCredit, w.anaViewer)).rejects.toBeInstanceOf(NotFoundException);
  });

  it('o detalhe de uma despesa oculta responde como inexistente', async () => {
    const w = await world('VIS-REF-DETAIL');
    await expect(refunds.detail(w.h.householdId, w.brunoExpense, w.anaViewer)).rejects.toBeInstanceOf(NotFoundException);
    await expect(refunds.detail(w.h.householdId, w.sharedExpense, w.anaViewer)).resolves.toBeDefined();
  });

  it('o controlo de visibilidade bloqueia uma ligação com uma despesa oculta', async () => {
    const w = await world('VIS-REF-LINK');
    // O controlador chama assertVisibleIn antes de criar a ligação.
    await expect(refunds.assertVisibleIn(w.h.householdId, [w.sharedCredit, w.brunoExpense], w.anaViewer)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(refunds.assertVisibleIn(w.h.householdId, [w.sharedCredit, w.sharedExpense], w.anaViewer)).resolves.toBeUndefined();
  });

  it('um membro não consulta nem desfaz uma ligação com despesa oculta', async () => {
    const w = await world('VIS-REF-UNLINK');
    const link = await refunds.link(w.h.householdId, {
      creditTransactionId: w.sharedCredit,
      allocations: [{ expenseTransactionId: w.brunoExpense, amount: '10.00' }],
    });

    const linkId = link.linkIds[0]!;
    await expect(refunds.assertLinkVisible(w.h.householdId, linkId, w.anaViewer)).rejects.toBeInstanceOf(NotFoundException);
    await expect(refunds.assertLinkVisible(w.h.householdId, linkId, OWNER)).resolves.toBeUndefined();
  });
});

describe('transferências por titular', () => {
  it('os pares candidatos não incluem movimentos de outra pessoa', async () => {
    const w = await world('VIS-PAIR-CAND');
    const today = ON('2026-11-30');
    const from = ON('2026-11-01');

    const pairsOf = (r: Awaited<ReturnType<typeof pairing.candidates>>) =>
      r.candidates.map((c) => [c.debit.transactionId, c.credit.transactionId]);

    const anaPairs = pairsOf(await pairing.candidates(w.h.householdId, w.anaViewer, from, today));
    expect(anaPairs.some(([d]) => d === w.brunoDebit)).toBe(false);

    const ownerPairs = pairsOf(await pairing.candidates(w.h.householdId, OWNER, from, today));
    expect(ownerPairs).toContainEqual([w.brunoDebit, w.sharedPairCredit]);
  });

  it('um par com uma perna oculta não pode ser registado por um membro', async () => {
    const w = await world('VIS-PAIR-ASSERT');
    // O controlador chama assertPairVisible antes de emparelhar.
    await expect(pairing.assertPairVisible(w.h.householdId, [w.brunoDebit, w.sharedPairCredit], w.anaViewer)).rejects.toBeInstanceOf(
      NotFoundException,
    );
    await expect(pairing.assertPairVisible(w.h.householdId, [w.sharedExpense, w.sharedPairCredit], w.anaViewer)).resolves.toBeUndefined();
  });
});
