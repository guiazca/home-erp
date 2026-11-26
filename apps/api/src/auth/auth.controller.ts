import { Body, Controller, Get, Post, Req, Res, HttpCode } from '@nestjs/common';
import { IsEmail, IsOptional, IsString, Length, Matches } from 'class-validator';
import type { Request, Response } from 'express';
import { AuthService, type AuthenticatedContext } from './auth.service';
import { AllowedForReadOnly, Auth, Public, SESSION_COOKIE } from './session.guard';
import { canWrite } from './access-roles';
import { PrismaService } from '../prisma/prisma.service';
import { ProfileService } from '../people/profile.service';
import { loadConfig } from '../config/env';

export class RegisterDto {
  @IsEmail({}, { message: 'email tem de ser um endereço válido' })
  email!: string;

  @IsString()
  @Length(12, 200, { message: 'password tem de ter entre 12 e 200 caracteres' })
  password!: string;

  @IsString()
  @Length(1, 100)
  displayName!: string;

  @IsOptional()
  @IsString()
  @Length(1, 100)
  householdName?: string;

  @IsOptional()
  @Matches(/^[A-Za-z]{3}$/, { message: 'baseCurrency tem de ser um código ISO 4217' })
  baseCurrency?: string;

  @IsOptional()
  @IsString()
  @Length(20, 100)
  inviteToken?: string;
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
    this.setSessionCookie(res, token);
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
    this.setSessionCookie(res, token);
    return this.meResponse(context);
  }

  @Post('logout')
  @HttpCode(204)
  @AllowedForReadOnly()
  async logout(@Auth() auth: AuthenticatedContext, @Res({ passthrough: true }) res: Response) {
    await this.authService.logout(auth.sessionId);
    res.clearCookie(SESSION_COOKIE, { path: '/' });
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
        select: { id: true, name: true, baseCurrency: true, timezone: true, locale: true },
      }),
    ]);
    const preferences = await this.profile.preferences(auth.userId);
    return { user, household, role: auth.role, readOnly: !canWrite(auth.role), preferences };
  }

  private setSessionCookie(res: Response, token: string): void {
    res.cookie(SESSION_COOKIE, token, {
      httpOnly: true,
      secure: this.config.cookieSecure,
      sameSite: 'lax',
      path: '/',
      maxAge: this.config.sessionMaxAgeMs,
    });
  }
}
