import {
  Controller,
  Get,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Redirect,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Auth } from '../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../platform/auth/auth.service';
import { canWrite } from '../../platform/auth/access-roles';
import { GmailConnectionService } from './application/gmail-connection.service';
import { MailAccountsError } from './application/mail-accounts.service';
import { actorOf, requireMailWrite, runMail } from './mail-http';

/** Injection token of the Gmail connection service. Its value is null when the Gmail settings are absent. */
export const GMAIL_CONNECTION_SERVICE = Symbol('GMAIL_CONNECTION_SERVICE');

/** What the mail screen says when the titular comes back from Google. */
export type GmailCallbackOutcome = 'ligado' | 'cancelado' | 'expirado' | 'falhou' | 'proibido' | 'indisponivel';

const MAIL_SCREEN = '/correio';

/** Same-origin path: the callback is served under the address of the web application. */
export const gmailCallbackRedirect = (outcome: GmailCallbackOutcome): { url: string; statusCode: number } => ({
  url: `${MAIL_SCREEN}?gmail=${outcome}`,
  statusCode: 302,
});

/** Reads the provider redirect. Google answers `error=access_denied` when the person refuses the consent. */
export function parseGmailCallbackQuery(query: Record<string, unknown>): { code: string; state: string } | GmailCallbackOutcome {
  const { code, state, error } = query;
  if (error !== undefined) return error === 'access_denied' ? 'cancelado' : 'falhou';
  if (typeof code !== 'string' || code === '' || typeof state !== 'string' || state === '') return 'expirado';
  return { code, state };
}

const outcomeOf = (error: unknown): GmailCallbackOutcome => {
  if (!(error instanceof MailAccountsError)) throw error;
  switch (error.code) {
    case 'MAIL_OAUTH_STATE_INVALID':
      return 'expirado';
    case 'MAIL_ACCOUNT_NOT_FOUND':
    case 'MAIL_ACCOUNT_FORBIDDEN':
      return 'proibido';
    default:
      return 'falhou';
  }
};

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
    requireMailWrite(auth);
    const service = this.configured();
    return runMail(() => service.start(actorOf(auth), id));
  }

  /** The browser arrives here from Google, so every outcome goes back to the mail screen instead of showing JSON. */
  @Get('gmail/callback')
  @Redirect()
  async complete(
    @Auth() auth: AuthenticatedContext,
    @Query() query: Record<string, unknown>,
  ): Promise<{ url: string; statusCode: number }> {
    if (auth.apiReadOnly || !canWrite(auth.role)) return gmailCallbackRedirect('proibido');
    if (this.service === null) return gmailCallbackRedirect('indisponivel');
    const input = parseGmailCallbackQuery(query);
    if (typeof input === 'string') return gmailCallbackRedirect(input);
    try {
      await this.service.complete(actorOf(auth), input);
      return gmailCallbackRedirect('ligado');
    } catch (error) {
      return gmailCallbackRedirect(outcomeOf(error));
    }
  }

  private configured(): GmailConnectionService {
    if (this.service === null) throw new ServiceUnavailableException({ messageCode: 'MAIL_OAUTH_NOT_CONFIGURED' });
    return this.service;
  }
}
