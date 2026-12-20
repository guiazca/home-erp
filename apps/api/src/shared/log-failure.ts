import type { Logger } from '@nestjs/common';

/**
 * Handler for a best-effort side effect that must not fail the request: it logs the
 * error message and swallows it. Only the message is logged, never the error object,
 * which can carry query parameters or row data.
 */
export function logFailure(logger: Logger, description: string) {
  return (error: unknown): void => {
    logger.error(`${description}: ${error instanceof Error ? error.message : 'unknown'}`);
  };
}
