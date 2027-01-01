import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common';
import type { Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import { errorText, textOrCode } from '../../shared/error-catalog';
import { loggableError } from '../prisma/loggable-error';

/**
 * Erros no formato Problem Details (RFC 9457).
 *
 * Em produção NENHUMA stack trace chega ao cliente. O detalhe fica no log do
 * servidor, ligado pelo correlation id. Ver invariante I7.
 */

interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  correlationId?: string;
  errors?: Record<string, string[]>;
  /** Machine-readable reason for a refusal the screens treat specially (e.g. CARD_PAYMENT_BANK_EXPENSE). */
  code?: string;
  /**
   * Stable key of the catalog `errors` (packages/i18n): the client translates it
   * instead of showing `detail`. `detail` stays for old clients (ADR-0036, ponto 3).
   */
  messageCode?: string;
  /** Parallel to `errors`: the catalog code of each message, or null for a custom one. */
  fieldCodes?: Record<string, (string | null)[]>;
  /** Values for the placeholders of the catalog text of `messageCode`. Never sensitive data. */
  messageParams?: Record<string, string | number>;
}

@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('HTTP');

  constructor(private readonly isProduction: boolean) {}

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();
    const correlationId = (request as Request & { correlationId?: string }).correlationId;

    const problem = this.toProblem(exception, request, correlationId);
    // A coded error travels as its code and values only: the client renders the text from its own
    // catalog in the person's language (ADR-0036, ADR-0064). No translated `detail` goes out with it.
    if (problem.messageCode) delete problem.detail;

    if (problem.status >= 500) {
      // Detalhe completo apenas no servidor, sem o texto dos erros do Prisma.
      this.logger.error(
        JSON.stringify({
          msg: 'unhandled_error',
          correlationId,
          // Without the query: it can hold what someone searched for.
          path: request.url.split('?')[0],
          method: request.method,
          ...loggableError(exception),
        }),
      );
    } else {
      this.logger.warn(
        JSON.stringify({
          msg: 'request_failed',
          correlationId,
          // Without the query: it can hold what someone searched for.
          path: request.url.split('?')[0],
          status: problem.status,
          title: problem.title,
        }),
      );
    }

    response.status(problem.status).type('application/problem+json').json(problem);
  }

  private toProblem(exception: unknown, request: Request, correlationId?: string): ProblemDetails {
    // The path only: the query string can carry personal filters, and the log already drops it (senior review, 02 L3-06).
    const instance = request.url.split('?')[0]!;

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();

      let detail: string | undefined;
      let errors: Record<string, string[]> | undefined;
      let code: string | undefined;
      let messageCode: string | undefined;
      let messageParams: Record<string, string | number> | undefined;
      let fieldCodes: Record<string, (string | null)[]> | undefined;

      if (typeof body === 'string') {
        detail = body;
      } else if (typeof body === 'object' && body !== null) {
        const b = body as {
          message?: unknown;
          error?: unknown;
          code?: unknown;
          messageCode?: unknown;
          messageParams?: unknown;
        };
        if (Array.isArray(b.message)) {
          // Saída do ValidationPipe: a fábrica de exceções já indica o campo de cada mensagem.
          const fields = (body as { fields?: unknown }).fields;
          errors = isFieldMap(fields) ? fields : groupValidationMessages(b.message as string[]);
          const codes = (body as { fieldCodes?: unknown }).fieldCodes;
          if (isFieldCodeMap(codes)) fieldCodes = codes;
          detail = textOrCode('VALIDATION_FAILED');
          messageCode = 'VALIDATION_FAILED';
        } else if (typeof b.message === 'string') {
          detail = b.message;
        }
        // Only the explicit, machine-readable codes the code base throws on purpose.
        if (typeof b.code === 'string') code = b.code;
        // A domain refusal names its catalog text (`messageCode`) and the values it needs.
        if (typeof b.messageCode === 'string') messageCode = b.messageCode;
        if (isParams(b.messageParams)) messageParams = b.messageParams;
      }

      // The catalog is the only place the Portuguese text lives (ADR-0036, opção B):
      // a coded refusal gets its `detail` from there, so no copy sits in the code.
      const catalogDetail = messageCode ? errorText(messageCode, messageParams) : undefined;
      if (catalogDetail !== undefined) detail = catalogDetail;

      return {
        type: `https://home-erp.local/problems/${slug(HttpStatus[status] ?? 'error')}`,
        title: titleFor(status),
        status,
        detail,
        instance,
        correlationId,
        errors,
        ...(code ? { code } : {}),
        ...(messageCode ? { messageCode } : {}),
        ...(messageParams ? { messageParams } : {}),
        ...(fieldCodes ? { fieldCodes } : {}),
      };
    }

    // Values that are valid one by one can still add up to more than a column
    // holds (QA-001 FIN-007). The transaction is rolled back; nothing was kept.
    if (isNumericOverflow(exception)) {
      return {
        type: 'https://home-erp.local/problems/bad-request',
        title: titleFor(400),
        status: 400,
        detail: textOrCode('NUMERIC_OVERFLOW'),
        instance,
        correlationId,
        messageCode: 'NUMERIC_OVERFLOW',
      };
    }

    if (exception instanceof Prisma.PrismaClientKnownRequestError) {
      return this.fromPrisma(exception, instance, correlationId);
    }

    // Erros do parser de pedidos (payload demasiado grande, JSON malformado):
    // têm `status` 4xx e não são HttpException.
    const parserStatus = (exception as { status?: unknown; type?: unknown } | null)?.status;
    if (typeof parserStatus === 'number' && parserStatus >= 400 && parserStatus < 500) {
      return {
        type: `https://home-erp.local/problems/${slug(HttpStatus[parserStatus] ?? 'bad-request')}`,
        title: titleFor(parserStatus),
        status: parserStatus,
        detail: textOrCode(parserStatus === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST'),
        instance,
        correlationId,
        messageCode: parserStatus === 413 ? 'PAYLOAD_TOO_LARGE' : 'BAD_REQUEST',
      };
    }

    return {
      type: 'https://home-erp.local/problems/internal-server-error',
      title: textOrCode('PROBLEM_TITLE_INTERNAL_ERROR'),
      status: 500,
      // Mensagem genérica. Nunca a mensagem original em produção.
      detail: this.isProduction ? textOrCode('INTERNAL_ERROR') : exception instanceof Error ? exception.message : String(exception),
      instance,
      correlationId,
      messageCode: 'INTERNAL_ERROR',
    };
  }

  private fromPrisma(error: Prisma.PrismaClientKnownRequestError, instance: string, correlationId?: string): ProblemDetails {
    switch (error.code) {
      case 'P2002':
        return {
          type: 'https://home-erp.local/problems/conflict',
          title: textOrCode('PROBLEM_TITLE_CONFLICT'),
          status: 409,
          detail: textOrCode('PRISMA_UNIQUE_CONFLICT'),
          instance,
          correlationId,
          messageCode: 'PRISMA_UNIQUE_CONFLICT',
        };
      case 'P2025':
        return {
          type: 'https://home-erp.local/problems/not-found',
          title: textOrCode('PROBLEM_TITLE_NOT_FOUND'),
          status: 404,
          detail: textOrCode('PRISMA_NOT_FOUND'),
          instance,
          correlationId,
          messageCode: 'PRISMA_NOT_FOUND',
        };
      case 'P2003':
        return {
          type: 'https://home-erp.local/problems/conflict',
          title: textOrCode('PROBLEM_TITLE_CONFLICT'),
          status: 409,
          detail: textOrCode('PRISMA_REFERENCE_CONFLICT'),
          instance,
          correlationId,
          messageCode: 'PRISMA_REFERENCE_CONFLICT',
        };
      // PRF-003 (#156): the transaction ran past its limit and was rolled back. The
      // detail never says it succeeded, and never tells the screen to repeat it blindly.
      case 'P2028':
        return {
          type: 'https://home-erp.local/problems/transaction-timeout',
          title: textOrCode('PROBLEM_TITLE_TRANSACTION_TIMEOUT'),
          status: 503,
          detail: textOrCode('TRANSACTION_TIMEOUT'),
          instance,
          correlationId,
          code: 'TRANSACTION_TIMEOUT',
          messageCode: 'TRANSACTION_TIMEOUT',
        };
      default:
        return {
          type: 'https://home-erp.local/problems/internal-server-error',
          title: textOrCode('PROBLEM_TITLE_INTERNAL_ERROR'),
          status: 500,
          // The Prisma code is a diagnostic for development only, never a user text.
          detail: this.isProduction ? textOrCode('INTERNAL_ERROR') : `Prisma ${error.code}`,
          instance,
          correlationId,
          messageCode: 'INTERNAL_ERROR',
        };
    }
  }
}

