import { describe, expect, it, vi } from 'vitest';
import { Prisma } from '@prisma/client';
import type { ArgumentsHost } from '@nestjs/common';
import { ProblemDetailsFilter } from './problem-details.filter';

function answer(error: unknown) {
  const json = vi.fn((_body: { detail?: string }) => undefined);
  const response = { status: vi.fn((_code: number) => response), type: vi.fn(() => response), json };
  const host = { switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url: '/x', method: 'POST' }) }) };
  new ProblemDetailsFilter(true).catch(error, host as unknown as ArgumentsHost);
  return { status: response.status.mock.calls[0]![0], detail: json.mock.calls[0]![0].detail };
}

describe('numeric overflow (QA-001 FIN-007)', () => {
  // The shape PostgreSQL produces through Prisma, taken from a real failure.
  const pg =
    'Error occurred during query execution: ConnectorError(ConnectorError { kind: QueryError(PostgresError { code: "22003", message: "numeric field overflow", severity: "ERROR" }) })';

  it('is a bad request', () => {
    expect(answer(new Prisma.PrismaClientUnknownRequestError(pg, { clientVersion: '6' })).status).toBe(400);
    expect(answer(new Prisma.PrismaClientKnownRequestError('too long', { code: 'P2020', clientVersion: '6' })).status).toBe(400);
  });

  it('does not turn other database failures into the sender\'s fault', () => {
    const other = pg.replace('22003', '40001').replace('numeric field overflow', 'could not serialize');
    expect(answer(new Prisma.PrismaClientUnknownRequestError(other, { clientVersion: '6' })).status).toBe(500);
  });
});
