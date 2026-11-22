import { Body, Controller, Get, HttpCode, Patch } from '@nestjs/common';
import { IsBoolean } from 'class-validator';
import { Auth, Public } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';
import { InstanceService } from './instance.service';

export class SetRegistrationDto {
  @IsBoolean() open!: boolean;
}

@Controller('instance')
export class InstanceController {
  constructor(private readonly instance: InstanceService) {}

  /** Público: o ecrã de entrada mostra «Criar conta» só se o cadastro estiver aberto. */
  @Public()
  @Get('public')
  async publicState() {
    return { registrationOpen: await this.instance.publicRegistrationOpen() };
  }

  @Get()
  state(@Auth() ctx: AuthenticatedContext) {
    return this.instance.view(ctx.userId);
  }

  @Patch('registration')
  @HttpCode(200)
  setRegistration(@Auth() ctx: AuthenticatedContext, @Body() dto: SetRegistrationDto) {
    return this.instance.setRegistration(ctx, dto.open);
  }
}
