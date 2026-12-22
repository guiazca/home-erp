import { execFileSync, spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { PrismaClient } from '@prisma/client';
import { v7 as uuidv7 } from 'uuid';
import { describe, expect, it, beforeAll, afterAll, beforeEach } from 'vitest';

/**
 * O seed de desenvolvimento (`pnpm db:seed`) corre o processo real `prisma/seed.ts`
 * contra uma base descartável. Os cenários cobrem a atribuição do administrador da
 * instância: a conta de demonstração fica administradora numa base nova, mantém-se
 * numa segunda execução, nunca substitui um administrador real e não se entrega
 * numa base com outros utilizadores. Em produção, o seed recusa-se a correr.
 *
 * Exige TEST_DATABASE_URL (base descartável, nome terminado em `_it`) já migrada.
 */

const apiRoot = resolve(__dirname, '../..');
const url = process.env.TEST_DATABASE_URL;
if (!url) throw new Error('Defina TEST_DATABASE_URL (base descartável, ex.: homeerp_it).');
if (!/\/[^/?]*_it(\?|$)/.test(url)) throw new Error('TEST_DATABASE_URL tem de apontar a uma base terminada em _it.');

const DEMO_EMAIL = 'demo@home-erp.local';
const REAL_ADMIN_EMAIL = 'administrador-real@example.test';
const SEED_TIMEOUT = 180_000;

const prisma = new PrismaClient({ datasources: { db: { url } } });

/** Repõe a base: sem utilizadores, e com a linha única de definições como a migration a deixa. */
async function reset(): Promise<void> {
  await prisma.$executeRawUnsafe('TRUNCATE users, households CASCADE');
  await prisma.$executeRawUnsafe(
    `INSERT INTO instance_settings (id, "registrationOpen", "adminUserId") VALUES (1, true, NULL)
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
function runSeed(env: NodeJS.ProcessEnv = {}): number {
  const result = spawnSync('pnpm', ['exec', 'tsx', 'prisma/seed.ts'], {
    cwd: apiRoot,
    env: { ...process.env, DATABASE_URL: url, ...env },
    encoding: 'utf8',
  });
  return result.status ?? -1;
}

beforeAll(() => {
  // O cliente Prisma gerado tem de existir para o seed arrancar.
  execFileSync('pnpm', ['exec', 'prisma', 'generate'], { cwd: apiRoot, stdio: 'ignore' });
});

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
      expect(runSeed({ NODE_ENV: 'production' })).not.toBe(0);
      expect(await demoUserId()).toBeUndefined();
      expect(await adminUserId()).toBeNull();
    },
    SEED_TIMEOUT,
  );
});
