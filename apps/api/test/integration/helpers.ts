import { PrismaService } from '../../src/platform/prisma/prisma.service';
import { LedgerService } from '../../src/modules/finance/ledger/ledger.service';
import { CardsService } from '../../src/modules/finance/cards/cards.service';
import { AccountsService } from '../../src/modules/finance/accounts/accounts.service';
import { TransactionsService } from '../../src/modules/finance/transactions/transactions.service';
import { RefundsService } from '../../src/modules/finance/refunds/refunds.service';
import { newId } from '../../src/shared/id';
import { assertDisposableDatabaseUrl } from './database-guard';
import { Prisma } from '@prisma/client';

/**
 * Soma exata de montantes em texto ou Decimal (ADR-0013): nunca `Number`. Um montante em falta
 * falha a soma, em vez de ser ignorado: num oráculo, um `null` é um erro do teste ou do produto.
 */
export function sumAmounts(values: ReadonlyArray<{ toString(): string } | null>): Prisma.Decimal {
  return values.reduce<Prisma.Decimal>((acc, v) => {
    if (v === null) throw new Error('montante em falta numa soma de oráculo');
    return acc.plus(new Prisma.Decimal(v.toString()));
  }, new Prisma.Decimal(0));
}

/** Um montante com um número fixo de casas, em texto exato. */
export function fixedAmount(value: { toString(): string }, places: number): string {
  return new Prisma.Decimal(value.toString()).toFixed(places);
}

/**
 * Oracle of the double entry (standard §3.3), in SQL of its own: the movements that do
 * not close to zero in some currency, of one household or of the whole disposable
 * database. Always expected to be empty.
 */
export function unbalancedMovements(prisma: PrismaService, householdId?: string) {
  return prisma.$queryRaw<Array<{ id: string; currency: string; total: string }>>`
    SELECT p."transactionId"::text AS id, p.currency, SUM(p.amount)::text AS total
    FROM finance.postings p JOIN finance.transactions t ON t.id = p."transactionId"
    WHERE ${householdId ?? null}::uuid IS NULL OR t."householdId" = ${householdId ?? null}::uuid
    GROUP BY p."transactionId", p.currency
    HAVING SUM(p.amount) <> 0`;
}

/**
 * Base descartável. Recusa qualquer alvo que não seja uma base de loopback terminada
 * em "_it" (ver database-guard.ts): estes testes criam e apagam dados, e nunca devem
 * tocar na base de desenvolvimento nem numa base remota.
 */
export function connect() {
  const url = assertDisposableDatabaseUrl(process.env.TEST_DATABASE_URL);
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

/** Oracle: opening balance plus every non-cancelled posting in the account's currency. */
export async function balanceOf(prisma: PrismaService, householdId: string, accountId: string): Promise<string> {
  const account = await prisma.financialAccount.findFirstOrThrow({
    where: { id: accountId, householdId },
    select: { openingBalance: true, currency: true },
  });
  const postings = await prisma.posting.findMany({
    where: { accountId, currency: account.currency, transaction: { householdId, status: { not: 'CANCELLED' } } },
    select: { amount: true },
  });
  return sumAmounts([account.openingBalance, ...postings.map((p) => p.amount)]).toFixed(6);
}
