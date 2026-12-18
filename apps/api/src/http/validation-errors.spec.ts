import { describe, expect, it, vi } from 'vitest';
import type { ArgumentsHost } from '@nestjs/common';
import { ValidationError } from 'class-validator';
import { validationExceptionFactory } from './validation-errors';
import { ProblemDetailsFilter } from './problem-details.filter';

function error(property: string, constraints: Record<string, string>, children: ValidationError[] = []) {
  return Object.assign(new ValidationError(), { property, constraints, children });
}

function render(exception: unknown) {
  const json = vi.fn();
  const response = { status: vi.fn(() => ({ type: vi.fn(() => ({ json })) })) };
  const host = { switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url: '/api/v1/x', method: 'POST' }) }) };
  new ProblemDetailsFilter(true).catch(exception, host as unknown as ArgumentsHost);
  return json.mock.calls[0]![0] as Record<string, unknown>;
}

describe('validation problems name the field that failed (#153)', () => {
  it('groups each message under its property, not under the first word of the message', () => {
    const exception = validationExceptionFactory([
      error('newPassword', { length: 'a nova palavra-passe tem de ter entre 12 e 200 caracteres' }),
      error('amount', { isNumberString: 'montante inválido' }),
    ]);
    const problem = render(exception);
    expect(problem).toMatchObject({
      status: 400,
      errors: {
        newPassword: ['a nova palavra-passe tem de ter entre 12 e 200 caracteres'],
        amount: ['montante inválido'],
      },
    });
    expect(problem.errors).not.toHaveProperty('a');
  });

  it('names nested failures with their path', () => {
    const exception = validationExceptionFactory([error('address', {}, [error('zip', { matches: 'código postal inválido' })])]);
    expect(render(exception).errors).toEqual({ 'address.zip': ['código postal inválido'] });
  });
});
