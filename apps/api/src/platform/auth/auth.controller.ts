import { Body, Controller, Get, Param, ParseUUIDPipe, Post, Req, Res, HttpCode } from '@nestjs/common';
import { IsEmail, IsOptional, IsString, Length, MaxLength } from 'class-validator';
import type { Request, Response } from 'express';
import { AuthService, type AuthenticatedContext } from './auth.service';
import { AllowedForReadOnly, Auth, Public, SESSION_COOKIE } from './session.guard';
import { setSessionCookie } from './session-cookie';
import { canWrite } from './access-roles';
import { PrismaService } from '../prisma/prisma.service';
import { ProfileService } from '../people/profile.service';
import { activeLocale } from '../../shared/error-catalog';
import { loadConfig } from '../config/env';
import { IsCurrencyCode } from '../../shared/validation';

export class RegisterDto {
  @IsEmail({}, { message: 'VALIDATION_EMAIL_NOT_VALID' })
  email!: string;

  @IsString()
  @Length(12, 200, { message: 'VALIDATION_PASSWORD_LENGTH' })
  password!: string;

  @IsString()
  @Length(1, 100)
  displayName!: string;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  householdName?: string;

  @IsOptional()
  @IsCurrencyCode()
  baseCurrency?: string;

  @IsOptional()
  @IsString()
  @Length(20, 100)
  inviteToken?: string;

  /** Idioma da instalação (ADR-0048), só no primeiro acesso. */
  @IsOptional()
  @IsString()
  @MaxLength(10)
  language?: string;
}

export class LoginDto {
  @IsEmail()
  email!: string;

  @IsString()
  @Length(1, 200)
  password!: string;
}

@Controller('auth')
export class AuthController {
  private readonly config = loadConfig();

  constructor(
    private readonly authService: AuthService,
    private readonly prisma: PrismaService,
    private readonly profile: ProfileService,
  ) {}

  @Public()
  @Post('register')
  async register(@Body() dto: RegisterDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    await this.authService.register(dto, req.ip);
    // Autentica imediatamente — evita um segundo passo desnecessário.
    const { token, context } = await this.authService.login(dto.email, dto.password, {
      userAgent: req.header('user-agent'),
      ipAddress: req.ip,
    });
    setSessionCookie(res, token, this.config);
    return this.meResponse(context);
  }

  @Public()
  @Post('login')
  @HttpCode(200)
  async login(@Body() dto: LoginDto, @Req() req: Request, @Res({ passthrough: true }) res: Response) {
    const { token, context } = await this.authService.login(dto.email, dto.password, {
      userAgent: req.header('user-agent'),
      ipAddress: req.ip,
    });
    setSessionCookie(res, token, this.config);
    return this.meResponse(context);
  }

  @Post('logout')
  @HttpCode(204)
  @AllowedForReadOnly()
  async logout(@Auth() auth: AuthenticatedContext, @Res({ passthrough: true }) res: Response) {
    await this.authService.logout(auth.sessionId);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
  }

  /** The person's own browser sessions, one per device (D-10). API credentials never reach here. */
  @Get('sessions')
  sessions(@Auth() auth: AuthenticatedContext) {
    return this.authService.listSessions(auth.userId, auth.sessionId);
  }

  /**
   * Ends one of the person's own sessions (D-10). Ending the current one also clears
   * the cookie, and needs `confirmCurrent: true`, so it cannot happen by mistake.
   */
  @Post('sessions/:id/revoke')
  @HttpCode(204)
  @AllowedForReadOnly()
  async revokeSession(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() body: { confirmCurrent?: unknown } | undefined,
    @Auth() auth: AuthenticatedContext,
    @Res({ passthrough: true }) res: Response,
  ) {
    await this.authService.revokeSession(auth.userId, id, auth.sessionId, body?.confirmCurrent === true);
    if (id === auth.sessionId) res.clearCookie(SESSION_COOKIE, { path: '/' });
  }

  @Get('me')
  async me(@Auth() auth: AuthenticatedContext) {
    return this.meResponse(auth);
  }

  @Get('members')
  members(@Auth() auth: AuthenticatedContext) {
    return this.authService.listMembers(auth.householdId);
  }

  private async meResponse(auth: AuthenticatedContext) {
    const [user, household] = await Promise.all([
      this.prisma.user.findUniqueOrThrow({
        where: { id: auth.userId },
        select: { id: true, email: true, displayName: true },
      }),
      this.prisma.household.findUniqueOrThrow({
        where: { id: auth.householdId },
        select: { id: true, name: true, baseCurrency: true, timezone: true },
      }),
    ]);
    const preferences = await this.profile.preferences(auth.userId);
    // Formatação pelo idioma da instalação, escolhido pelo administrador (ADR-0048).
    return {
      user,
      household: { ...household, locale: activeLocale() },
      // The language this person sees: their own choice, or the installation's (ADR-0064).
      language: activeLocale(),
      role: auth.role,
      readOnly: !canWrite(auth.role),
      preferences,
    };
  }
}