/** PostgreSQL 22003; Prisma reports it as P2020 or as an unknown request error. */
function isNumericOverflow(exception: unknown): boolean {
  if (exception instanceof Prisma.PrismaClientKnownRequestError) return exception.code === 'P2020';
  return exception instanceof Prisma.PrismaClientUnknownRequestError && /code: "22003"[^}]*numeric field overflow/.test(exception.message);
}

function isFieldMap(value: unknown): value is Record<string, string[]> {
  return typeof value === 'object' && value !== null && Object.values(value).every((m) => Array.isArray(m));
}

function isParams(value: unknown): value is Record<string, string | number> {
  return typeof value === 'object' && value !== null && Object.values(value).every((v) => typeof v === 'string' || typeof v === 'number');
}

function isFieldCodeMap(value: unknown): value is Record<string, (string | null)[]> {
  return (
    typeof value === 'object' &&
    value !== null &&
    Object.values(value).every((codes) => Array.isArray(codes) && codes.every((c) => typeof c === 'string' || c === null))
  );
}

function groupValidationMessages(messages: string[]): Record<string, string[]> {
  const grouped: Record<string, string[]> = {};
  for (const message of messages) {
    const field = message.split(' ')[0] ?? '_';
    (grouped[field] ??= []).push(message);
  }
  return grouped;
}

function titleFor(status: number): string {
  const titles: Record<number, string> = {
    400: 'PROBLEM_TITLE_BAD_REQUEST',
    401: 'PROBLEM_TITLE_UNAUTHORIZED',
    403: 'PROBLEM_TITLE_FORBIDDEN',
    404: 'PROBLEM_TITLE_NOT_FOUND',
    409: 'PROBLEM_TITLE_CONFLICT',
    422: 'PROBLEM_TITLE_UNPROCESSABLE',
    429: 'PROBLEM_TITLE_TOO_MANY_REQUESTS',
  };
  return textOrCode(titles[status] ?? 'PROBLEM_TITLE_ERROR');
}

function slug(value: string): string {
  return value.toLowerCase().replace(/_/g, '-');
}
