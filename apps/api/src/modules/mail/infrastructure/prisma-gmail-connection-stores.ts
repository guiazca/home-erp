import type { PrismaService } from '../../../platform/prisma/prisma.service';
import type {
  GmailTokenStore,
  PendingGmailAuthorization,
  PendingGmailAuthorizationStore,
  StoredGmailTokens,
} from '../application/gmail-connection.ports';

export class MailTokenAccountNotFoundError extends Error {
  constructor() {
    super('connected mail account not found in household');
    this.name = 'MailTokenAccountNotFoundError';
  }
}

/** PostgreSQL store of pending Gmail authorizations. The state is the primary key, so it is unique. */
export class PrismaPendingGmailAuthorizationStore implements PendingGmailAuthorizationStore {
  constructor(private readonly prisma: Pick<PrismaService, 'mailPendingGmailAuthorization'>) {}

  async save(pending: PendingGmailAuthorization): Promise<void> {
    // Abandoned attempts leave their verifier behind; an expired one is useless, so it goes now.
    await this.prisma.mailPendingGmailAuthorization.deleteMany({ where: { expiresAt: { lt: new Date() } } });
    await this.prisma.mailPendingGmailAuthorization.create({ data: { ...pending } });
  }

  async get(state: string): Promise<PendingGmailAuthorization | null> {
    const row = await this.prisma.mailPendingGmailAuthorization.findUnique({ where: { state } });
    return row === null
      ? null
      : {
          state: row.state,
          codeVerifier: row.codeVerifier,
          householdId: row.householdId,
          holderPersonId: row.holderPersonId,
          accountId: row.accountId,
          expiresAt: row.expiresAt,
        };
  }

  async delete(state: string): Promise<void> {
    await this.prisma.mailPendingGmailAuthorization.deleteMany({ where: { state } });
  }
}

/**
 * PostgreSQL store of the encrypted Gmail tokens of one account. The caller passes cipher texts only;
 * the account must be a connected one of the household, otherwise nothing is written (ADR-0055,
 * points 3 and 9).
 */
export class PrismaGmailTokenStore implements GmailTokenStore {
  constructor(private readonly prisma: Pick<PrismaService, '$transaction' | 'mailGmailToken'>) {}

  async save(householdId: string, accountId: string, tokens: StoredGmailTokens): Promise<void> {
    await this.prisma.$transaction(async (tx) => {
      // The update locks the account row, so a concurrent disconnect cannot leave tokens behind.
      const account = await tx.mailAccount.updateMany({
        where: { id: accountId, householdId, status: 'CONNECTED' },
        data: { status: 'CONNECTED' },
      });
      if (account.count !== 1) throw new MailTokenAccountNotFoundError();

      await tx.mailGmailToken.upsert({
        where: { accountId },
        create: { accountId, householdId, ...tokens },
        update: { householdId, ...tokens },
      });
    });
  }

  /** Only the account's own household can read its tokens; another household gets null. */
  async load(householdId: string, accountId: string): Promise<StoredGmailTokens | null> {
    const row = await this.prisma.mailGmailToken.findFirst({
      where: { accountId, householdId },
      select: { accessCipher: true, refreshCipher: true, expiresAt: true },
    });
    return row ?? null;
  }
}
