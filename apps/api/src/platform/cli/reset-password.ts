/**
 * Recovery from the server, for when the instance administrator forgets the
 * password. Whoever can run this already controls the server and the database.
 *
 *   docker compose -f compose.prod.yaml exec api node dist/platform/cli/reset-password.js <email>
 *
 * Prints a single-use link path, valid for one hour. It never sets or shows a
 * password.
 */
import { PrismaClient } from '@prisma/client';
import { issueResetToken } from '../auth/password-reset';

async function main(): Promise<void> {
  const email = process.argv[2]?.trim().toLowerCase();
  if (!email) {
    process.stderr.write('Uso: node dist/platform/cli/reset-password.js <email>\n');
    process.exitCode = 2;
    return;
  }
  const prisma = new PrismaClient();
  try {
    const user = await prisma.user.findUnique({
      where: { email },
      include: { memberships: { where: { revokedAt: null }, take: 1, orderBy: { createdAt: 'asc' } } },
    });
    if (!user?.isActive || !user.memberships[0]) {
      process.stderr.write('Não há nenhuma conta com acesso para esse email.\n');
      process.exitCode = 1;
      return;
    }
    const { token, expiresAt } = await prisma.$transaction((tx) =>
      issueResetToken(tx, { userId: user.id, householdId: user.memberships[0]!.householdId, createdById: null }),
    );
    process.stdout.write(`Abra, no endereço do Home ERP:\n  /#recuperar=${token}\nVálida até ${expiresAt.toISOString()}, uma única vez.\n`);
  } finally {
    await prisma.$disconnect();
  }
}

void main();
