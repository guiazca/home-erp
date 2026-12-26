import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it, afterAll, beforeEach } from 'vitest';
import { assertDisposableDatabaseUrl } from './database-guard';

/**
 * O seed de desenvolvimento (`pnpm db:seed`) corre o processo real `prisma/seed.ts`
 * contra uma base descartável. Os cenários cobrem a atribuição do administrador da
 * instância: a conta de demonstração fica administradora numa base nova, mantém-se
 * numa segunda execução, nunca substitui um administrador real e não se entrega
 * numa base com outros utilizadores. Em produção, o seed recusa-se a correr.
 *
 * Exige TEST_DATABASE_URL (base descartável, local, nome terminado em `_it`) já migrada, e o
 * cliente Prisma já gerado (`pnpm db:generate`; o CI gera-o antes dos testes). Este ficheiro
 * não o regenera: regenerar a meio de uma suite partilhada faz outros ficheiros falharem ao carregar o motor.
 */

const apiRoot = resolve(__dirname, '../..');
const url = assertDisposableDatabaseUrl(process.env.TEST_DATABASE_URL);

const DEMO_EMAIL = 'demo@home-erp.local';
const REAL_ADMIN_EMAIL = 'administrador-real@example.test';
const SEED_TIMEOUT = 180_000;

const prisma = new PrismaClient({ datasources: { db: { url } } });

/** Repõe a base: sem utilizadores, e com a linha única de definições como a migration a deixa. */
async function reset(): Promise<void> {
  await prisma.$executeRawUnsafe('TRUNCATE core.users, core.households CASCADE');
  await prisma.$executeRawUnsafe(
    `INSERT INTO core.instance_settings (id, "registrationOpen", "adminUserId") VALUES (1, true, NULL)
     ON CONFLICT (id) DO UPDATE SET "adminUserId" = NULL, "registrationOpen" = true`,
  );
}

async function adminUserId(): Promise<string | null> {
  const row = await prisma.instanceSettings.findUniqueOrThrow({ where: { id: 1 }, select: { adminUserId: true } });
  return row.adminUserId;
}

async function demoUserId(): Promise<string | undefined> {
  return (await prisma.user.findUnique({ where: { email: DEMO_EMAIL }, select: { id: true } }))?.id;
}

async function createUser(email: string, displayName: string): Promise<string> {
  const user = await prisma.user.create({
    data: { id: uuidv7(), email, passwordHash: 'nao-utilizavel', displayName },
    select: { id: true },
  });
  return user.id;
}

/** Corre o seed real com o ambiente indicado; devolve o código de saída. */
function runSeedResult(env: NodeJS.ProcessEnv = {}) {
  return spawnSync('pnpm', ['exec', 'tsx', 'prisma/seed.ts'], {
    cwd: apiRoot,
    env: { ...process.env, DATABASE_URL: url, ...env },
    encoding: 'utf8',
  });
}

function runSeed(env: NodeJS.ProcessEnv = {}): number {
  return runSeedResult(env).status ?? -1;
}

beforeEach(async () => {
  await reset();
}, SEED_TIMEOUT);

afterAll(async () => {
  await prisma.$disconnect();
});

describe('seed de desenvolvimento: administrador da instância', () => {
  it(
    'numa base nova, a conta de demonstração fica administradora da instância',
    async () => {
      expect(runSeed()).toBe(0);
      const demo = await demoUserId();
      expect(demo).toBeDefined();
      expect(await adminUserId()).toBe(demo);
    },
    SEED_TIMEOUT,
  );

  it(
    'uma segunda execução mantém a conta de demonstração como administradora',
    async () => {
      expect(runSeed()).toBe(0);
      expect(runSeed()).toBe(0);
      expect(await adminUserId()).toBe(await demoUserId());
    },
    SEED_TIMEOUT,
  );

  it(
    'volta a correr depois de um par de transferência ter sido criado (FIN-035)',
    async () => {
      expect(runSeed()).toBe(0);
      const { householdId } = await prisma.householdMembership.findFirstOrThrow({ where: { userId: (await demoUserId())! } });
      const [debit, credit, transfer] = await prisma.transaction.findMany({ where: { householdId }, take: 3, select: { id: true } });
      await prisma.transferPair.create({
        data: {
          id: uuidv7(),
          householdId,
          debitTransactionId: debit!.id,
          creditTransactionId: credit!.id,
          transferTransactionId: transfer!.id,
        },
      });

      expect(runSeed()).toBe(0);
    },
    SEED_TIMEOUT,
  );

  it(
    'não substitui um administrador real já definido',
    async () => {
      const realAdmin = await createUser(REAL_ADMIN_EMAIL, 'Administrador real');
      await prisma.instanceSettings.update({ where: { id: 1 }, data: { adminUserId: realAdmin } });

      expect(runSeed()).toBe(0);
      expect(await adminUserId()).toBe(realAdmin);
    },
    SEED_TIMEOUT,
  );

  it(
    'sem administrador numa base com outros utilizadores, não entrega o acesso à conta de demonstração',
    async () => {
      await createUser(REAL_ADMIN_EMAIL, 'Utilizador existente');

      expect(runSeed()).toBe(0);
      expect(await adminUserId()).toBeNull();
    },
    SEED_TIMEOUT,
  );

  it(
    'recusa correr com NODE_ENV=production e não cria dados',
    async () => {
      const refusal = runSeedResult({ NODE_ENV: 'production' });
      // A spawn failure (-1 or no status) must not pass as a refusal: the seed must have run and thrown its message.
      expect(refusal.error).toBeUndefined();
      expect(refusal.status).toBe(1);
      expect(refusal.stderr).toContain('NODE_ENV=production');
      expect(await demoUserId()).toBeUndefined();
      expect(await adminUserId()).toBeNull();
    },
    SEED_TIMEOUT,
  );
});
