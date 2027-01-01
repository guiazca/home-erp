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

describe('a coded refusal carries its code and values, never a translated text (ADR-0064)', () => {
  it('sends the code alongside, and no detail text', () => {
    const problem = render(new BadRequestException({ messageCode: 'ACCOUNT_OPENING_BALANCE_LOCKED' }));
    expect(problem).toMatchObject({
      status: 400,
      messageCode: 'ACCOUNT_OPENING_BALANCE_LOCKED',
    });
    expect(problem).not.toHaveProperty('detail');
  });

  it('sends the placeholder values from messageParams, for the client to fill', () => {
    const problem = render(new BadRequestException({ messageCode: 'AUTH_PASSWORD_TOO_SHORT', messageParams: { min: 12 } }));
    expect(problem).toMatchObject({
      messageCode: 'AUTH_PASSWORD_TOO_SHORT',
      messageParams: { min: 12 },
    });
    expect(problem).not.toHaveProperty('detail');
  });
});
