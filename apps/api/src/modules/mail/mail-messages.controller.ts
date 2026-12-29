import {
  BadRequestException,
  Body,
  Controller,
  ForbiddenException,
  Get,
  HttpCode,
  HttpException,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
} from '@nestjs/common';
import { Auth } from '../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../platform/auth/auth.service';
import type { MailPolicy } from './domain/mail-classification';
import type { MessageSearchQuery } from './domain/mail-message-search';
import type { MailCleanupPlan, MailCleanupSelection } from './domain/mail-cleanup';
import { MailAccountsError } from './application/mail-accounts.service';
import { MailCleanupService, type MailCleanupResult } from './application/mail-cleanup.service';
import { MailUnsubscribeService, type MailUnsubscribeResult } from './application/mail-unsubscribe.service';
import type { UnsubscribeConfirmation } from './domain/mail-unsubscribe';
import type { MailTrashConfirmation } from './domain/mail-trash';
import {
  MailMessagesService,
  type MailboxSummary,
  type MessageListing,
  type UnsubscribePreview,
  MessageTextView,
} from './application/mail-messages.service';
import { actorOf } from './mail-accounts.controller';
import { canWrite } from '../../platform/auth/access-roles';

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

/** A civil day (YYYY-MM-DD) that exists, as its first instant in UTC. 2026-02-31 is refused, not rolled over. */
const parseDay = (raw: string | undefined): Date | undefined => {
  if (raw === undefined) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) throw invalid();
  const value = new Date(`${raw}T00:00:00.000Z`);
  if (Number.isNaN(value.getTime()) || value.toISOString().slice(0, 10) !== raw) throw invalid();
  return value;
};

/** The last instant of the day: "up to the 10th" includes the whole of the 10th. */
const endOfDay = (day: Date | undefined): Date | undefined => day && new Date(day.getTime() + 24 * 60 * 60 * 1000 - 1);

/** Turns the query string into typed filters, a policy and a page limit. Unknown values are rejected. */
export const parseMessagesQuery = (raw: RawQuery) => {
  // A repeated parameter arrives as an array.
  if (Object.values(raw).some((value) => value !== undefined && typeof value !== 'string')) throw invalid();
  const text = raw.text;
  if (text !== undefined && text.length > MAX_TEXT) throw invalid();

  const query: MessageSearchQuery = {
    text,
    onlySubscriptions: parseFlag(raw.onlySubscriptions),
    onlyOld: parseFlag(raw.onlyOld),
    onlyLargeAttachments: parseFlag(raw.onlyLargeAttachments),
    receivedFrom: parseDay(raw.receivedFrom),
    receivedTo: endOfDay(parseDay(raw.receivedTo)),
    minSizeBytes: raw.minSizeBytes === undefined ? undefined : parseInteger(raw.minSizeBytes, 0, 0, Number.MAX_SAFE_INTEGER),
  };
  const policy: MailPolicy = {
    oldAfterDays: parseInteger(raw.oldAfterDays, DEFAULT_OLD_AFTER_DAYS, 1, 3650),
    largeAttachmentBytes: parseInteger(raw.largeAttachmentMb, DEFAULT_LARGE_ATTACHMENT_MB, 1, 1024) * MB,
  };
  const limit = parseInteger(raw.limit, DEFAULT_LIMIT, 1, MAX_LIMIT);
  return { query, policy, limit };
};

const MAX_SENDERS = 50;
/** Messages chosen one by one in a single request. */
const MAX_MESSAGE_IDS = 500;
const MAX_SENDER = 320;

/**
 * The criteria of a cleanup preview. Senders come as one comma-separated parameter. An absent
 * criterion stays undefined, which the domain reads as "does not filter"; no criteria selects nothing.
 */
