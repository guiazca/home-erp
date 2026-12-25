import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { hasNulByte, rejectNulBytes } from './nul-byte.middleware';

function run(originalUrl: string, body: unknown = {}, query: unknown = {}) {
  const next = vi.fn();
  const json = vi.fn();
  const status = vi.fn((_code: number) => res);
  const res = { status, type: vi.fn(() => res), json } as unknown as Response;
  rejectNulBytes({ originalUrl, body, query } as unknown as Request, res, next);
  return { passed: next.mock.calls.length === 1, status: status.mock.calls[0]?.[0] };
}

describe('NUL bytes (QA-001 SEC-002)', () => {
  it.each([
    ['in a field', '/api/v1/finance/transactions/expense', { description: 'a\u0000b' }, {}],
    ['nested in a list', '/api/v1/finance/bills', { lines: [{ description: '\u0000' }] }, {}],
    ['in a key', '/api/v1/finance/bills', { ['a\u0000']: 1 }, {}],
    ['in the query', '/api/v1/finance/transactions?search=%00', {}, { search: '\u0000' }],
    ['in the path', '/api/v1/finance/recurring/charges/%00', {}, {}],
  ])('%s is a bad request', (_label, url, body, query) => {
    expect(run(url, body, query)).toEqual({ passed: false, status: 400 });
  });

  it('half of a surrogate pair, which cannot be stored either, is a bad request', () => {
    for (const bad of ['a\ud800b', 'a\udc00', '\ud800']) expect(run('/api/v1/finance/bills', { description: bad }).status).toBe(400);
    expect(run('/api/v1/finance/bills', { description: 'família 👨‍👩‍👧' }).passed).toBe(true);
  });

  it('is installed in the application', () => {
    // The unit tests do not boot the application: without this, removing the
    // line from main.ts would go unnoticed.
    expect(readFileSync(join(__dirname, '../../main.ts'), 'utf8')).toContain('app.use(rejectNulBytes);');
  });

  it('lets everything else through, including text that only mentions it', () => {
    expect(run('/api/v1/finance/transactions/expense', { description: 'zero \\u0000 0', amount: '1', n: null, ok: true }).passed).toBe(
      true,
    );
  });

  it('leaves the import routes as they were', () => {
    expect(run('/api/v1/finance/imports', { content: 'a\u0000' }).passed).toBe(true);
    expect(run('/api/v1/importsx', { content: 'a\u0000' }).passed).toBe(false);
  });

  it('does not walk a binary body, which reaches it before authentication (INC-21)', () => {
    const entries = vi.spyOn(Object, 'entries');
    try {
      expect(run('/api/v1/attachments', Buffer.alloc(1024)).passed).toBe(true);
      expect(entries.mock.calls.some(([value]) => ArrayBuffer.isView(value))).toBe(false);
    } finally {
      entries.mockRestore();
    }
  });

  it('survives a very deep body', () => {
    let deep: unknown = 'x';
    for (let i = 0; i < 200_000; i++) deep = [deep];
    expect(hasNulByte(deep)).toBe(false);
  });
});
