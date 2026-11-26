import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Req, Res } from '@nestjs/common';
import { IsIn, IsString, Length, MaxLength } from 'class-validator';
import type { Request, Response } from 'express';
import { MembersService } from './members.service';
import { setSessionCookie } from './session-cookie';
import { loadConfig } from '../config/env';
import { PasswordService } from './password.service';
import { ASSIGNABLE_ROLES, type AssignableRole } from './access-roles';
import { AllowedForReadOnly, Auth, Public } from './session.guard';
import type { AuthenticatedContext } from './auth.service';
import { IsOptionalNotNull } from '../shared/validation';

export class SetRoleDto {
  @IsIn(ASSIGNABLE_ROLES) role!: AssignableRole;
}

export class RevokeAccessDto {
  @IsOptionalNotNull() @IsString() @MaxLength(500) reason?: string;
}

export class ChangePasswordDto {
  @IsString() @Length(1, 200) currentPassword!: string;
  @IsString() @Length(12, 200, { message: 'a nova palavra-passe tem de ter entre 12 e 200 caracteres' }) newPassword!: string;
}

export class ResetPasswordDto {
  @IsString() @Length(20, 100) token!: string;
  @IsString() @Length(12, 200, { message: 'a nova palavra-passe tem de ter entre 12 e 200 caracteres' }) newPassword!: string;
}

@Controller()
export class AccessController {
  constructor(
    private readonly members: MembersService,
    private readonly passwords: PasswordService,
  ) {}

  private readonly config = loadConfig();

  @Get('members')
  list(@Auth() auth: AuthenticatedContext) {
    return this.members.list(auth);
  }

  @Patch('members/:id')
  setRole(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: SetRoleDto) {
    return this.members.setRole(auth, id, dto.role);
  }

  @Post('members/:id/revoke')
  @HttpCode(200)
  revoke(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string, @Body() dto: RevokeAccessDto) {
    return this.members.revoke(auth, id, dto.reason);
  }

  @Post('members/:id/restore')
  @HttpCode(200)
  restore(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.members.restore(auth, id);
  }

  @Post('members/:id/password-reset')
  issueReset(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string) {
    return this.passwords.issue(auth, id);
  }

  @Post('auth/password')
  @HttpCode(200)
  @AllowedForReadOnly()
  async change(
    @Auth() auth: AuthenticatedContext,
    @Body() dto: ChangePasswordDto,
    @Req() req: Request,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { token, otherSessionsEnded } = await this.passwords.change(auth, dto, req.ip);
    setSessionCookie(res, token, this.config);
    return { otherSessionsEnded };
  }

  /** POST with the token in the body, so it never appears in a URL or an access log. */
  @Public()
  @Post('auth/password-reset')
  @HttpCode(200)
  reset(@Body() dto: ResetPasswordDto, @Req() req: Request) {
    return this.passwords.reset(dto.token, dto.newPassword, req.ip);
  }
}
