import { Prisma } from '@prisma/client';
import { sha256Hex } from '../../../shared/hash';

/**
 * Canonical digest of a money request (financial audit, FIN-009), so an idempotency key reused
 * with any different field is refused. It is stored after the key on the creation audit event of
 * the movement (`<key>#<digest>`), written in the same database transaction.
 */

const AMOUNT_FIELDS = new Set(['amount', 'receivedAmount', 'feeAmount', 'originalAmount', 'totalAmount', 'financedAmount', 'exchangeRate']);
const CURRENCY_FIELDS = new Set(['currency', 'receivedCurrency', 'originalCurrency']);

/** Fields in a fixed order; what is absent, empty or false is the same request. */
function canonical(value: unknown, field?: string): unknown {
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'string') {
    if (field && AMOUNT_FIELDS.has(field)) return new Prisma.Decimal(value).toFixed();
    return field && CURRENCY_FIELDS.has(field) ? value.toUpperCase() : value;
  }
  if (Array.isArray(value)) return value.map((item) => canonical(item));
  if (value === null || typeof value !== 'object') return value;
  return Object.entries(value)
    .filter(([name, item]) => name !== 'idempotencyKey' && item !== undefined && item !== null && item !== '' && item !== false)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([name, item]) => [name, canonical(item, name)]);
}

export function requestDigest(operation: string, request: object): string {
  return sha256Hex(JSON.stringify([operation, canonical(request)]));
}

/** What the audit event stores for a movement written from a request. */
export function keyWithDigest(key: string | undefined, digest: string | undefined): string | undefined {
  return key && digest ? `${key}#${digest}` : key;
}

/**
 * False when the movement was written from another request. A movement recorded before digests
 * existed has none: the caller's comparison of its stored fields is then all there is.
 */
export async function sameRequest(
  db: Prisma.TransactionClient,
  householdId: string,
  transactionId: string,
  digest: string,
): Promise<boolean> {
  const event = await db.auditEvent.findFirst({
    where: { householdId, entityType: 'Transaction', entityId: transactionId, action: { startsWith: 'transaction.created.' } },
    select: { idempotencyKey: true },
  });
  const stored = event?.idempotencyKey?.split('#')[1];
  return stored === undefined || stored === digest;
}
