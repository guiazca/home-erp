import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { ArgumentsHost } from '@nestjs/common';
import { ProblemDetailsFilter } from './problem-details.filter';
import { errorText } from '../../shared/error-catalog';

/** Answers one exception as the HTTP layer would; `production` selects the public detail. */
function answer(error: unknown, production: boolean) {
  const json = vi.fn((_body: { detail?: string; code?: string; messageCode?: string }) => undefined);
  const response = { status: vi.fn((_code: number) => response), type: vi.fn(() => response), json };
  const host = { switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url: '/x', method: 'POST' }) }) };
  new ProblemDetailsFilter(production).catch(error, host as unknown as ArgumentsHost);
  return { status: response.status.mock.calls[0]![0], body: json.mock.calls[0]![0] };
}

// PRF-003 (issue #156): a transaction that ran past Prisma's limit is rolled back.
// It was answered as a generic 500 «Erro interno». It must say so, with its own code.
describe('interactive transaction timeout (PRF-003)', () => {
  const timeout = () =>
    new Prisma.PrismaClientKnownRequestError('Transaction API error: Transaction already closed', { code: 'P2028', clientVersion: '6' });

  it('is a 503 with the machine-readable code TRANSACTION_TIMEOUT', () => {
    const { status, body } = answer(timeout(), true);
    expect(status).toBe(503);
    expect(body.code).toBe('TRANSACTION_TIMEOUT');
  });

  // The text is rendered by the web from its own catalog (ADR-0064): the API sends only the code.
  it('does not suggest success and does not invite a blind repeat, in the catalog text of its code', () => {
    const { body } = answer(timeout(), true);
    expect(body.messageCode).toBe('TRANSACTION_TIMEOUT');
    expect(body).not.toHaveProperty('detail');
    expect(errorText('TRANSACTION_TIMEOUT')).toContain('não foi concluída');
    expect(errorText('TRANSACTION_TIMEOUT')).toContain('Confirme');
  });

  it('does not expose the Prisma code, even outside production', () => {
    const { body } = answer(timeout(), false);
    expect(JSON.stringify(body)).not.toContain('P2028');
    expect(JSON.stringify(body)).not.toContain('Prisma');
  });
});
