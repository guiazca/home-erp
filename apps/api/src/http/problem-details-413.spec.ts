import { describe, expect, it, vi } from 'vitest';
import type { ArgumentsHost } from '@nestjs/common';
import { ProblemDetailsFilter } from './problem-details.filter';

describe('ProblemDetailsFilter parser errors', () => {
  it('maps an oversized payload (status 413) to a 413 problem instead of a 500', () => {
    const json = vi.fn();
    const response = { status: vi.fn(() => ({ type: vi.fn(() => ({ json })) })) };
    const host = { switchToHttp: () => ({ getResponse: () => response, getRequest: () => ({ url: '/api/v1/x', method: 'POST' }) }) };
    new ProblemDetailsFilter(true).catch(
      Object.assign(new Error('request entity too large'), { status: 413, type: 'entity.too.large' }),
      host as unknown as ArgumentsHost,
    );
    expect(response.status).toHaveBeenCalledWith(413);
    expect(JSON.stringify(json.mock.calls[0])).not.toContain('too large'.toUpperCase());
  });
});
