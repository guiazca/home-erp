import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, ServiceUnavailableException } from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Auth } from '../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../platform/auth/auth.service';
import { GmailClient } from './infrastructure/gmail-client';
import { MailAccountsService, type MailAccountView } from './application/mail-accounts.service';
import type { MailProviderName } from './application/mail-accounts.ports';
import { actorOf, requireMailWrite, runMail } from './mail-http';

export class ConnectMailAccountDto {
  @IsIn(['GMAIL', 'OUTLOOK'])
  provider!: MailProviderName;

  @IsString()
  @MaxLength(80)
  label!: string;

  @IsBoolean()
  ownerVisible!: boolean;

  /** Provider identifier of the mailbox. Not a secret. Optional until the OAuth binding exists. */
  @IsOptional()
  @IsString()
  @MaxLength(320)
  providerAccountRef?: string | null;
}

export class SetOwnerVisibleDto {
  @IsBoolean()
  ownerVisible!: boolean;
}

/** Routes of the mail accounts. Writes require a writing role; the titular rule is in the service. */
@Controller('mail/accounts')
export class MailAccountsController {
  constructor(
    private readonly service: MailAccountsService,
    private readonly gmail: GmailClient,
  ) {}

  @Get()
  async list(@Auth() auth: AuthenticatedContext): Promise<{ gmailConfigured: boolean; accounts: MailAccountView[] }> {
    return { gmailConfigured: this.gmail.configured, accounts: await runMail(() => this.service.list(actorOf(auth))) };
  }

  @Post()
  async connect(@Auth() auth: AuthenticatedContext, @Body() dto: ConnectMailAccountDto): Promise<MailAccountView> {
    requireMailWrite(auth);
    return runMail(() => this.service.connect(actorOf(auth), dto));
  }

  @Patch(':id/owner-visible')
  async setOwnerVisible(
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetOwnerVisibleDto,
  ): Promise<MailAccountView> {
    requireMailWrite(auth);
    return runMail(() => this.service.setOwnerVisible(actorOf(auth), id, dto.ownerVisible));
  }

  /** Asks for a read of the mailbox. The read runs in the background; the answer says it is waiting. */
  @Post(':id/sync')
  @HttpCode(202)
  async sync(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string): Promise<MailAccountView> {
    requireMailWrite(auth);
    if (!this.gmail.configured) throw new ServiceUnavailableException({ messageCode: 'MAIL_OAUTH_NOT_CONFIGURED' });
    return runMail(() => this.service.requestSync(actorOf(auth), id));
  }

  @Post(':id/disconnect')
  @HttpCode(200)
  async disconnect(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string): Promise<MailAccountView> {
    requireMailWrite(auth);
    return runMail(() => this.service.disconnect(actorOf(auth), id));
  }
}
