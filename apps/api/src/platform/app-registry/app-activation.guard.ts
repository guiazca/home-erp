import { CanActivate, ExecutionContext, ForbiddenException, Injectable } from '@nestjs/common';
import type { Request } from 'express';
import { appKeyOfPath } from './app-lifecycle';
import { AppRegistryService } from './app-registry.service';

/**
 * Global guard: a route of an application that is not active on this instance is refused
 * (ADR-0059). The server decides; the interface only hides what is already refused here.
 * It runs after the session guard, so a request without a session is told so first.
 */
@Injectable()
export class AppActivationGuard implements CanActivate {
  constructor(private readonly registry: AppRegistryService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<Request>();
    const key = appKeyOfPath(request.path, this.registry.keys());
    if (key === null) return true;
    if (await this.registry.isActive(key)) return true;
    throw new ForbiddenException({ messageCode: 'APP_NOT_ACTIVE' });
  }
}
