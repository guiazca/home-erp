import type { PrismaService } from '../../../platform/prisma/prisma.service';
import { decryptToken } from '../../../platform/credentials/token-cipher';

const REVOKE_ENDPOINT = 'https://oauth2.googleapis.com/revoke';

export interface GmailTokenRevokerDeps {
  prisma: Pick<PrismaService, 'mailGmailToken'>;
  tokenKey: Buffer;
  fetch: typeof fetch;
}

/**
 * Asks Google to revoke the grant of one account (ADR-0055, point 3). Errors carry the status only:
 * neither the token nor the provider body leaves this function.
 */
export function createGmailTokenRevoker(deps: GmailTokenRevokerDeps): (householdId: string, accountId: string) => Promise<void> {
  return async (householdId, accountId) => {
    const row = await deps.prisma.mailGmailToken.findFirst({ where: { accountId, householdId }, select: { refreshCipher: true } });
    if (!row) return;

    const response = await deps.fetch(REVOKE_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ token: decryptToken(row.refreshCipher, deps.tokenKey) }).toString(),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) throw new Error(`Gmail revoke endpoint refused the request with status ${response.status}`);
  };
}
