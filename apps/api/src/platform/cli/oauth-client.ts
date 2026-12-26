/**
 * Removes a registered OAuth client (ADR-0051, D-06). Run on the server only, like the
 * other commands here.
 *
 *   node dist/platform/cli/oauth-client.js remove <client_id>   # client_id: the public id returned at registration
 *
 * Removal deletes the client row first, so a code exchange still in flight waits for
 * it and then finds no client (see `OAuthService.exchangeCode`). Then every live grant
 * of that client is revoked together with its access sessions, and each revocation is
 * audited in the household that granted it. Refresh tokens stop working because their
 * grant is revoked. Grant rows stay, as history, and keep the client id as plain text.
 */
import { PrismaClient } from '@prisma/client';
import { auditStamp } from '../../shared/audit-event';

type Db = PrismaClient;

export async function removeOAuthClient(prisma: Db, clientId: string): Promise<{ grants: number }> {
  const client = await prisma.oAuthClient.findUnique({ where: { clientId }, select: { id: true } });
  if (!client) throw new Error('Não há nenhum cliente OAuth com esse identificador.');
  return prisma.$transaction(async (tx) => {
    await tx.oAuthClient.delete({ where: { id: client.id } });
    const grants = await tx.oAuthGrant.findMany({
      where: { clientId, revokedAt: null },
      select: { id: true, householdId: true },
    });
    if (grants.length === 0) return { grants: 0 };
    const now = new Date();
    const ids = grants.map((grant) => grant.id);
    await tx.oAuthGrant.updateMany({ where: { id: { in: ids } }, data: { revokedAt: now } });
    await tx.session.updateMany({ where: { oauthGrantId: { in: ids }, revokedAt: null }, data: { revokedAt: now } });
    for (const grant of grants) {
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId: grant.householdId,
          actorType: 'SYSTEM',
          action: 'oauth.revoked',
          entityType: 'OAuthGrant',
          entityId: grant.id,
          reason: 'OAuth grant revoked: client-removed. Comando no servidor.',
        },
      });
    }
    return { grants: grants.length };
  });
}

/** Runs one command line and returns the process exit code. Writes only to the given streams. */
export async function runOAuthClientCommand(
  prisma: Db,
  args: string[],
  io: { out: (text: string) => void; err: (text: string) => void } = {
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
  },
): Promise<number> {
  const [command, clientId] = args;
  try {
    if (command === 'remove' && clientId) {
      const { grants } = await removeOAuthClient(prisma, clientId);
      io.out(`Cliente removido. Autorizações revogadas: ${grants}.\n`);
      return 0;
    }
    io.err('Uso: oauth-client.js remove <client_id>\n');
    return 2;
  } catch (error) {
    io.err(`${(error as Error).message}\n`);
    return 1;
  }
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    process.exitCode = await runOAuthClientCommand(prisma, process.argv.slice(2));
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) void main();
