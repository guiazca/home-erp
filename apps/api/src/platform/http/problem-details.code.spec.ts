import { describe, expect, it, vi } from 'vitest';
import type { ArgumentsHost } from '@nestjs/common';
import { ConflictException } from '@nestjs/common';
import { ProblemDetailsFilter } from './problem-details.filter';

function render(exception: unknown) {
  const json = vi.fn();
  const response = { status: vi.fn(() => ({ type: vi.fn(() => ({ json })) })) };
  const host = { switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url: '/api/v1/x', method: 'POST' }) }) };
  new ProblemDetailsFilter(true).catch(exception, host as unknown as ArgumentsHost);
  return json.mock.calls[0]![0] as Record<string, unknown>;
}

describe('ProblemDetailsFilter machine-readable codes', () => {
  it('passes the code of a deliberate refusal to the client, with its message', () => {
    const problem = render(new ConflictException({ message: 'Já existe uma despesa.', code: 'CARD_PAYMENT_BANK_EXPENSE' }));
    expect(problem).toMatchObject({ status: 409, detail: 'Já existe uma despesa.', code: 'CARD_PAYMENT_BANK_EXPENSE' });
  });

  it('adds no code to an ordinary 409', () => {
    const problem = render(new ConflictException('O cartão foi alterado entretanto.'));
    expect(problem).toMatchObject({ status: 409, detail: 'O cartão foi alterado entretanto.' });
    expect(problem).not.toHaveProperty('code');
  });
});
