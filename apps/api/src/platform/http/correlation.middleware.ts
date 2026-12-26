import { Injectable, NestMiddleware, Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { newId } from '../../shared/id';
import { runWithRequestId } from '../../shared/request-context';

/**
 * Correlation id gerado ou propagado, presente em logs e em respostas de erro.
 *
 * Os logs são estruturados em JSON e NUNCA contêm montantes, tokens, cookies ou
 * qualquer dado da lista proibida. Ver invariante I6.
 */
@Injectable()
export class CorrelationMiddleware implements NestMiddleware {
  private readonly logger = new Logger('HTTP');

  use(req: Request, res: Response, next: NextFunction): void {
    const incoming = req.header('x-correlation-id');
    const correlationId = incoming && /^[\w-]{8,64}$/.test(incoming) ? incoming : newId();

    (req as Request & { correlationId: string }).correlationId = correlationId;
    res.setHeader('x-correlation-id', correlationId);

    const startedAt = process.hrtime.bigint();

    let logged = false;
    const logCompletion = (aborted: boolean): void => {
      if (logged) return;
      logged = true;
      const durationMs = Number(process.hrtime.bigint() - startedAt) / 1_000_000;
      this.logger.log(
        JSON.stringify({
          msg: 'request',
          correlationId,
          method: req.method,
          // Apenas o caminho da rota. A query string pode conter filtros com
          // valores; não é registada.
          path: req.path,
          status: res.statusCode,
          // Duração em ms — não é dinheiro; o arredondamento nativo serve.
          // eslint-disable-next-line no-restricted-properties
          durationMs: Math.round(durationMs),
          ...(aborted ? { aborted: true } : {}),
        }),
      );
    };

    res.on('finish', () => logCompletion(false));
    // The client dropped the connection before the response finished.
    res.on('close', () => logCompletion(!res.writableFinished));

    runWithRequestId(correlationId, () => next());
  }
}
