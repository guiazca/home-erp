import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { MaintenanceService } from './maintenance.service';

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
    if (!state || ALLOWED.some((re) => re.test(path))) {
      next();
      return;
    }
    res
      .status(503)
      .set('Retry-After', '60')
      .type('application/problem+json')
      .send({
        type: 'https://home-erp.local/problems/maintenance',
        title: 'Em manutenção',
        status: 503,
        detail: 'O sistema está em manutenção (restauro de backup). Tente novamente dentro de alguns minutos.',
        maintenance: state,
      });
  }
}
