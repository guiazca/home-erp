import type { Logger } from '@nestjs/common';
import { loggableError } from '../platform/prisma/loggable-error';

/**
 * Handler for a best-effort side effect that must not fail the request: it logs the error and
 * swallows it. The message of an ordinary error is logged; a Prisma error only by its class and
 * code, because its message quotes the values of the query (I6, senior review FIN-46). Anything
 * that is not an Error is logged as "unknown", never as the raw value.
 */
export function logFailure(logger: Logger, description: string) {
  return (error: unknown): void => {
    if (!(error instanceof Error)) {
      logger.error(`${description}: unknown`);
      return;
    }
    const { error: text, code } = loggableError(error);
    logger.error(`${description}: ${text}${code ? ` ${code}` : ''}`);
  };
}
