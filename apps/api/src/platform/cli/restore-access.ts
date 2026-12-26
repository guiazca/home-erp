/**
 * Review of access blocked by a restore (decision D12), for what the Family
 * screen cannot reach: accounts of another household, or accounts disabled when
 * the backup was older than per-household access. Whoever can run this already
 * controls the server and the database.
 *
 *   docker compose -f compose.prod.yaml exec api node dist/platform/cli/restore-access.js            # lists
 *   docker compose -f compose.prod.yaml exec api node dist/platform/cli/restore-access.js <email>    # restores one
 */
import { PrismaClient } from '@prisma/client';
import { revokeUserGrants } from '../oauth/revoke-user-grants';
import { restorableMembershipIds } from './restore-access-plan';
import { auditStamp } from '../../shared/audit-event';

async function main(): Promise<void> {
  const email = process.argv[2]?.trim().toLowerCase();
  const prisma = new PrismaClient();
  try {
    if (!email) {
      const blocked = await prisma.user.findMany({
        where: { OR: [{ isActive: false }, { memberships: { some: { revokedAt: { not: null } } } }] },
        select: { email: true, isActive: true, memberships: { select: { revokedAt: true, household: { select: { name: true } } } } },
        orderBy: { email: 'asc' },
      });
      for (const user of blocked) {
        const homes = user.memberships.filter((m) => m.revokedAt).map((m) => m.household.name);
        process.stdout.write(
          `${user.email}${user.isActive ? '' : ' (conta desativada)'}${homes.length ? ` — sem acesso a: ${homes.join(', ')}` : ''}\n`,
        );
      }
      if (blocked.length === 0) process.stdout.write('Não há acessos bloqueados.\n');
      return;
    }
    const user = await prisma.user.findUnique({ where: { email }, include: { memberships: true } });
    if (!user) {
      process.stderr.write('Não há nenhuma conta com esse email.\n');
      process.exitCode = 1;
      return;
    }
    await prisma.$transaction(async (tx) => {
      await tx.user.update({ where: { id: user.id }, data: { isActive: true } });
      // Only memberships the restore blocked; one an administrator revoked on purpose stays revoked (L3-07).
      const restorable = restorableMembershipIds(user.memberships);
      await tx.householdMembership.updateMany({
        where: { id: { in: restorable } },
        data: { revokedAt: null, revokedById: null },
      });
      // Old sessions never come back with the access.
      await revokeUserGrants(tx, user.id, { reason: 'access-restored' });
      await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } });
      for (const membership of user.memberships.filter((m) => restorable.includes(m.id))) {
        await tx.auditEvent.create({
          data: {
            ...auditStamp(),
            householdId: membership.householdId,
            actorType: 'SYSTEM',
            action: 'member.access_restored',
            entityType: 'HouseholdMembership',
            entityId: membership.id,
            reason: 'Comando no servidor',
          },
        });
      }
    });
    process.stdout.write(`Acesso reposto. Confirme o nível de permissão em Família → Acessos.\n`);
  } finally {
    await prisma.$disconnect();
  }
}

void main();
