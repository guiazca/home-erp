/**
 * Paginação por cursor (keyset por id) partilhada pelos módulos. DE-12, issue #173.
 *
 * Contrato: o cursor é o id da última linha devolvida; a página seguinte começa
 * depois dele. Só funciona com uma ordenação total — a última chave de `orderBy`
 * tem de ser `id` — senão empates repetem ou perdem linhas (FIN-005).
 *
 * O cursor só marca uma posição: antes de o usar, o módulo tem de confirmar que
 * o id pertence ao household do pedido (ver `transactions.service.ts`). Um id de
 * outro household nunca pode revelar onde essa linha se ordena entre as do pedido.
 */

export const PAGE_DEFAULT = 50;
export const PAGE_MAX = 200;

/** Tamanho pedido, limitado. Não tem efeito sobre processamento interno. */
export function pageSize(limit?: number): number {
  // FIN-100: zero, negative or NaN sizes fall back to the default instead of breaking the cursor.
  if (limit === undefined || !Number.isFinite(limit) || limit < 1) return PAGE_DEFAULT;
  return Math.min(Math.floor(limit), PAGE_MAX);
}

/** Argumentos Prisma para buscar uma página: uma linha a mais indica se há seguinte. */
export function cursorTake(limit: number, cursor?: string | null): { take: number; cursor?: { id: string }; skip?: number } {
  return { take: limit + 1, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}) };
}

/** Corta a linha extra e devolve o cursor seguinte. */
export function toCursorPage<T extends { id: string }>(rows: T[], limit: number): { items: T[]; nextCursor: string | null } {
  const hasMore = rows.length > limit;
  const items = hasMore ? rows.slice(0, limit) : rows;
  return { items, nextCursor: hasMore ? items[items.length - 1]!.id : null };
}
