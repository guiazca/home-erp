import { Module } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { MailAccountsService } from './application/mail-accounts.service';
import { PrismaMailAccountsRepository } from './infrastructure/prisma-mail-accounts.repository';
import { PrismaMailAccountAuditPort } from './infrastructure/prisma-mail-account-audit';
import { MailAccountsController } from './mail-accounts.controller';
import { MailMessagesService } from './application/mail-messages.service';
import { PrismaMailSyncStore } from './infrastructure/prisma-mail-sync-store';
import { MailMessagesController } from './mail-messages.controller';
import { newId } from '../../shared/id';

@Module({
  controllers: [MailAccountsController, MailMessagesController],
  providers: [
    {
      provide: MailAccountsService,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) =>
        new MailAccountsService({
          repo: new PrismaMailAccountsRepository(prisma),
          audit: new PrismaMailAccountAuditPort(prisma),
          now: () => new Date(),
          newId,
        }),
    },
    {
      provide: MailMessagesService,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) =>
        new MailMessagesService({
          accounts: new PrismaMailAccountsRepository(prisma),
          metadata: new PrismaMailSyncStore(prisma),
        }),
    },
  ],
  exports: [MailAccountsService, MailMessagesService],
})
export class MailModule {}
