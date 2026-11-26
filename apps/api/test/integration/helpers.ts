import { PrismaService } from '../../src/prisma/prisma.service';
import { LedgerService } from '../../src/ledger/ledger.service';
import { CardsService } from '../../src/cards/cards.service';
import { AccountsService } from '../../src/accounts/accounts.service';
import { TransactionsService } from '../../src/transactions/transactions.service';
import { RefundsService } from '../../src/refunds/refunds.service';
import { newId } from '../../src/shared/id';

/**
 * Base descartável. Recusa correr contra qualquer outra base que não tenha
 * "_it" no nome: estes testes criam e deixam dados, e nunca devem tocar na
 * base de desenvolvimento.
 */
export function connect() {
  const url = process.env.TEST_DATABASE_URL;
  if (!url) throw new Error('Defina TEST_DATABASE_URL (base descartável, ex.: homeerp_it).');
  if (!/\/[^/?]*_it(\?|$)/.test(url)) throw new Error('TEST_DATABASE_URL tem de apontar a uma base terminada em _it.');
  process.env.DATABASE_URL = url;

  const prisma = new PrismaService();
  const ledger = new LedgerService(prisma);
  const cards = new CardsService(prisma);
  const accounts = new AccountsService(prisma);
  const refunds = new RefundsService(prisma);
  const transactions = new TransactionsService(prisma, ledger, cards, refunds);
  return { prisma, ledger, cards, accounts, transactions, refunds };
}

/** Household fictício com categorias de despesa e receita. */
export async function makeHousehold(prisma: PrismaService, label = 'IT') {
  const householdId = newId();
  await prisma.household.create({ data: { id: householdId, name: `${label} ${householdId.slice(-6)}` } });
  const expenseCategoryId = newId();
  const incomeCategoryId = newId();
  await prisma.category.createMany({
    data: [
      { id: expenseCategoryId, householdId, name: 'Despesa', type: 'EXPENSE' },
      { id: incomeCategoryId, householdId, name: 'Receita', type: 'INCOME' },
    ],
  });
  return { householdId, expenseCategoryId, incomeCategoryId };
}
