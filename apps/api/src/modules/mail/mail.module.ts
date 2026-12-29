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
import { MailCleanupService } from './application/mail-cleanup.service';
import { PrismaMailTrashAuditPort } from './infrastructure/prisma-mail-trash-audit';
import { GmailAccessTokenService } from './application/gmail-access-token.service';
import { MailUnsubscribeService } from './application/mail-unsubscribe.service';
import { PrismaMailUnsubscribeAuditPort } from './infrastructure/prisma-mail-unsubscribe-audit';
import { createHttpsUnsubscribeRequester } from './infrastructure/https-unsubscribe-requester';
import { GmailMailProvider } from './infrastructure/gmail-mail-provider';

const GMAIL_API_BASE = 'https://gmail.googleapis.com/gmail/v1';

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
      useFactory: (prisma: PrismaService) => {
        const config = gmailOAuthConfigFromEnv(process.env);
        const tokens =
          config &&
          new GmailAccessTokenService({
            tokens: new PrismaGmailTokenStore(prisma),
            now: () => new Date(),
            tokenKey: config.tokenKey,
            client: { clientId: config.clientId, clientSecret: config.clientSecret },
            post: createGmailOAuthPost(fetch),
          });
        return new MailMessagesService({
          accounts: new PrismaMailAccountsRepository(prisma),
          metadata: new PrismaMailSyncStore(prisma),
          // Reads one message's text on demand; nothing is stored. Without Gmail settings the route answers 503.
          textReaderFor: (account) => {
            if (!tokens || account.provider !== 'GMAIL') return null;
            return new GmailMailProvider({
              fetch,
              baseUrl: GMAIL_API_BASE,
              accessToken: () => tokens.accessTokenFor(account.householdId, account.id),
            });
          },
        });
      },
    },
    {
      // Moves previewed messages to the Gmail trash. Without Gmail settings no provider exists and the route answers 503.
      provide: MailCleanupService,
      inject: [PrismaService, MailMessagesService],
      useFactory: (prisma: PrismaService, messages: MailMessagesService) => {
        const config = gmailOAuthConfigFromEnv(process.env);
        const tokens =
          config &&
          new GmailAccessTokenService({
            tokens: new PrismaGmailTokenStore(prisma),
            now: () => new Date(),
            tokenKey: config.tokenKey,
            client: { clientId: config.clientId, clientSecret: config.clientSecret },
            post: createGmailOAuthPost(fetch),
          });
        return new MailCleanupService({
          accounts: new PrismaMailAccountsRepository(prisma),
          messages,
          trashProviderFor: (account) => {
            if (!tokens || account.provider !== 'GMAIL') return null;
            return new GmailMailProvider({
              fetch,
              baseUrl: GMAIL_API_BASE,
              accessToken: () => tokens.accessTokenFor(account.householdId, account.id),
            });
          },
          metadata: new PrismaMailSyncStore(prisma),
          audit: new PrismaMailTrashAuditPort(prisma),
          now: () => new Date(),
        });
      },
    },
    {
      // Off unless MAIL_UNSUBSCRIBE_ENABLED=true (default off). Without it the route answers 503 and sends nothing.
      provide: MailUnsubscribeService,
      inject: [PrismaService, MailMessagesService],
      useFactory: (prisma: PrismaService, messages: MailMessagesService) => {
        const enabled = process.env.MAIL_UNSUBSCRIBE_ENABLED === 'true';
        const requester = enabled ? createHttpsUnsubscribeRequester({ fetch, timeoutMs: 10_000 }) : null;
        return new MailUnsubscribeService({
          accounts: new PrismaMailAccountsRepository(prisma),
          messages,
          requesterFor: () => requester,
          audit: new PrismaMailUnsubscribeAuditPort(prisma),
          now: () => new Date(),
        });
      },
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
  exports: [MailAccountsService, MailMessagesService, MailCleanupService, MailUnsubscribeService],
})
export class MailModule {}
