import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Post, Query, Req } from '@nestjs/common';
import { PageQueryDto } from '../../shared/page-query.dto';
import { IsEmail, IsIn, IsInt, IsOptional, IsString, IsUUID, Length, Max, Min } from 'class-validator';
import { ASSIGNABLE_ROLES, type AssignableRole } from './access-roles';
import { IsOptionalNotNull } from '../../shared/validation';
import type { Request } from 'express';
import { InvitesService, MAX_INVITE_DAYS } from './invites.service';
import { Auth, Public } from './session.guard';
import type { AuthenticatedContext } from './auth.service';

export class CreateInviteDto {
  @IsOptional() @IsEmail() email?: string;
  @IsOptional() @IsUUID() personId?: string;
  @IsOptional() @IsInt() @Min(1) @Max(MAX_INVITE_DAYS) expiresInDays?: number;
  @IsOptionalNotNull() @IsIn(ASSIGNABLE_ROLES) role?: AssignableRole;
}

export class PreviewInviteDto {
  @IsString() @Length(20, 100) token!: string;
}

@Controller()
export class InvitesController {
  constructor(private readonly invites: InvitesService) {}

  @Get('invites')
  list(@Auth() auth: AuthenticatedContext, @Query() page: PageQueryDto) {
    return this.invites.list(auth, page);
  }

  @Post('invites')
  create(@Auth() auth: AuthenticatedContext, @Body() dto: CreateInviteDto) {
    return this.invites.create(auth, dto);
  }

  @Post('invites/:id/revoke')
  @HttpCode(200)
  revoke(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.invites.revoke(auth, id);
  }

  /** POST, so the token never appears in a URL or an access log. */
  @Public()
  @Post('auth/invites/preview')
  @HttpCode(200)
  preview(@Body() dto: PreviewInviteDto, @Req() req: Request) {
    return this.invites.preview(dto.token, req.ip);
  }
}
