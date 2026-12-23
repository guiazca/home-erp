import type { Prisma, PrismaClient } from '@prisma/client';
import { NotFoundException } from '@nestjs/common';

/**
 * Visibilidade do agregado (ADR-0050, substitui o ADR-0046 de visibilidade por titular).
 *
 * Todos os membros veem todas as contas, cartões e movimentos do agregado. Os
 * helpers abaixo ficam como ponto único de decisão; hoje nenhum restringe.
 */
export interface Viewer {
  role: string;
  /** Pessoa ligada ao membro. Nula quando o membro não tem pessoa associada. */
  personId?: string | null;
}

/**
 * Visibilidade global do agregado (ADR-0050, que substitui o ADR-0046): todos os
 * membros veem todas as contas, cartões e movimentos do agregado. O isolamento
 * entre agregados não muda: continua a ser aplicado em cada leitura por
 * `householdId`. Os restantes helpers deste ficheiro seguem esta decisão; uma
 * política por titular, se for reintroduzida, exige nova decisão.
 */
export function seesEveryHolder(_viewer: Viewer): boolean {
  return true;
}

/** Cláusula Prisma para contas visíveis. `undefined` quando não há restrição. */
export function visibleAccountsWhere(viewer: Viewer): Prisma.FinancialAccountWhereInput | undefined {
  if (seesEveryHolder(viewer)) return undefined;
  return {
    OR: [{ holderPersonId: null }, ...(viewer.personId ? [{ holderPersonId: viewer.personId }] : [])],
  };
}

/** Identificadores das contas do agregado que o utilizador não pode ver. */
export async function hiddenAccountIds(
  prisma: Pick<PrismaClient, 'financialAccount'>,
  householdId: string,
  viewer: Viewer,
): Promise<string[]> {
  if (seesEveryHolder(viewer)) return [];
  const rows = await prisma.financialAccount.findMany({
    where: {
      householdId,
      holderPersonId: viewer.personId ? { notIn: [viewer.personId] } : { not: null },
    },
    select: { id: true },
  });
  return rows.map((r) => r.id);
}

/** Cláusula Prisma: a transação não toca em nenhuma das contas ocultas. */
export function noHiddenPostings(hidden: readonly string[]): Prisma.TransactionWhereInput {
  if (hidden.length === 0) return {};
  return { postings: { none: { accountId: { in: [...hidden] } } } };
}

/** Cláusula Prisma para cartões: só os cartões cuja conta é visível. */
export function visibleCardsWhere(hidden: readonly string[]): Prisma.CardWhereInput {
  if (hidden.length === 0) return {};
  return { accountId: { notIn: [...hidden] } };
}

/**
 * Vista partilhada: só as contas sem titular. Usada por processos que criam itens
 * para toda a família (ex.: avisos na caixa de entrada), para não revelar contas
 * de um titular a quem não as pode ver.
 */
export const SHARED_ONLY_VIEW: Viewer = { role: 'VIEWER', personId: null };

/**
 * Movimentos que tocam numa conta oculta, em qualquer das ids dadas, são 404.
 * Usado antes de ler ou escrever por id (ADR-0050).
 */
export async function assertTransactionsVisible(
  prisma: Pick<PrismaClient, 'financialAccount' | 'posting'>,
  householdId: string,
  transactionIds: ReadonlyArray<string | null | undefined>,
  viewer: Viewer,
): Promise<void> {
  const ids = transactionIds.filter((id): id is string => Boolean(id));
  if (ids.length === 0) return;
  const hidden = await hiddenAccountIds(prisma, householdId, viewer);
  if (hidden.length === 0) return;
  const touched = await prisma.posting.count({
    where: { transactionId: { in: ids }, transaction: { householdId }, accountId: { in: hidden } },
  });
  if (touched > 0) throw new NotFoundException({ messageCode: 'VISIBILITY_MOVEMENT_NOT_FOUND' });
}

/** Contas usadas por uma escrita (ex.: conta de uma recorrência) têm de ser visíveis. */
export async function assertAccountIdsVisible(
  prisma: Pick<PrismaClient, 'financialAccount'>,
  householdId: string,
  accountIds: ReadonlyArray<string | null | undefined>,
  viewer: Viewer,
): Promise<void> {
  const ids = accountIds.filter((id): id is string => Boolean(id));
  if (ids.length === 0) return;
  const hidden = new Set(await hiddenAccountIds(prisma, householdId, viewer));
  if (ids.some((id) => hidden.has(id))) throw new NotFoundException({ messageCode: 'VISIBILITY_ACCOUNT_NOT_FOUND' });
}

/** Cláusula Prisma para registos ligados a uma conta opcional (ex.: lote de importação). */
export function visibleByAccountField(hidden: readonly string[]): { OR: Array<Record<string, unknown>> } | Record<string, never> {
  if (hidden.length === 0) return {};
  return { OR: [{ accountId: null }, { accountId: { notIn: [...hidden] } }] };
}
