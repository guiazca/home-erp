import type { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { logFailure } from './log-failure';

function fakeLogger() {
  const error = vi.fn();
  return { logger: { error } as unknown as Logger, error };
}

describe('logFailure', () => {
  it('logs the description and the error message', () => {
    const { logger, error } = fakeLogger();
    logFailure(logger, 're-audit after refund change failed')(new Error('connection reset'));
    expect(error).toHaveBeenCalledWith('re-audit after refund change failed: connection reset');
  });

  it('logs "unknown" for a non-Error rejection and never the raw value', () => {
    const { logger, error } = fakeLogger();
    logFailure(logger, 'failed')({ password: 'secret' });
    expect(error).toHaveBeenCalledWith('failed: unknown');
  });
  it('logs a Prisma error by class and code only: its message quotes the values of the query (senior review FIN-46)', () => {
    const { logger, error } = fakeLogger();
    // Same shape as a Prisma known-request error: its class name and code (no import, shared/ stays free of Prisma).
    const failure = Object.assign(new Error('Unique constraint failed: VALOR-SENTINELA'), {
      name: 'PrismaClientKnownRequestError',
      code: 'P2002',
    });
    logFailure(logger, 'failed')(failure);
    const logged = JSON.stringify(error.mock.calls);
    expect(logged).not.toContain('VALOR-SENTINELA');
    expect(logged).toContain('P2002');
  });
});
