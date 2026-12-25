import { describe, expect, it, vi } from 'vitest';
import type { ArgumentsHost } from '@nestjs/common';
import { ConflictException } from '@nestjs/common';
import { ProblemDetailsFilter } from './problem-details.filter';

function render(url: string) {
  const json = vi.fn();
  const response = { status: vi.fn(() => ({ type: vi.fn(() => ({ json })) })) };
  const host = { switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url, method: 'GET' }) }) };
  new ProblemDetailsFilter(true).catch(new ConflictException('x'), host as unknown as ArgumentsHost);
  return json.mock.calls[0]![0] as Record<string, unknown>;
}

describe('ProblemDetailsFilter instance', () => {
  it('reports the path without its query string, which may carry personal filters (senior review, 02 L3-06)', () => {
    const problem = render('/api/v1/transactions?search=supermercado&cursor=abc');
    expect(problem.instance).toBe('/api/v1/transactions');
  });

  it('keeps a path with no query string as it is', () => {
    expect(render('/api/v1/accounts').instance).toBe('/api/v1/accounts');
  });
});
