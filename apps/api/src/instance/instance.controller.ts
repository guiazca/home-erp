import { Body, Controller, Get, HttpCode, Patch } from '@nestjs/common';
import { IsBoolean, IsString, MaxLength } from 'class-validator';
import { Auth, Public } from '../auth/session.guard';
import type { AuthenticatedContext } from '../auth/auth.service';
import { InstanceService } from './instance.service';

export class SetRegistrationDto {
  @IsBoolean() open!: boolean;
}

export class SetLanguageDto {
  @IsString() @MaxLength(10) language!: string;
}

@Controller('instance')
export class InstanceController {
  constructor(private readonly instance: InstanceService) {}

  /**
   * Público: o ecrã de entrada mostra «Criar conta» só se o cadastro estiver aberto, e
   * no primeiro acesso pede o idioma da instalação. Lido uma vez no arranque do web.
   */
  @Public()
  @Get('public')
  publicState() {
    return this.instance.publicState();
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

  /** Só o administrador da instância (decidido pelo serviço, não pelo cliente). ADR-0048. */
  @Patch('language')
  @HttpCode(200)
  setLanguage(@Auth() ctx: AuthenticatedContext, @Body() dto: SetLanguageDto) {
    return this.instance.setLanguage(ctx, dto.language);
  }
}
