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

describe('default class-validator messages reach the user in pt-PT (ADR-0036)', () => {
  it('translates a default message by its constraint', () => {
    const exception = validationExceptionFactory([
      error('newPassword', { length: 'newPassword must be longer than or equal to 12 characters' }),
    ]);
    expect(render(exception).errors).toEqual({ newPassword: ['Tamanho inválido.'] });
  });

  it('keeps a custom message written in Portuguese as it is', () => {
    const custom = 'a nova palavra-passe tem de ter entre 12 e 200 caracteres';
    const exception = validationExceptionFactory([error('newPassword', { length: custom })]);
    expect(render(exception).errors).toEqual({ newPassword: [custom] });
  });

  it('uses a Portuguese fallback for a constraint it does not know', () => {
    const exception = validationExceptionFactory([error('amount', { someUnknownRule: 'amount must be something odd' })]);
    expect(render(exception).errors).toEqual({ amount: ['Valor inválido.'] });
  });

  it('never returns an English default text for the known constraints', () => {
    const exception = validationExceptionFactory([
      error('name', { isString: 'name must be a string', isNotEmpty: 'name should not be empty' }),
      error('flag', { whitelistValidation: 'property flag should not exist' }),
    ]);
    const problem = render(exception) as { errors: Record<string, string[]>; detail: string };
    expect(problem.errors).toEqual({ name: ['Tem de ser texto.', 'Não pode estar vazio.'], flag: ['Campo não reconhecido.'] });
    expect(JSON.stringify(problem.errors)).not.toMatch(/must|should|property/);
  });
});

describe('validation problems carry catalog codes (ADR-0036, ponto 3)', () => {
  it('gives a default message its constraint code and a custom message none', () => {
    const exception = validationExceptionFactory([
      error('name', { isString: 'name must be a string' }),
      error('newPassword', { length: 'a nova palavra-passe tem de ter entre 12 e 200 caracteres' }),
    ]);
    expect(render(exception)).toMatchObject({
      fieldCodes: { name: ['VALIDATION_IS_STRING'], newPassword: [null] },
    });
  });

  it('uses the generic invalid code for a constraint it does not know', () => {
    const exception = validationExceptionFactory([error('amount', { someUnknownRule: 'amount must be something odd' })]);
    expect(render(exception).fieldCodes).toEqual({ amount: ['VALIDATION_INVALID'] });
  });
});
