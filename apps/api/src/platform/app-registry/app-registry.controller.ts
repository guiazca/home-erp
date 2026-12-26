import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import type { AuthenticatedContext } from '../auth/auth.service';
import { Auth } from '../auth/session.guard';
import { AppRegistryService } from './app-registry.service';

/** Applications of this release and their state on the instance (ADR-0059). */
@Controller('apps')
export class AppRegistryController {
  constructor(private readonly registry: AppRegistryService) {}

  /** Every member reads it: the interface builds the menu from the active applications. */
  @Get()
  list(@Auth() ctx: AuthenticatedContext) {
    return this.registry.list(ctx.userId);
  }

  /** Only the instance administrator (decided by the service, not by the client). */
  @Post(':key/install')
  @HttpCode(200)
  install(@Auth() ctx: AuthenticatedContext, @Param('key') key: string) {
    return this.registry.install(ctx, key);
  }

  /** Only the instance administrator. Switching off keeps the data. */
  @Post(':key/deactivate')
  @HttpCode(200)
  deactivate(@Auth() ctx: AuthenticatedContext, @Param('key') key: string) {
    return this.registry.deactivate(ctx, key);
  }
}
