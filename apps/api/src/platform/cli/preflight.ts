/**
 * Runs in the container before `prisma migrate deploy`, which creates a missing
 * database and fills an empty one: after it, a lost database looks like a new
 * installation, open to whoever registers first (QA-001 BKP-010, decision D6).
 * It only reads. It exits with an error, and so nothing is created or migrated,
 * when the installation had data and the database is missing or has no users, and
 * when it cannot tell.
 */
import { PrismaClient } from '@prisma/client';
import { bootDecision, installationEvidence, markInstallation, storageDir, type DatabaseState } from '../instance/installation';

const STATE_NAMES: Record<DatabaseState, string> = {
  missing: 'está em falta',
  blank: 'existe mas não tem tabelas',
  'no-users': 'não tem nenhum utilizador',
  'has-users': 'tem utilizadores',
};

/** Prisma's code for «the database does not exist», on a server that answers. */
function isMissingDatabase(error: unknown): boolean {
  const code = (error as { errorCode?: string; code?: string } | null)?.errorCode;
  const message = error instanceof Error ? error.message : '';
  return code === 'P1003' || /Database `?[^`]*`? does not exist/i.test(message);
}

async function databaseState(): Promise<DatabaseState> {
  const prisma = new PrismaClient({ log: [] });
  try {
    // Before the schema split (migration 20261223220000) the users table is in `public`.
    // A database that still has it there is an installation with data, not a blank one:
    // `migrate deploy` moves the table, so the check reads it where it is now.
    const [layout] = await prisma.$queryRaw<{ core: boolean; legacy: boolean }[]>`
      SELECT to_regclass('core.users') IS NOT NULL AS core, to_regclass('public.users') IS NOT NULL AS legacy`;
    if (layout?.core) {
      const [users] = await prisma.$queryRaw<{ present: boolean }[]>`SELECT EXISTS (SELECT 1 FROM core.users) AS present`;
      return users?.present ? 'has-users' : 'no-users';
    }
    if (layout?.legacy) {
      const [users] = await prisma.$queryRaw<{ present: boolean }[]>`SELECT EXISTS (SELECT 1 FROM public.users) AS present`;
      return users?.present ? 'has-users' : 'no-users';
    }
    return 'blank';
  } catch (error) {
    if (isMissingDatabase(error)) return 'missing';
    throw error;
  } finally {
    await prisma.$disconnect().catch(() => undefined);
  }
}

const say = (line: string): void => {
  process.stderr.write(`[arranque] ${line}\n`);
};

async function main(): Promise<void> {
  const state = await databaseState();
  const dir = storageDir();
  // With users there is nothing to decide, even if the volume cannot be read.
  const evidence = state === 'has-users' ? true : await installationEvidence(dir);
  const decision = bootDecision(state, evidence);
  if (decision === 'refuse') {
    say(`PARADO: esta instalação já tinha dados e a base de dados ${STATE_NAMES[state]}.`);
    say('Nada foi criado, migrado nem alterado, e o registo não abre.');
    say('Não apague volumes. Os dados podem estar noutra base no mesmo PostgreSQL (por exemplo <base>_pre_restore_<data>) ou num backup.');
    say('Pare já o serviço de backup (stop backup-agent): um backup desta base pode apagar conjuntos bons pela retenção.');
    say('Para recuperar, siga «Arranque recusado» em docs/operations/09-backup-e-restauracao.md.');
    process.exitCode = 1;
    return;
  }
  if (decision === 'start-and-mark') {
    // The database is there: failing to write the mark does not stop it from serving.
    await markInstallation(dir).catch((error: unknown) => {
      say(`AVISO: não foi possível registar a instalação em ${dir}: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
}

main().catch((error: unknown) => {
  say('PARADO: não foi possível verificar o estado da instalação; nada foi criado nem migrado.');
  say(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
