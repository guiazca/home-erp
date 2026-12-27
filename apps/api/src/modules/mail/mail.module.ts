import { Logger, Module } from '@nestjs/common';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { MailAccountsService } from './application/mail-accounts.service';
import { PrismaMailAccountsRepository } from './infrastructure/prisma-mail-accounts.repository';
import { PrismaMailAccountAuditPort } from './infrastructure/prisma-mail-account-audit';
import { MailAccountsController } from './mail-accounts.controller';
import { MailMessagesService } from './application/mail-messages.service';
import { PrismaMailSyncStore } from './infrastructure/prisma-mail-sync-store';
import { MailMessagesController } from './mail-messages.controller';
import { newId } from '../../shared/id';
import { GmailConnectionService } from './application/gmail-connection.service';
import { PrismaGmailTokenStore, PrismaPendingGmailAuthorizationStore } from './infrastructure/prisma-gmail-connection-stores';
import { gmailOAuthConfigFromEnv } from './infrastructure/gmail-oauth-config';
import { createGmailTokenRevoker } from './infrastructure/gmail-token-revoker';
import { createGmailOAuthPost } from './infrastructure/gmail-oauth-post';
import { GMAIL_CONNECTION_SERVICE, MailGmailController } from './mail-gmail.controller';

@Module({
  controllers: [MailAccountsController, MailMessagesController, MailGmailController],
  providers: [
    {
      provide: MailAccountsService,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => {
        const config = gmailOAuthConfigFromEnv(process.env);
        const revoke = config && createGmailTokenRevoker({ prisma, tokenKey: config.tokenKey, fetch });
        return new MailAccountsService({
          repo: new PrismaMailAccountsRepository(prisma),
          audit: new PrismaMailAccountAuditPort(prisma),
          now: () => new Date(),
          newId,
          revokeAccess: revoke
            ? (householdId, accountId) =>
                revoke(householdId, accountId).catch((error: unknown) => {
                  new Logger(MailModule.name).warn(`Gmail access was not revoked at the provider: ${(error as Error).message}`);
                })
            : undefined,
        });
      },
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
    {
      // Null when the Gmail settings are absent: the routes then answer 503. Partial settings fail at start-up.
      provide: GMAIL_CONNECTION_SERVICE,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) => {
        const config = gmailOAuthConfigFromEnv(process.env);
        if (config === null) return null;
        return new GmailConnectionService({
          accounts: new PrismaMailAccountsRepository(prisma),
          pending: new PrismaPendingGmailAuthorizationStore(prisma),
          tokens: new PrismaGmailTokenStore(prisma),
          now: () => new Date(),
          tokenKey: config.tokenKey,
          client: { clientId: config.clientId, clientSecret: config.clientSecret, redirectUri: config.redirectUri },
          post: createGmailOAuthPost(fetch),
        });
      },
    },
  ],
  exports: [MailAccountsService, MailMessagesService],
})
export class MailModule {}
