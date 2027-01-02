import { Logger, Module } from '@nestjs/common';
import { AlertSources } from '../../platform/alerts/alert-sources';
import { AlertsModule } from '../../platform/alerts/alerts.module';
import { PrismaService } from '../../platform/prisma/prisma.service';
import { newId } from '../../shared/id';
import { GmailConnectionService } from './application/gmail-connection.service';
import { MailAccountsService } from './application/mail-accounts.service';
import { MailBlockedSendersService } from './application/mail-blocked-senders.service';
import { MailCleanupService } from './application/mail-cleanup.service';
import { MailMessagesService } from './application/mail-messages.service';
import { MailUnsubscribeService } from './application/mail-unsubscribe.service';
import { GmailClient } from './infrastructure/gmail-client';
import { gmailOAuthConfigFromEnv } from './infrastructure/gmail-oauth-config';
import { createGmailOAuthPost } from './infrastructure/gmail-oauth-post';
import { createGmailTokenRevoker } from './infrastructure/gmail-token-revoker';
import { createHttpsUnsubscribeRequester } from './infrastructure/https-unsubscribe-requester';
import { PrismaGmailTokenStore, PrismaPendingGmailAuthorizationStore } from './infrastructure/prisma-gmail-connection-stores';
import { PrismaMailAccountAuditPort } from './infrastructure/prisma-mail-account-audit';
import { PrismaMailAccountsRepository } from './infrastructure/prisma-mail-accounts.repository';
import { PrismaMailBlockedSendersStore } from './infrastructure/prisma-mail-blocked-senders';
import { PrismaMailSyncRequests } from './infrastructure/prisma-mail-sync-requests';
import { PrismaMailSyncStore } from './infrastructure/prisma-mail-sync-store';
import { PrismaMailTrashAuditPort } from './infrastructure/prisma-mail-trash-audit';
import { PrismaMailUnsubscribeAuditPort } from './infrastructure/prisma-mail-unsubscribe-audit';
import { MailSyncScheduler } from './jobs/mail-sync.scheduler';
import { MailAlertSource } from './alerts/mail-alert-source';
import { MailAccountsController } from './mail-accounts.controller';
import { MailBlockedSendersController } from './mail-blocked-senders.controller';
import { GMAIL_CONNECTION_SERVICE, MailGmailController } from './mail-gmail.controller';
import { MailMessagesController } from './mail-messages.controller';

@Module({
  imports: [AlertsModule],
  controllers: [MailAccountsController, MailMessagesController, MailGmailController, MailBlockedSendersController],
  providers: [
    MailSyncScheduler,
    {
      // Asks the central alerts for a Gmail account that has to be connected again.
      provide: MailAlertSource,
      inject: [PrismaService, AlertSources],
      useFactory: (prisma: PrismaService, sources: AlertSources) => {
        const source = new MailAlertSource(prisma);
        sources.register(source);
        return source;
      },
    },
    {
      // Without the Gmail settings it gives no provider, and the routes that need one answer 503.
      provide: GmailClient,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) =>
        new GmailClient(gmailOAuthConfigFromEnv(process.env), new PrismaGmailTokenStore(prisma), fetch),
    },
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
          sync: new PrismaMailSyncRequests(prisma),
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
      inject: [PrismaService, GmailClient],
      useFactory: (prisma: PrismaService, gmail: GmailClient) =>
        new MailMessagesService({
          accounts: new PrismaMailAccountsRepository(prisma),
          metadata: new PrismaMailSyncStore(prisma),
          audit: new PrismaMailAccountAuditPort(prisma),
          now: () => new Date(),
          // Reads one message's text on demand; nothing is stored.
          textReaderFor: (account) => gmail.providerFor(account),
        }),
    },
    {
      // Moves previewed messages to the Gmail trash.
      provide: MailCleanupService,
      inject: [PrismaService, MailMessagesService, GmailClient],
      useFactory: (prisma: PrismaService, messages: MailMessagesService, gmail: GmailClient) =>
        new MailCleanupService({
          accounts: new PrismaMailAccountsRepository(prisma),
          messages,
          trashProviderFor: (account) => gmail.providerFor(account),
          metadata: new PrismaMailSyncStore(prisma),
          audit: new PrismaMailTrashAuditPort(prisma),
          now: () => new Date(),
        }),
    },
    {
      // Off unless MAIL_UNSUBSCRIBE_ENABLED=true (default off). Without it the route answers 503 and sends nothing.
      provide: MailUnsubscribeService,
      inject: [PrismaService, MailMessagesService, GmailClient],
      useFactory: (prisma: PrismaService, messages: MailMessagesService, gmail: GmailClient) => {
        const enabled = process.env.MAIL_UNSUBSCRIBE_ENABLED === 'true';
        const requester = enabled ? createHttpsUnsubscribeRequester({ timeoutMs: 10_000 }) : null;
        return new MailUnsubscribeService({
          accounts: new PrismaMailAccountsRepository(prisma),
          messages,
          requesterFor: () => requester,
          messageSenderFor: (account) => gmail.providerFor(account),
          audit: new PrismaMailUnsubscribeAuditPort(prisma),
          now: () => new Date(),
        });
      },
    },
    {
      provide: MailBlockedSendersService,
      inject: [PrismaService],
      useFactory: (prisma: PrismaService) =>
        new MailBlockedSendersService({
          accounts: new PrismaMailAccountsRepository(prisma),
          store: new PrismaMailBlockedSendersStore(prisma),
          audit: new PrismaMailAccountAuditPort(prisma),
          now: () => new Date(),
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
          sync: new PrismaMailSyncRequests(prisma),
          audit: new PrismaMailAccountAuditPort(prisma),
          now: () => new Date(),
          tokenKey: config.tokenKey,
          client: { clientId: config.clientId, clientSecret: config.clientSecret, redirectUri: config.redirectUri },
          post: createGmailOAuthPost(fetch),
        });
      },
    },
  ],
  exports: [MailAccountsService, MailMessagesService, MailCleanupService, MailUnsubscribeService],
})
export class MailModule {}
