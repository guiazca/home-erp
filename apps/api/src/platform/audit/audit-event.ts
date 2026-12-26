import { Prisma } from '@prisma/client';
import { newId } from '../../shared/id';
import { currentRequestId } from '../../shared/request-context';

/** Identity of an audit event: spread into the data of every `auditEvent.create`. */
export function auditStamp(): { id: string; requestId: string | undefined } {
  return { id: newId(), requestId: currentRequestId() };
}

/** Never stored, not even in part. */
const SECRET_KEY = /password|secret|token|hash|documentUrl/i;
/** Stored with the last four characters only. */
const NUMBER_KEY = /iban|accountNumber|cardNumber|customerRef|extraIdentifiers/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// An IBAN, or 12 to 19 digits (cards and account numbers), typed into a name or a note.
const FULL_NUMBER = /\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]{4}){2,7}(?: ?[A-Z0-9]{1,3})?\b|\b\d(?:[ -]?\d){11,18}\b/g;

const lastFour = (value: string) => `****${value.replace(/[^A-Za-z0-9]/g, '').slice(-4)}`;

function sanitize(key: string, value: unknown): Prisma.InputJsonValue | null {
  if (value === null || value === undefined) return null;
  if (SECRET_KEY.test(key)) return '[redacted]';
  if (value instanceof Date) return value.toISOString();
  if (Prisma.Decimal.isDecimal(value)) return value.toString();
  if (Array.isArray(value)) return value.map((item) => sanitize(key, item));
  if (typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, sanitize(NUMBER_KEY.test(key) ? key : k, v)]));
  }
  if (typeof value === 'boolean') return value;
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  if (NUMBER_KEY.test(key)) return lastFour(text);
  return UUID.test(text) ? text : text.replace(FULL_NUMBER, lastFour);
}

/**
 * The values of `fields` before and after a change (FIN-021). `before` is null for a creation and
 * `after` is null for a removal. Only what differs is kept; a field left undefined in `after` was
 * not touched. Full account and card numbers and secrets never get in (invariant I6).
 */
export function auditChanges(before: object | null, after: object | null, fields: readonly string[]): Prisma.InputJsonObject {
  const changes: Record<string, Prisma.InputJsonObject> = {};
  for (const field of fields) {
    const next = after ? (after as Record<string, unknown>)[field] : null;
    if (next === undefined) continue;
    const previous = before ? (before as Record<string, unknown>)[field] : null;
    // Compared before masking: two numbers with the same ending are still a change.
    if (JSON.stringify(previous ?? null) === JSON.stringify(next ?? null)) continue;
    changes[field] = { before: sanitize(field, previous), after: sanitize(field, next) };
  }
  return changes;
}
