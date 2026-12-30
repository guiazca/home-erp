import { BadRequestException, Body, Controller, Delete, Get, HttpCode, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { Auth } from '../../platform/auth/session.guard';
import type { AuthenticatedContext } from '../../platform/auth/auth.service';
import { MailBlockedSendersService, type BlockedSenderView } from './application/mail-blocked-senders.service';
import { parseSenderParam } from './mail-messages.controller';
import { actorOf, requireMailWrite, runMail } from './mail-http';

const senderOf = (body: unknown): string => {
  const raw = typeof body === 'object' && body !== null ? (body as { sender?: unknown }).sender : undefined;
  // PostgreSQL text cannot hold NUL.
  if (typeof raw === 'string' && raw.includes('\0')) throw new BadRequestException({ messageCode: 'MAIL_BLOCK_SENDER_INVALID' });
  return parseSenderParam(raw);
};

/** Blocked senders of an account. Both changes can be repeated without another effect. */
@Controller('mail/accounts/:id/blocked-senders')
export class MailBlockedSendersController {
  constructor(private readonly service: MailBlockedSendersService) {}

  @Get()
  async list(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string): Promise<{ senders: BlockedSenderView[] }> {
    return { senders: await runMail(() => this.service.list(actorOf(auth), id)) };
  }

  @Post()
  @HttpCode(204)
  async block(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string, @Body() body: unknown): Promise<void> {
    requireMailWrite(auth);
    const sender = senderOf(body);
    await runMail(() => this.service.block(actorOf(auth), id, sender));
  }

  @Delete()
  @HttpCode(204)
  async unblock(@Auth() auth: AuthenticatedContext, @Param('id', ParseUUIDPipe) id: string, @Query('sender') raw: unknown): Promise<void> {
    requireMailWrite(auth);
    const sender = senderOf({ sender: raw });
    await runMail(() => this.service.unblock(actorOf(auth), id, sender));
  }
}
