import { v7 as uuidv7 } from 'uuid';

/**
 * Identificadores UUIDv7 gerados pela aplicação. ADR-0012.
 *
 * Gerar na aplicação — e não na base de dados — permite conhecer o id antes da
 * escrita, o que simplifica outbox, importações em lote e a construção de
 * grafos de objetos relacionados numa única transação.
 */
export function newId(): string {
  return uuidv7();
}

/** Shape of a UUID (any version). A cursor without it never reaches Prisma (uuid column). */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
