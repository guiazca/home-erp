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

/** A posse de um identificador NUNCA é autorização. Ver invariante I2. */
export function isUuid(value: unknown): value is string {
  return (
    typeof value === 'string' &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(value)
  );
}

/** Forma de um UUID (qualquer versão). Um cursor que não a tenha nunca chega ao Prisma (coluna uuid). */
export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
