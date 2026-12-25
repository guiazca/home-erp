import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { Request, Response } from 'express';
import { MAX_JSON_DEPTH, exceedsJsonDepth, rejectExcessiveNesting } from './json-depth.middleware';

function nestedObject(levels: number): unknown {
  let value: unknown = 'fim';
  for (let i = 0; i < levels; i += 1) value = { next: value };
  return value;
}

function nestedArray(levels: number): unknown {
  let value: unknown = 'fim';
  for (let i = 0; i < levels; i += 1) value = [value];
  return value;
}

function run(body: unknown) {
  const next = vi.fn();
  const json = vi.fn();
  const status = vi.fn((_code: number) => res);
  const res = { status, type: vi.fn(() => res), json } as unknown as Response;
  rejectExcessiveNesting({ originalUrl: '/api/v1/people', body } as unknown as Request, res, next);
  return { passed: next.mock.calls.length === 1, status: status.mock.calls[0]?.[0], json: json.mock.calls[0]?.[0] };
}

describe('JSON nesting depth (ROB-01)', () => {
  it('a body nested far beyond the limit is a controlled bad request, not a 500', () => {
    // ~3000 levels overflowed the stack in the validation pipe (500 in the audit).
    const result = run(nestedObject(3000));
    expect(result.passed).toBe(false);
    expect(result.status).toBe(400);
    expect(result.json).toMatchObject({ status: 400, title: 'Pedido inválido' });
  });

  it('nested arrays beyond the limit are refused too', () => {
    expect(run(nestedArray(3000)).status).toBe(400);
  });

  it('a body at the limit and ordinary bodies pass', () => {
    expect(run(nestedObject(MAX_JSON_DEPTH)).passed).toBe(true);
    expect(run({ lines: [{ description: 'x', amount: '1.00' }], n: null, ok: true }).passed).toBe(true);
  });

  it('one level beyond the limit is refused', () => {
    expect(exceedsJsonDepth(nestedObject(MAX_JSON_DEPTH + 1))).toBe(true);
    expect(exceedsJsonDepth(nestedObject(MAX_JSON_DEPTH))).toBe(false);
  });

  it('does not walk a binary body, which reaches it before authentication (INC-21)', () => {
    const values = vi.spyOn(Object, 'values');
    try {
      expect(run(Buffer.alloc(1024)).passed).toBe(true);
      expect(values.mock.calls.some(([value]) => ArrayBuffer.isView(value))).toBe(false);
    } finally {
      values.mockRestore();
    }
  });

  it('requests without a body pass', () => {
    expect(run(undefined).passed).toBe(true);
  });

  it('is installed in the application', () => {
    // Without this, removing the line from main.ts would go unnoticed.
    expect(readFileSync(join(__dirname, '../../main.ts'), 'utf8')).toContain('app.use(rejectExcessiveNesting);');
  });
});
