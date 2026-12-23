import { describe, expect, it, vi } from 'vitest';
import type { ArgumentsHost } from '@nestjs/common';
import { BadRequestException, ConflictException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { ProblemDetailsFilter } from './problem-details.filter';
import { validationExceptionFactory } from './validation-errors';
import { ValidationError } from 'class-validator';

function render(exception: unknown) {
  const json = vi.fn();
  const response = { status: vi.fn(() => ({ type: vi.fn(() => ({ json })) })) };
  const host = { switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url: '/api/v1/x', method: 'POST' }) }) };
  new ProblemDetailsFilter(true).catch(exception, host as unknown as ArgumentsHost);
  return json.mock.calls[0]![0] as Record<string, unknown>;
}

function error(property: string, constraints: Record<string, string>) {
  return Object.assign(new ValidationError(), { property, constraints, children: [] });
}

describe('problems carry a catalog code next to the text (ADR-0036, ponto 3)', () => {
  it('gives a unique-constraint conflict its catalog code and keeps the detail', () => {
    const exception = new Prisma.PrismaClientKnownRequestError('Unique constraint failed', {
      code: 'P2002',
      clientVersion: '6.19.3',
    });
    expect(render(exception)).toMatchObject({
      status: 409,
      detail: 'Já existe um registo com estes valores.',
      messageCode: 'PRISMA_UNIQUE_CONFLICT',
    });
  });

  it('gives an internal error its code without the internal detail in production', () => {
    const problem = render(new Error('secret internal detail'));
    expect(problem).toMatchObject({ status: 500, messageCode: 'INTERNAL_ERROR' });
    expect(JSON.stringify(problem)).not.toContain('secret internal detail');
  });

  it('adds fieldCodes parallel to errors for a validation failure', () => {
    const exception = validationExceptionFactory([
      error('newPassword', { length: 'newPassword must be longer than or equal to 12 characters' }),
      error('name', { matches: 'a palavra tem de ter letras' }),
    ]);
    expect(render(exception)).toMatchObject({
      status: 400,
      messageCode: 'VALIDATION_FAILED',
      errors: { newPassword: ['Tamanho inválido.'], name: ['a palavra tem de ter letras'] },
      fieldCodes: { newPassword: ['VALIDATION_LENGTH'], name: [null] },
    });
  });

  it('does not add messageCode to a plain HTTP exception it does not classify', () => {
    const problem = render(new BadRequestException('Mensagem específica do serviço.'));
    expect(problem).toMatchObject({ detail: 'Mensagem específica do serviço.' });
    expect(problem).not.toHaveProperty('messageCode');
  });

  it('passes a domain refusal its messageCode and the values for its catalog text', () => {
    const problem = render(
      new ConflictException({
        message: 'Já existe uma conta chamada Caixa.',
        messageCode: 'ACCOUNT_NAME_TAKEN',
        messageParams: { name: 'Caixa' },
      }),
    );
    expect(problem).toMatchObject({
      status: 409,
      detail: 'Já existe uma conta chamada Caixa.',
      messageCode: 'ACCOUNT_NAME_TAKEN',
      messageParams: { name: 'Caixa' },
    });
  });
});
