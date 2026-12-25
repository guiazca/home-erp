import type { Logger } from '@nestjs/common';

/**
 * Handler for a best-effort side effect that must not fail the request: it logs the error and
 * swallows it. An ordinary error is logged by its message. A Prisma error is logged by its class
 * and code only, because its message quotes the values of the query (I6, senior review FIN-46).
 * Anything that is not an Error is logged as "unknown", never as the raw value.
 *
 * Prisma errors are recognised by their class name, so this file keeps no dependency on the
 * persistence layer (shared/ may not import it, ADR-0005).
 */
export function logFailure(logger: Logger, description: string) {
  return (error: unknown): void => {
    if (!(error instanceof Error)) {
      logger.error(`${description}: unknown`);
      return;
    }
    if (error.name.startsWith('Prisma')) {
      const code = (error as { code?: unknown }).code;
      logger.error(`${description}: ${error.name}${typeof code === 'string' ? ` ${code}` : ''}`);
      return;
    }
    logger.error(`${description}: ${error.message}`);
  };
}
