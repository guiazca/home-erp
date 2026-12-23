import { describe, expect, it, vi } from 'vitest';
import type { ArgumentsHost } from '@nestjs/common';
import { BadRequestException } from '@nestjs/common';
import { ProblemDetailsFilter } from './problem-details.filter';

function render(exception: unknown) {
  const json = vi.fn();
  const response = { status: vi.fn(() => ({ type: vi.fn(() => ({ json })) })) };
  const host = { switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url: '/api/v1/x', method: 'POST' }) }) };
  new ProblemDetailsFilter(true).catch(exception, host as unknown as ArgumentsHost);
  return json.mock.calls[0]![0] as Record<string, unknown>;
}

describe('a coded refusal takes its detail from the catalog (ADR-0036, opção B)', () => {
  it('fills detail from the errors catalog, with the code alongside', () => {
    const problem = render(new BadRequestException({ messageCode: 'ACCOUNT_OPENING_BALANCE_LOCKED' }));
    expect(problem).toMatchObject({
      status: 400,
      messageCode: 'ACCOUNT_OPENING_BALANCE_LOCKED',
      detail: 'O saldo inicial só se altera enquanto a conta não tem movimentos.',
    });
  });

  it('interpolates the catalog placeholders from messageParams', () => {
    const problem = render(new BadRequestException({ messageCode: 'AUTH_PASSWORD_TOO_SHORT', messageParams: { min: 12 } }));
    expect(problem).toMatchObject({
      messageCode: 'AUTH_PASSWORD_TOO_SHORT',
      detail: 'A palavra-passe tem de ter pelo menos 12 caracteres.',
    });
  });
});
