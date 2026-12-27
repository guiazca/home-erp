import { BadRequestException, Controller, ForbiddenException, Get, NotFoundException, Param, ParseUUIDPipe, Query } from '@nestjs/common';
import { Auth } from '../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../platform/auth/auth.service';
import type { MailPolicy } from './domain/mail-classification';
import type { MessageSearchQuery } from './domain/mail-message-search';
import { MailAccountsError } from './application/mail-accounts.service';
import { MailMessagesService, type MailboxSummary, type MessageListing } from './application/mail-messages.service';
import { actorOf } from './mail-accounts.controller';

/** Thresholds the caller chooses for "old" and "large attachment". Defaults are a product choice, not an ADR rule. */
const DEFAULT_OLD_AFTER_DAYS = 365;
const DEFAULT_LARGE_ATTACHMENT_MB = 10;
const DEFAULT_LIMIT = 100;
const MAX_LIMIT = 500;
const MAX_TEXT = 100;
const MB = 1024 * 1024;

type RawQuery = Record<string, string | undefined>;

const invalid = (): BadRequestException => new BadRequestException({ messageCode: 'MAIL_MESSAGE_QUERY_INVALID' });

const parseInteger = (raw: string | undefined, fallback: number, min: number, max: number): number => {
  if (raw === undefined) return fallback;
  if (!/^\d+$/.test(raw)) throw invalid();
  const value = Number(raw);
  if (value < min || value > max) throw invalid();
  return value;
};

const parseFlag = (raw: string | undefined): boolean | undefined => {
  if (raw === undefined) return undefined;
  if (raw === 'true') return true;
  if (raw === 'false') return false;
  throw invalid();
};

const parseDate = (raw: string | undefined): Date | undefined => {
  if (raw === undefined) return undefined;
  const value = new Date(raw);
  if (Number.isNaN(value.getTime())) throw invalid();
  return value;
};

/** Turns the query string into typed filters, a policy and a page limit. Unknown values are rejected. */
export const parseMessagesQuery = (raw: RawQuery) => {
  const text = raw.text;
  if (text !== undefined && text.length > MAX_TEXT) throw invalid();

  const query: MessageSearchQuery = {
    text,
    onlySubscriptions: parseFlag(raw.onlySubscriptions),
    onlyOld: parseFlag(raw.onlyOld),
    onlyLargeAttachments: parseFlag(raw.onlyLargeAttachments),
    receivedFrom: parseDate(raw.receivedFrom),
    receivedTo: parseDate(raw.receivedTo),
    minSizeBytes: raw.minSizeBytes === undefined ? undefined : parseInteger(raw.minSizeBytes, 0, 0, Number.MAX_SAFE_INTEGER),
  };
  const policy: MailPolicy = {
    oldAfterDays: parseInteger(raw.oldAfterDays, DEFAULT_OLD_AFTER_DAYS, 1, 3650),
    largeAttachmentBytes: parseInteger(raw.largeAttachmentMb, DEFAULT_LARGE_ATTACHMENT_MB, 1, 1024) * MB,
  };
  const limit = parseInteger(raw.limit, DEFAULT_LIMIT, 1, MAX_LIMIT);
  return { query, policy, limit };
};

const HTTP_STATUS: Record<string, number> = { MAIL_ACCOUNT_NOT_FOUND: 404, MAIL_ACCOUNT_FORBIDDEN: 403 };

/** Read-only routes over the stored message metadata. Access is decided in the service. */
@Controller('mail/accounts')
export class MailMessagesController {
  constructor(private readonly service: MailMessagesService) {}

  @Get(':id/messages')
  async search(
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() raw: RawQuery,
  ): Promise<MessageListing> {
    const { query, policy, limit } = parseMessagesQuery(raw);
    return this.run(() => this.service.search(actorOf(auth), id, query, policy, new Date(), { limit }));
  }

  @Get(':id/summary')
  async summary(
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() raw: RawQuery,
  ): Promise<MailboxSummary> {
    const { policy } = parseMessagesQuery(raw);
    return this.run(() => this.service.summary(actorOf(auth), id, policy, new Date()));
  }

  private async run<T>(fn: () => Promise<T>): Promise<T> {
    try {
      return await fn();
    } catch (error) {
      if (error instanceof MailAccountsError) {
        if (HTTP_STATUS[error.code] === 404) throw new NotFoundException({ messageCode: error.code });
        if (HTTP_STATUS[error.code] === 403) throw new ForbiddenException({ messageCode: error.code });
        throw new BadRequestException({ messageCode: error.code });
      }
      throw error;
    }
  }
}
