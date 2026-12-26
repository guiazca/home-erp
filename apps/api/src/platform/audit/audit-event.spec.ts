import { readdirSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { Prisma } from '@prisma/client';
import { describe, expect, it } from 'vitest';
import { auditChanges, auditStamp } from './audit-event';
import { runWithRequestId } from '../../shared/request-context';

describe('auditChanges', () => {
  it('keeps the values before and after, only for what changed', () => {
    const before = { name: 'Card', creditLimit: new Prisma.Decimal('2000'), lastFour: '1234' };
    expect(
      auditChanges(before, { creditLimit: new Prisma.Decimal('5000'), lastFour: '1234' }, ['name', 'creditLimit', 'lastFour']),
    ).toEqual({ creditLimit: { before: '2000', after: '5000' } });
  });

  it('records a creation and a removal', () => {
    expect(auditChanges(null, { pattern: 'abc' }, ['pattern'])).toEqual({ pattern: { before: null, after: 'abc' } });
    expect(auditChanges({ pattern: 'abc' }, null, ['pattern'])).toEqual({ pattern: { before: 'abc', after: null } });
  });

  it('never stores a full number or a secret', () => {
    const after = {
      iban: 'PT50000201231234567890154',
      notes: 'card 4111 1111 1111 1111, IBAN PT50 0002 0123 1234 5678 9015 4',
      extraIdentifiers: { nib: '000201231234567890154' },
      passwordHash: 'x',
      categoryId: '01900000-0000-7000-8000-000000000001',
    };
    expect(auditChanges(null, after, Object.keys(after))).toEqual({
      iban: { before: null, after: '****0154' },
      notes: { before: null, after: 'card ****1111, IBAN ****0154' },
      extraIdentifiers: { before: null, after: { nib: '****0154' } },
      passwordHash: { before: null, after: '[redacted]' },
      categoryId: { before: null, after: after.categoryId },
    });
  });
});

describe('auditStamp', () => {
  it('carries the id of the running request', () => {
    expect(runWithRequestId('request-0001', () => auditStamp().requestId)).toBe('request-0001');
    expect(auditStamp().requestId).toBeUndefined();
  });

  it('is used by every audit event the application writes', () => {
    const root = resolve(__dirname, '../..');
    const files = (readdirSync(root, { recursive: true }) as string[]).filter((f) => f.endsWith('.ts') && !f.endsWith('.spec.ts'));
    const missing = files.flatMap((file) =>
      readFileSync(join(root, file), 'utf8')
        .split(/auditEvent\.create(?:Many)?\(/)
        .slice(1)
        // The stamp is among the first lines of the data of the call.
        .filter((call) => !call.slice(0, 200).includes('...auditStamp()'))
        .map(() => file),
    );
    expect(missing).toEqual([]);
  });
});
