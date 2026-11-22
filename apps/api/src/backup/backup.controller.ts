import { BadRequestException, Body, Controller, ForbiddenException, Get, HttpCode, Param, Post, Put, Query, Req } from '@nestjs/common';
import { Type } from 'class-transformer';
import { IsArray, IsIn, IsInt, IsOptional, IsString, Length, Matches, Max, Min, ValidateNested } from 'class-validator';
import type { Request } from 'express';
import { Auth } from '../auth/session.guard';
import { AuthService, type AuthenticatedContext } from '../auth/auth.service';
import { BACKUP_NAME_RE, BackupService } from './backup.service';

const DEST = /^[a-z0-9][a-z0-9-]{0,31}$/;

export class ScheduleDto {
  @IsIn(['off', 'daily', 'weekly']) kind!: 'off' | 'daily' | 'weekly';
  @IsInt() @Min(0) @Max(23) hour!: number;
  @IsInt() @Min(0) @Max(59) minute!: number;
  @IsOptional() @IsInt() @Min(0) @Max(6) weekday?: number;
}

export class RetentionDto {
  @IsInt() @Min(1) @Max(365) keepLast!: number;
}

export class UpdateBackupConfigDto {
  @IsOptional() @Matches(DEST) destinationId?: string;
  @IsOptional() @ValidateNested() @Type(() => ScheduleDto) schedule?: ScheduleDto;
  @IsOptional() @ValidateNested() @Type(() => RetentionDto) retention?: RetentionDto;
}

/** Reconhecimentos aceites pela interface. «older-schema» e «empty-target» só pelo recover.sh no anfitrião. */
const ACKS = ['legacy', 'newer-version'] as const;

export class BackupTargetDto {
  @IsOptional() @Matches(DEST) destinationId?: string;
  @IsOptional() @IsArray() @IsIn(ACKS, { each: true }) acknowledge?: string[];
}

export class RestoreDto {
  @IsOptional() @Matches(DEST) destinationId?: string;
  /** Riscos de compatibilidade reconhecidos explicitamente (backup antigo; versão mais recente). */
  @IsOptional() @IsArray() @IsIn(ACKS, { each: true }) acknowledge?: string[];
  /** Tem de ser exatamente «RESTAURAR <nome do backup>». */
  @IsString() @Length(1, 100) confirm!: string;
  /** Palavra-passe do utilizador autenticado. */
  @IsString() @Length(1, 200) password!: string;
}

export class ClearMaintenanceDto {
  @IsString() @Length(1, 50) confirm!: string;
  @IsString() @Length(1, 200) password!: string;
}

/**
 * Configurações → Backup e Restauro. Todas as rotas exigem sessão (guard
 * global) E papel de proprietário/administrador, decidido aqui no servidor.
 */
@Controller('backup')
export class BackupController {
  constructor(
    private readonly backup: BackupService,
    private readonly auth: AuthService,
  ) {}

  private name(name: string): string {
    if (!BACKUP_NAME_RE.test(name)) throw new BadRequestException('Nome de backup inválido.');
    return name;
  }

  @Get('status')
  async status(@Auth() ctx: AuthenticatedContext) {
    await this.backup.assertAdmin(ctx);
    return this.backup.call('GET', '/v1/status');
  }

  @Put('config')
  async config(@Auth() ctx: AuthenticatedContext, @Body() dto: UpdateBackupConfigDto) {
    await this.backup.assertAdmin(ctx);
    const out = await this.backup.call('PUT', '/v1/config', dto);
    await this.backup.audit(ctx.householdId, ctx.userId, 'backup.config_changed');
    return out;
  }

  @Get('backups')
  async list(@Auth() ctx: AuthenticatedContext, @Query('destination') destination?: string) {
    await this.backup.assertAdmin(ctx);
    if (destination !== undefined && !DEST.test(destination)) throw new BadRequestException('Destino inválido.');
    return this.backup.call('GET', `/v1/backups${destination ? `?destination=${destination}` : ''}`);
  }

  @HttpCode(202)
  @Post('backups')
  async run(@Auth() ctx: AuthenticatedContext) {
    await this.backup.assertAdmin(ctx);
    const job = await this.backup.call<{ id: string }>('POST', '/v1/backups');
    await this.backup.audit(ctx.householdId, ctx.userId, 'backup.started');
    return job;
  }

  @HttpCode(202)
  @Post('backups/:name/verify')
  async verify(@Auth() ctx: AuthenticatedContext, @Param('name') name: string, @Body() dto: BackupTargetDto) {
    await this.backup.assertAdmin(ctx);
    return this.backup.call('POST', `/v1/backups/${this.name(name)}/verify`, dto);
  }

  @HttpCode(202)
  @Post('backups/:name/rehearse')
  async rehearse(@Auth() ctx: AuthenticatedContext, @Param('name') name: string, @Body() dto: BackupTargetDto) {
    await this.backup.assertAdmin(ctx);
    return this.backup.call('POST', `/v1/backups/${this.name(name)}/rehearse`, dto);
  }

  @HttpCode(202)
  @Post('backups/:name/restore')
  async restore(
    @Auth() ctx: AuthenticatedContext,
    @Req() req: Request,
    @Param('name') name: string,
    @Body() dto: RestoreDto,
  ) {
    await this.backup.assertAdmin(ctx);
    this.name(name);
    if (!(await this.auth.confirmPassword(ctx.userId, dto.password, req.ip))) {
      throw new ForbiddenException('Palavra-passe incorreta.');
    }
    // Registo ANTES: o restauro substitui a base de dados, e com ela este registo.
    await this.backup.audit(ctx.householdId, ctx.userId, 'backup.restore_requested', ctx.householdId);
    return this.backup.call('POST', `/v1/backups/${name}/restore`, { destinationId: dto.destinationId, confirm: dto.confirm, acknowledge: dto.acknowledge });
  }

  @Get('jobs')
  async jobs(@Auth() ctx: AuthenticatedContext) {
    await this.backup.assertAdmin(ctx);
    return this.backup.call('GET', '/v1/jobs?limit=50');
  }

  @Get('jobs/:id')
  async job(@Auth() ctx: AuthenticatedContext, @Param('id') id: string) {
    await this.backup.assertAdmin(ctx);
    if (!/^[0-9a-f-]{36}$/.test(id)) throw new BadRequestException('Identificador inválido.');
    return this.backup.call('GET', `/v1/jobs/${id}`);
  }

  @Post('maintenance/clear')
  async clear(@Auth() ctx: AuthenticatedContext, @Req() req: Request, @Body() dto: ClearMaintenanceDto) {
    await this.backup.assertAdmin(ctx);
    if (!(await this.auth.confirmPassword(ctx.userId, dto.password, req.ip))) {
      throw new ForbiddenException('Palavra-passe incorreta.');
    }
    return this.backup.call('POST', '/v1/maintenance/clear', { confirm: dto.confirm });
  }
}
