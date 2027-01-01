/**
 * Read-only API credentials for AI clients (ADR-0034). Run on the server only,
 * like the other commands here: whoever runs this already controls the database.
 *
 *   node dist/platform/cli/api-token.js issue <email> [days=30] [--inbox] [--price-write] | [--tasks]   # prints the token once
 *   node dist/platform/cli/api-token.js revoke <email>            # revokes every such credential of the user
 *
 * The token is shown once; only its hash is stored, in the same `sessions` table
 * as browser sessions, flagged `apiReadOnly`. `--inbox` (ADR-0037) also lets that
 * credential submit fiscal QR codes to the review pile, and only to a role that may
 * write. `--price-write` (ADR-0056) lets it append AI-reported prices to a product history,
 * and only that. `--tasks` (ADR-0065) issues a credential for the family tasks
 * alone: it reads nothing else, so it cannot be joined with the other two. Each issue and revoke is audited.
 */
import { PrismaClient } from '@prisma/client';
import { generateSessionToken } from '../auth/auth.service';
import { newId } from '../../shared/id';
import { canWrite } from '../auth/access-roles';
import { auditStamp } from '../audit/audit-event';

export const MAX_API_TOKEN_DAYS = 90;

type Db = PrismaClient;

export async function issueApiToken(
  prisma: Db,
  email: string,
  days = 30,
  options: { inbox?: boolean; priceWrite?: boolean; tasks?: boolean } = {},
): Promise<string> {
  if (!Number.isInteger(days) || days < 1 || days > MAX_API_TOKEN_DAYS) {
    throw new Error(`O prazo tem de ser de 1 a ${MAX_API_TOKEN_DAYS} dias.`);
  }
  if (options.tasks && (options.inbox || options.priceWrite)) {
    throw new Error('Uma credencial de tarefas (--tasks) só abre as tarefas: não se junta a --inbox nem a --price-write.');
  }
  const normalized = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email: normalized },
    include: { memberships: { where: { revokedAt: null }, take: 1, orderBy: { createdAt: 'asc' } } },
  });
  if (!user || !user.isActive || user.memberships.length === 0) {
    throw new Error('Não há nenhuma conta ativa com acesso a um household com esse email.');
  }
  const membership = user.memberships[0]!;
  if (options.inbox && !canWrite(membership.role)) {
    throw new Error('Só um papel com escrita pode receber credencial de submissão (--inbox).');
  }
  if (options.priceWrite && !canWrite(membership.role)) {
    throw new Error('Só um papel com escrita pode receber credencial de escrita de preços (--price-write).');
  }
  if (options.tasks && !canWrite(membership.role)) {
    throw new Error('Só um papel com escrita pode receber credencial de tarefas (--tasks).');
  }
  const { token, tokenHash } = generateSessionToken();
  const sessionId = newId();
  await prisma.$transaction(async (tx) => {
    await tx.session.create({
      data: {
        id: sessionId,
        userId: user.id,
        tokenHash,
        userAgent: 'api-token-cli',
        expiresAt: new Date(Date.now() + days * 24 * 60 * 60 * 1000),
        apiReadOnly: true,
        apiSubmitInbox: options.inbox === true,
        apiPriceWrite: options.priceWrite === true,
        apiFamilyTasks: options.tasks === true,
        apiHouseholdId: membership.householdId,
      },
    });
    await tx.auditEvent.create({
      data: {
        ...auditStamp(),
        householdId: membership.householdId,
        actorType: 'SYSTEM',
        action: 'api_token.issued',
        entityType: 'Session',
        entityId: sessionId,
        reason: `${options.tasks ? 'Credencial só das tarefas da família' : `Credencial só de leitura${options.inbox ? ' com submissão à pilha de documentos' : ''}`}, ${days} dias. Comando no servidor.`,
      },
    });
  });
  return token;
}

export async function revokeApiTokens(prisma: Db, email: string): Promise<number> {
  const normalized = email.trim().toLowerCase();
  const user = await prisma.user.findUnique({
    where: { email: normalized },
    include: { memberships: { take: 1, orderBy: { createdAt: 'asc' } } },
  });
  if (!user) throw new Error('Não há nenhuma conta com esse email.');
  const householdId = user.memberships[0]?.householdId;
  const active = await prisma.session.findMany({
    where: { userId: user.id, apiReadOnly: true, revokedAt: null },
    select: { id: true, apiHouseholdId: true },
  });
  const revokeGrants = { where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date() } };
  // Refresh tokens of OAuth clients (ADR-0051) must not outlive this revocation, even
  // when no access session is still active. One updateMany is atomic on its own.
  if (active.length === 0) {
    await prisma.oAuthGrant.updateMany(revokeGrants);
    return 0;
  }
  // Every check runs before the first write, so a refused revocation changes nothing (L2-06).
  if (!householdId) throw new Error('A conta não tem nenhum household associado.');
  // Each revocation is audited in the household its credential was issued for, not in the first
  // membership, which may be one the user has left (senior review L2-02).
  if (active.some((s) => !s.apiHouseholdId)) throw new Error('Há uma credencial sem household associado; nada foi revogado.');
  // Grants and credentials change together, in one transaction (L2-06).
  await prisma.$transaction(async (tx) => {
    await tx.oAuthGrant.updateMany(revokeGrants);
    await tx.session.updateMany({
      where: { id: { in: active.map((s) => s.id) } },
      data: { revokedAt: new Date() },
    });
    for (const session of active) {
      await tx.auditEvent.create({
        data: {
          ...auditStamp(),
          householdId: session.apiHouseholdId!,
          actorType: 'SYSTEM',
          action: 'api_token.revoked',
          entityType: 'Session',
          entityId: session.id,
          reason: 'Comando no servidor.',
        },
      });
    }
  });
  return active.length;
}

/** Runs one command line and returns the process exit code. Writes only to the given streams. */
export async function runApiTokenCommand(
  prisma: Db,
  args: string[],
  io: { out: (text: string) => void; err: (text: string) => void } = {
    out: (text) => process.stdout.write(text),
    err: (text) => process.stderr.write(text),
  },
): Promise<number> {
  const inbox = args.includes('--inbox');
  const priceWrite = args.includes('--price-write');
  const tasks = args.includes('--tasks');
  const [command, email, days] = args.filter((a) => !['--inbox', '--price-write', '--tasks'].includes(a));
  try {
    if (command === 'issue' && email) {
      const token = await issueApiToken(prisma, email, days === undefined ? 30 : Number(days), { inbox, priceWrite, tasks });
      io.out(`${token}\n`);
      io.err('Guarde este token agora: não volta a ser mostrado.\n');
      return 0;
    }
    if (command === 'revoke' && email) {
      const count = await revokeApiTokens(prisma, email);
      io.out(`Credenciais revogadas: ${count}.\n`);
      return 0;
    }
    io.err('Uso: api-token.js issue <email> [dias] [--inbox] [--price-write] | issue <email> [dias] --tasks | revoke <email>\n');
    return 2;
  } catch (error) {
    io.err(`${(error as Error).message}\n`);
    return 1;
  }
}

async function main(): Promise<void> {
  const prisma = new PrismaClient();
  try {
    process.exitCode = await runApiTokenCommand(prisma, process.argv.slice(2));
  } finally {
    await prisma.$disconnect();
  }
}

if (require.main === module) void main();
