import {
  BadRequestException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  ServiceUnavailableException,
  BadGatewayException,
} from '@nestjs/common';
import { Auth } from '../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../platform/auth/auth.service';
import { canWrite } from '../../platform/auth/access-roles';
import { GmailConnectionService, type GmailConnectionResult } from './application/gmail-connection.service';
import { MailAccountsError } from './application/mail-accounts.service';
import { actorOf } from './mail-accounts.controller';

/** Injection token of the Gmail connection service. Its value is null when the Gmail settings are absent. */
export const GMAIL_CONNECTION_SERVICE = Symbol('GMAIL_CONNECTION_SERVICE');

/** Maps a stable service code to an HTTP status. Unknown codes are client errors. */
export function gmailErrorStatus(code: string): number {
  switch (code) {
    case 'MAIL_ACCOUNT_NOT_FOUND':
      return 404;
    case 'MAIL_ACCOUNT_FORBIDDEN':
      return 403;
    case 'MAIL_OAUTH_EXCHANGE_FAILED':
      return 502;
    default:
      return 400;
  }
}

/** Reads the provider redirect. A missing or repeated value is refused before any service call. */
export function parseGmailCallbackQuery(query: Record<string, unknown>): { code: string; state: string } {
  const { code, state } = query;
  if (typeof code !== 'string' || code === '' || typeof state !== 'string' || state === '') {
    throw new BadRequestException({ messageCode: 'MAIL_OAUTH_STATE_INVALID' });
  }
  return { code, state };
}

/**
 * Gmail connection routes (ADR-0055, point 3). Only a writing role starts or completes a connection;
 * the titular rule and the single-use state are enforced in the service. No provider text leaves here.
 */
@Controller('mail')
export class MailGmailController {
  constructor(@Inject(GMAIL_CONNECTION_SERVICE) private readonly service: GmailConnectionService | null) {}

  @Post('accounts/:id/gmail/authorization')
  @HttpCode(200)
  async start(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string): Promise<{ authorizationUrl: string }> {
    this.requireWrite(auth);
    const service = this.configured();
    return this.run(() => service.start(actorOf(auth), id));
  }

  @Get('gmail/callback')
  async complete(@Auth() auth: AuthenticatedContext, @Query() query: Record<string, unknown>): Promise<GmailConnectionResult> {
    this.requireWrite(auth);
    const input = parseGmailCallbackQuery(query);
    const service = this.configured();
    return this.run(() => service.complete(actorOf(auth), input));
  }

  private configured(): GmailConnectionService {
    if (this.service === null) throw new ServiceUnavailableException({ messageCode: 'MAIL_OAUTH_NOT_CONFIGURED' });
    return this.service;
  }

  private requireWrite(auth: AuthenticatedContext): void {
    if (auth.apiReadOnly || !canWrite(auth.role)) {
      throw new ForbiddenException({ messageCode: 'MAIL_ACCOUNT_FORBIDDEN' });
    }
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof MailAccountsError) {
        const status = gmailErrorStatus(error.code);
        if (status === 404) throw new NotFoundException({ messageCode: error.code });
        if (status === 403) throw new ForbiddenException({ messageCode: error.code });
        if (status === 502) throw new BadGatewayException({ messageCode: error.code });
        throw new BadRequestException({ messageCode: error.code });
      }
      throw error;
    }
  }
}
