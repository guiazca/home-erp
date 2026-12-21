import { HttpException, type ArgumentsHost } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { errorText } from './error-catalog';
import { rejectExcessiveNesting } from './json-depth.middleware';
import { rejectNulBytes } from './nul-byte.middleware';
import { sameOriginGuard } from './same-origin.middleware';
import { ProblemDetailsFilter } from './problem-details.filter';
import { validationExceptionFactory } from './validation-errors';
import type { ValidationError } from 'class-validator';

/**
 * ADR-0036, opção B: the texts the HTTP layer sends live in packages/i18n. A code
 * that is not in the catalog would reach the person as the bare key, so each one is
 * checked here, and each response is checked against the catalog text.
 */

function fakeResponse() {
  const json = vi.fn();
  const res = { status: vi.fn(() => res), type: vi.fn(() => res), json } as unknown as Response;
  return { res, json };
}

function render(exception: unknown) {
  const json = vi.fn();
  const response = { status: vi.fn(() => ({ type: vi.fn(() => ({ json })) })) };
  const host = {
    switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url: '/api/v1/x', method: 'POST' }) }),
  };
  new ProblemDetailsFilter(true).catch(exception, host as unknown as ArgumentsHost);
  return json.mock.calls[0]![0] as Record<string, unknown>;
}

describe('HTTP texts come from the catalog (ADR-0036, opção B)', () => {
  it('every code the HTTP layer uses has a catalog text', () => {
    const codes = [
      'PROBLEM_TITLE_BAD_REQUEST',
      'PROBLEM_TITLE_UNAUTHORIZED',
      'PROBLEM_TITLE_FORBIDDEN',
      'PROBLEM_TITLE_NOT_FOUND',
      'PROBLEM_TITLE_CONFLICT',
      'PROBLEM_TITLE_UNPROCESSABLE',
      'PROBLEM_TITLE_TOO_MANY_REQUESTS',
      'PROBLEM_TITLE_ERROR',
      'PROBLEM_TITLE_INTERNAL_ERROR',
      'PROBLEM_TITLE_TRANSACTION_TIMEOUT',
      'JSON_TOO_DEEP',
      'NUL_BYTE_REFUSED',
      'SAME_ORIGIN_REFUSED',
      'VALIDATION_FAILED',
      'NUMERIC_OVERFLOW',
      'PAYLOAD_TOO_LARGE',
      'BAD_REQUEST',
      'INTERNAL_ERROR',
      'PRISMA_UNIQUE_CONFLICT',
      'PRISMA_NOT_FOUND',
      'PRISMA_REFERENCE_CONFLICT',
      'TRANSACTION_TIMEOUT',
    ];
    expect(codes.filter((code) => errorText(code) === undefined)).toEqual([]);
  });

  it('a refusal of the request parser gets its title and detail from the catalog', () => {
    const problem = render(Object.assign(new Error('request aborted'), { status: 413 }));
    expect(problem).toMatchObject({
      status: 413,
      detail: errorText('PAYLOAD_TOO_LARGE'),
      messageCode: 'PAYLOAD_TOO_LARGE',
    });
  });

  it('an unknown status has the catalog fallback title, not an English or literal one', () => {
    const problem = render(new HttpException('teapot', 418));
    expect(problem).toMatchObject({ title: 'Erro' });
  });

  it('a production 500 keeps the generic catalog detail and no stack', () => {
    const problem = render(new Error('secret internal detail'));
    expect(problem).toMatchObject({
      title: 'Erro interno',
      status: 500,
      detail: errorText('INTERNAL_ERROR'),
      messageCode: 'INTERNAL_ERROR',
    });
    expect(JSON.stringify(problem)).not.toContain('secret internal detail');
  });

  it('a validation failure has the catalog detail and the per-field catalog texts', () => {
    const errors: ValidationError[] = [
      { property: 'name', constraints: { isString: 'name must be a string' }, children: [] },
    ];
    const problem = render(validationExceptionFactory(errors));
    expect(problem).toMatchObject({
      status: 400,
      title: 'Pedido inválido',
      detail: errorText('VALIDATION_FAILED'),
      messageCode: 'VALIDATION_FAILED',
      errors: { name: [errorText('VALIDATION_IS_STRING')] },
    });
  });

  it('the nesting refusal sends the catalog title and detail', () => {
    const { res, json } = fakeResponse();
    const body: Record<string, unknown> = {};
    let cursor = body;
    for (let i = 0; i < 40; i++) cursor = cursor['next'] = {} as Record<string, unknown>;
    rejectExcessiveNesting({ originalUrl: '/api/v1/people', body } as unknown as Request, res, vi.fn() as NextFunction);
    expect(json).toHaveBeenCalledWith({
      type: 'https://home-erp.local/problems/bad-request',
      title: 'Pedido inválido',
      status: 400,
      detail: errorText('JSON_TOO_DEEP'),
    });
  });

  it('the NUL refusal sends the catalog detail', () => {
    const { res, json } = fakeResponse();
    rejectNulBytes({ originalUrl: '/api/v1/people?q=%00', body: {}, query: {} } as unknown as Request, res, vi.fn() as NextFunction);
    expect(json).toHaveBeenCalledWith(expect.objectContaining({ detail: errorText('NUL_BYTE_REFUSED'), title: 'Pedido inválido' }));
  });

  it('the same-origin refusal sends the catalog title and detail', () => {
    const { res, json } = fakeResponse();
    sameOriginGuard(['https://erp.example'])(
      { method: 'POST', headers: { origin: 'https://evil.example', host: 'erp.example' } } as unknown as Request,
      res,
      vi.fn() as NextFunction,
    );
    expect(json).toHaveBeenCalledWith(
      expect.objectContaining({ title: 'Sem permissão', status: 403, detail: errorText('SAME_ORIGIN_REFUSED') }),
    );
  });
});
