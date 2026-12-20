import type { Logger } from '@nestjs/common';
import { describe, expect, it, vi } from 'vitest';
import { logFailure } from './log-failure';

function fakeLogger() {
  const error = vi.fn();
  return { logger: { error } as unknown as Logger, error };
}

describe('logFailure', () => {
  it('logs the description and the error message', () => {
    const { logger, error } = fakeLogger();
    logFailure(logger, 're-audit after refund change failed')(new Error('connection reset'));
    expect(error).toHaveBeenCalledWith('re-audit after refund change failed: connection reset');
  });

  it('logs "unknown" for a non-Error rejection and never the raw value', () => {
    const { logger, error } = fakeLogger();
    logFailure(logger, 'failed')({ password: 'secret' });
    expect(error).toHaveBeenCalledWith('failed: unknown');
  });
});
