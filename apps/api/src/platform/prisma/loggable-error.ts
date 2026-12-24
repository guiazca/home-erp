import { Prisma } from '@prisma/client';

export interface LoggableError {
  error: string;
  code?: string;
  stack?: string;
}

/**
 * What the server log may keep of an error (I6). Prisma errors quote the query,
 * values included, in their message, and their stack repeats it, so for those only
 * the class name and the Prisma code are kept: enough to diagnose, nothing a user
 * typed. Any other error keeps its message and stack.
 */
export function loggableError(exception: unknown): LoggableError {
  if (isPrismaError(exception)) {
    const code = (exception as { code?: unknown }).code;
    return { error: exception.name, ...(typeof code === 'string' ? { code } : {}) };
  }
  return {
    error: exception instanceof Error ? exception.message : String(exception),
    stack: exception instanceof Error ? exception.stack : undefined,
  };
}

function isPrismaError(exception: unknown): exception is Error {
  return (
    exception instanceof Prisma.PrismaClientKnownRequestError ||
    exception instanceof Prisma.PrismaClientUnknownRequestError ||
    exception instanceof Prisma.PrismaClientValidationError ||
    exception instanceof Prisma.PrismaClientInitializationError ||
    exception instanceof Prisma.PrismaClientRustPanicError
  );
}
