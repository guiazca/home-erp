import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { MaintenanceService } from './maintenance.service';
import { textOrCode } from '../../shared/error-catalog';

/** Caminhos que continuam a responder durante a manutenção (nenhum toca na base de dados). */
const ALLOWED = [/^\/health\/(live|ready)$/, /^\/api\/v1\/maintenance$/];

/**
 * Durante um restauro TODOS os pedidos são recusados com 503 — não só as
 * escritas: ler uma base meio substituída seria enganador. Fica fora do
 * guard de sessão de propósito: a base de dados pode estar indisponível.
 */
@Injectable()
export class MaintenanceMiddleware implements NestMiddleware {
  constructor(private readonly maintenance: MaintenanceService) {}

  use(req: Request, res: Response, next: NextFunction): void {
    const state = this.maintenance.current();
    // originalUrl: dentro do middleware do Nest, `req.path` perde o prefixo da rota.
    const path = (req.originalUrl ?? req.url).split('?')[0] ?? '';
    if (ALLOWED.some((re) => re.test(path))) {
      next();
      return;
    }
    if (!state) {
      this.track(res);
      next();
      return;
    }
    res
      .status(503)
      .set('Retry-After', '60')
      .type('application/problem+json')
      .send({
        type: 'https://home-erp.local/problems/maintenance',
        title: textOrCode('MAINTENANCE_TITLE'),
        status: 503,
        detail: textOrCode('MAINTENANCE_DETAIL'),
        maintenance: state,
      });
  }

  /**
   * The request counts until the server ends its response. Not until the
   * connection closes: when the client gives up, the handler goes on writing.
   * A request whose response is never ended keeps counting, so a restore gives
   * up instead of going ahead.
   */
  private track(res: Response): void {
    const done = this.maintenance.beginWork();
    const end = res.end.bind(res) as (...args: unknown[]) => Response;
    res.end = ((...args: unknown[]) => {
      done();
      return end(...args);
    }) as Response['end'];
  }
}