export const parseCleanupQuery = (raw: RawQuery) => {
  if (Object.values(raw).some((value) => value !== undefined && typeof value !== 'string')) throw invalid();
  const senders =
    raw.senders === undefined
      ? undefined
      : raw.senders
          .split(',')
          .map((sender) => sender.trim())
          .filter((sender) => sender.length > 0);
  if (senders !== undefined && (senders.length > MAX_SENDERS || senders.some((sender) => sender.length > MAX_SENDER))) throw invalid();

  const messageIds =
    raw.ids === undefined
      ? undefined
      : raw.ids
          .split(',')
          .map((id) => id.trim())
          .filter((id) => id.length > 0);
  if (messageIds !== undefined && (messageIds.length > MAX_MESSAGE_IDS || messageIds.some((id) => !/^[A-Za-z0-9_-]{1,64}$/.test(id)))) {
    throw invalid();
  }

  const selection: MailCleanupSelection = {
    messageIds,
    senders,
    olderThanDays: raw.olderThanDays === undefined ? undefined : parseInteger(raw.olderThanDays, 0, 1, 3650),
    onlyLargeAttachments: parseFlag(raw.onlyLargeAttachments),
  };
  const policy: MailPolicy = {
    oldAfterDays: parseInteger(raw.oldAfterDays, DEFAULT_OLD_AFTER_DAYS, 1, 3650),
    largeAttachmentBytes: parseInteger(raw.largeAttachmentMb, DEFAULT_LARGE_ATTACHMENT_MB, 1, 1024) * MB,
  };
  return { selection, policy };
};

/** One sender address, required, trimmed and bounded. Anything else is refused with the query message code. */
export const parseSenderParam = (raw: unknown): string => {
  if (typeof raw !== 'string') throw invalid();
  const sender = raw.trim();
  if (sender.length === 0 || sender.length > MAX_SENDER) throw invalid();
  return sender;
};

/** The confirmation of a trash move: the exact count and total size the user saw in the preview. */
export const parseTrashConfirmation = (raw: unknown): MailTrashConfirmation => {
  const refused = () => new BadRequestException({ messageCode: 'MAIL_CLEANUP_CONFIRMATION_INVALID' });
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw refused();
  const { messageCount, totalBytes } = raw as Record<string, unknown>;
  const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
  if (!isCount(messageCount) || !isCount(totalBytes)) throw refused();
  return { messageCount, totalBytes };
};

/** A bare host name: no scheme, path, port or credentials, so a link can never be stored in the confirmation. */
const HOST_PATTERN = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/i;

/** Reads the confirmation of a cancellation request: the sender, the count and the host the user saw. */
export const parseUnsubscribeBody = (raw: unknown): UnsubscribeConfirmation => {
  const refused = () => new BadRequestException({ messageCode: 'MAIL_UNSUBSCRIBE_CONFIRMATION_INVALID' });
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw refused();
  const { sender, basedOnMessageCount, host } = raw as Record<string, unknown>;
  if (typeof sender !== 'string' || sender.trim().length === 0 || sender.length > 320) throw refused();
  if (typeof basedOnMessageCount !== 'number' || !Number.isSafeInteger(basedOnMessageCount) || basedOnMessageCount < 0) throw refused();
  if (typeof host !== 'string' || !HOST_PATTERN.test(host.trim())) throw refused();
  return { sender: sender.trim(), basedOnMessageCount, host: host.trim() };
};

const HTTP_STATUS: Record<string, number> = {
  MAIL_ACCOUNT_NOT_FOUND: 404,
  MAIL_ACCOUNT_FORBIDDEN: 403,
  MAIL_MESSAGE_NOT_FOUND: 404,
  MAIL_MESSAGE_ID_INVALID: 400,
  MAIL_CLEANUP_CONFIRMATION_MISMATCH: 409,
  MAIL_UNSUBSCRIBE_CONFIRMATION_MISMATCH: 409,
  MAIL_GMAIL_RECONNECT: 409,
  MAIL_OAUTH_EXCHANGE_FAILED: 502,
  MAIL_PROVIDER_FAILED: 502,
  MAIL_TRASH_FAILED: 502,
  MAIL_UNSUBSCRIBE_FAILED: 502,
  MAIL_PROVIDER_UNAVAILABLE: 503,
  MAIL_UNSUBSCRIBE_UNAVAILABLE: 503,
};

