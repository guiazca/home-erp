import {
  BadRequestException,
  Body,
  ConflictException,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  ServiceUnavailableException,
} from '@nestjs/common';
import { IsBoolean, IsIn, IsOptional, IsString, MaxLength } from 'class-validator';
import { Auth } from '../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../platform/auth/auth.service';
import { canWrite } from '../../platform/auth/access-roles';
import { GmailClient } from './infrastructure/gmail-client';
import { MailAccountsError, MailAccountsService, type MailAccountView } from './application/mail-accounts.service';
import type { MailProviderName } from './application/mail-accounts.ports';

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

const HTTP_STATUS: Record<string, number> = {
  MAIL_ACCOUNT_NOT_FOUND: 404,
  MAIL_ACCOUNT_FORBIDDEN: 403,
  MAIL_ACCOUNT_NOT_AUTHORIZED: 409,
  MAIL_ACCOUNT_LABEL_INVALID: 400,
};

/** Routes of the mail accounts. Writes require a writing role; the titular rule is in the service. */
@Controller('mail/accounts')
export class MailAccountsController {
  constructor(
    private readonly service: MailAccountsService,
    private readonly gmail: GmailClient,
  ) {}

  @Get()
  async list(@Auth() auth: AuthenticatedContext): Promise<{ gmailConfigured: boolean; accounts: MailAccountView[] }> {
    return { gmailConfigured: this.gmail.configured, accounts: await this.run(() => this.service.list(actorOf(auth))) };
  }

  @Post()
  async connect(@Auth() auth: AuthenticatedContext, @Body() dto: ConnectMailAccountDto): Promise<MailAccountView> {
    this.requireWrite(auth);
    return this.run(() => this.service.connect(actorOf(auth), dto));
  }

  @Patch(':id/owner-visible')
  async setOwnerVisible(
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SetOwnerVisibleDto,
  ): Promise<MailAccountView> {
    this.requireWrite(auth);
    return this.run(() => this.service.setOwnerVisible(actorOf(auth), id, dto.ownerVisible));
  }

  /** Asks for a read of the mailbox. The read runs in the background; the answer says it is waiting. */
  @Post(':id/sync')
  @HttpCode(202)
  async sync(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string): Promise<MailAccountView> {
    this.requireWrite(auth);
    if (!this.gmail.configured) throw new ServiceUnavailableException({ messageCode: 'MAIL_OAUTH_NOT_CONFIGURED' });
    return this.run(() => this.service.requestSync(actorOf(auth), id));
  }

  @Post(':id/disconnect')
  @HttpCode(200)
  async disconnect(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string): Promise<MailAccountView> {
    this.requireWrite(auth);
    return this.run(() => this.service.disconnect(actorOf(auth), id));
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
        if (HTTP_STATUS[error.code] === 404) throw new NotFoundException({ messageCode: error.code });
        if (HTTP_STATUS[error.code] === 403) throw new ForbiddenException({ messageCode: error.code });
        if (HTTP_STATUS[error.code] === 409) throw new ConflictException({ messageCode: error.code });
        throw new BadRequestException({ messageCode: error.code });
      }
      throw error;
    }
  }
}

export const actorOf = (auth: AuthenticatedContext) => ({
  householdId: auth.householdId,
  role: auth.role,
  personId: auth.personId ?? null,
  userId: auth.userId,
});
