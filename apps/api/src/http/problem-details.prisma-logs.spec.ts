import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ArgumentsHost } from '@nestjs/common';
import { Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ProblemDetailsFilter } from './problem-details.filter';

/** A value the request carried. It must never reach the server log. */
const SECRET_VALUE = 'VALOR-SENTINELA-NAO-REGISTAR';

function render(exception: unknown) {
  const json = vi.fn();
  const response = { status: vi.fn(() => ({ type: vi.fn(() => ({ json })) })) };
  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => ({ url: '/api/v1/x', method: 'POST' }),
    }),
  };
  new ProblemDetailsFilter(true).catch(exception, host as unknown as ArgumentsHost);
  return json.mock.calls[0]![0] as Record<string, unknown>;
}

/** Everything the filter wrote to the server log, error and warning levels together. */
function logged(spies: { mock: { calls: unknown[][] } }[]): string {
  return spies.flatMap((spy) => spy.mock.calls.map((call) => JSON.stringify(call))).join('\n');
}

describe('ProblemDetailsFilter keeps Prisma error text out of the server log', () => {
  afterEach(() => vi.restoreAllMocks());

  it('logs a known Prisma error without its message, which can carry the query values', () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    const problem = render(
      new Prisma.PrismaClientKnownRequestError(
        `Invalid \`prisma.user.create()\` invocation: data: { passwordHash: "${SECRET_VALUE}" }`,
        { code: 'P2000', clientVersion: '6.19.3' },
      ),
    );

    expect(problem).toMatchObject({ status: 500 });
    expect(logged([error, warn])).not.toContain(SECRET_VALUE);
    // The code is enough to diagnose it: it says what kind of failure it was.
    expect(logged([error])).toContain('P2000');
  });

  it('logs a Prisma validation error without its message or stack', () => {
    const error = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    const warn = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    render(
      new Prisma.PrismaClientValidationError(`Unknown argument \`note\`: "${SECRET_VALUE}"`, {
        clientVersion: '6.19.3',
      }),
    );

    expect(logged([error, warn])).not.toContain(SECRET_VALUE);
    expect(logged([error])).toContain('PrismaClientValidationError');
  });
});