/** Read-only routes over the stored message metadata. Access is decided in the service. */
@Controller('mail/accounts')
export class MailMessagesController {
  constructor(
    private readonly service: MailMessagesService,
    private readonly cleanup: MailCleanupService,
    private readonly unsubscribe: MailUnsubscribeService,
  ) {}

  @Get(':id/messages')
  async search(
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() raw: RawQuery,
  ): Promise<MessageListing> {
    const { query, policy, limit } = parseMessagesQuery(raw);
    return this.run(() => this.service.search(actorOf(auth), id, query, policy, new Date(), { limit }));
  }

  /** Previews a cleanup: which stored messages would move to the trash. Changes nothing. */
  @Get(':id/cleanup-preview')
  async cleanupPreview(
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() raw: RawQuery,
  ): Promise<MailCleanupPlan> {
    const { selection, policy } = parseCleanupQuery(raw);
    return this.run(() => this.service.cleanupPreview(actorOf(auth), id, selection, policy, new Date()));
  }

  /**
   * Moves the previewed messages to the provider trash after the user confirms the exact count and size.
   * The selection comes in the query, as in the preview, so the plan is recomputed here. Never deletes.
   */
  @Post(':id/cleanup')
  @HttpCode(200)
  async trash(
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() raw: RawQuery,
    @Body() body: unknown,
  ): Promise<MailCleanupResult> {
    this.requireWrite(auth);
    const { selection, policy } = parseCleanupQuery(raw);
    const confirmation = parseTrashConfirmation(body);
    return this.run(() => this.cleanup.execute(actorOf(auth), id, selection, policy, confirmation));
  }

  /**
   * Requests the sender's https unsubscribe link after the user confirms the preview. Off unless the
   * feature is configured (503). The link is read from the stored metadata, never from the body.
   */
  @Post(':id/unsubscribe')
  @HttpCode(200)
  async unsubscribeRequest(
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('sender') sender: string | undefined,
    @Body() body: unknown,
  ): Promise<MailUnsubscribeResult> {
    this.requireWrite(auth);
    const value = parseSenderParam(sender);
    const confirmation = parseUnsubscribeBody(body);
    return this.run(() => this.unsubscribe.execute(actorOf(auth), id, value, confirmation));
  }

  /** Previews a subscription cancellation: the safe unsubscribe target of a sender. Does not follow or send anything. */
  @Get(':id/unsubscribe-preview')
  async unsubscribePreview(
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Query('sender') sender: string | undefined,
  ): Promise<UnsubscribePreview> {
    const value = parseSenderParam(sender);
    return this.run(() => this.service.unsubscribePreview(actorOf(auth), id, value));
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

  /**
   * Text of one stored message, read from the provider when the user opens it. Nothing is stored: the
   * text goes to the holder's screen only. Only ids stored for the account are accepted.
   */
  @Get(':id/messages/:messageId/text')
  async text(
    @Auth() auth: AuthenticatedContext,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('messageId') messageId: string,
    @Query() raw: RawQuery,
  ): Promise<MessageTextView> {
    if (!/^[A-Za-z0-9_-]{1,64}$/.test(messageId)) throw new BadRequestException({ messageCode: 'MAIL_MESSAGE_ID_INVALID' });
    const { policy } = parseMessagesQuery(raw);
    return this.run(() => this.service.messageText(actorOf(auth), id, messageId, policy, new Date()));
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
        const status: number | undefined = HTTP_STATUS[error.code];
        if (status !== undefined) throw new HttpException({ messageCode: error.code }, status);
        throw new BadRequestException({ messageCode: error.code });
      }
      throw error;
    }
  }
}
