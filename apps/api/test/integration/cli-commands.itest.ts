import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PrismaClient } from '@prisma/client';
import { openRegistration, signUp, startApp, type Session, type TestApp } from './http/app';
import { INSTALLATION_MARKER } from '../../src/platform/instance/installation';

/**
 * Comandos de servidor (`dist/platform/cli/*` em produção), executados dentro do processo de
 * teste para que a cobertura os conte. Cada comando lê `process.argv` e o ambiente e
 * corre `main()` ao ser importado; aqui repõe-se o módulo, espiam-se as saídas e
 * confirma-se o efeito na base descartável. Nada é criado fora dela.
 */
let t: TestApp;
let owner: Session;
let stdout: string[];
let stderr: string[];
let argv: string[];

beforeAll(async () => {
  t = await startApp();
  await openRegistration(t.prisma);
  owner = await signUp(t, 'Cli Owner');
});

afterAll(async () => {
  await t?.close();
});

beforeEach(() => {
  stdout = [];
  stderr = [];
  argv = process.argv;
  vi.spyOn(process.stdout, 'write').mockImplementation((chunk: string | Uint8Array) => {
    stdout.push(String(chunk));
    return true;
  });
  vi.spyOn(process.stderr, 'write').mockImplementation((chunk: string | Uint8Array) => {
    stderr.push(String(chunk));
    return true;
  });
  process.exitCode = undefined;
  vi.resetModules();
});

afterEach(() => {
  vi.restoreAllMocks();
  process.argv = argv;
  process.exitCode = undefined;
  delete process.env.STORAGE_DIR;
});

/** Importa o comando com estes argumentos. `main()` corre ao importar, por isso o módulo é reposto. */
async function run(script: string, args: string[]): Promise<void> {
  process.argv = ['node', script, ...args];
  await import(script);
}

describe('restauro de acesso (cli/restore-access)', () => {
  it('lista os acessos bloqueados, com a casa a que a pessoa já não tem acesso', async () => {
    const other = await signUp(t, 'Bloqueada');
    await t.prisma.householdMembership.updateMany({
      where: { userId: other.userId },
      data: { revokedAt: new Date() },
    });

    await run('../../src/platform/cli/restore-access', []);
    await vi.waitFor(() => expect(stdout.join('')).toContain(other.email), {
      timeout: 5_000,
    });
    expect(stdout.join('')).toContain('sem acesso a:');
  });

  it('repõe o acesso de um utilizador, desativa as sessões antigas e regista a auditoria', async () => {
    const target = await signUp(t, 'Reposta');
    await t.prisma.householdMembership.updateMany({
      where: { userId: target.userId },
      data: { revokedAt: new Date() },
    });
    await t.prisma.user.update({
      where: { id: target.userId },
      data: { isActive: false },
    });

    await run('../../src/platform/cli/restore-access', [target.email]);
    await vi.waitFor(() => expect(stdout.join('')).toContain('Acesso reposto'), { timeout: 5_000 });

    const user = await t.prisma.user.findUniqueOrThrow({
      where: { id: target.userId },
    });
    expect(user.isActive).toBe(true);
    const membership = await t.prisma.householdMembership.findFirstOrThrow({
      where: { userId: target.userId },
    });
    expect(membership.revokedAt).toBeNull();

    // A sessão de antes não volta com o acesso.
    const oldSession = await t.prisma.session.findFirst({
      where: { userId: target.userId },
    });
    expect(oldSession?.revokedAt).not.toBeNull();

    const audit = await t.prisma.auditEvent.findFirst({
      where: { action: 'member.access_restored', entityId: membership.id },
    });
    expect(audit?.reason).toBe('Comando no servidor');
  });

  it('um email sem conta termina com erro, sem alterar nada', async () => {
    await run('../../src/platform/cli/restore-access', ['ninguem@example.test']);
    await vi.waitFor(() => expect(stderr.join('')).toContain('Não há nenhuma conta com esse email.'), { timeout: 5_000 });
    expect(process.exitCode).toBe(1);
  });
});

describe('recuperação de palavra-passe (cli/reset-password)', () => {
  it('sem email, mostra o uso e sai com 2', async () => {
    await run('../../src/platform/cli/reset-password', []);
    expect(stderr.join('')).toContain('Uso:');
    expect(process.exitCode).toBe(2);
  });

  it('um email sem conta com acesso sai com 1', async () => {
    await run('../../src/platform/cli/reset-password', ['ninguem.aqui@example.test']);
    await vi.waitFor(() => expect(stderr.join('')).toContain('Não há nenhuma conta com acesso'), { timeout: 5_000 });
    expect(process.exitCode).toBe(1);
  });

  it('uma conta desativada não recebe ligação de recuperação', async () => {
    const off = await signUp(t, 'Desativada');
    await t.prisma.user.update({
      where: { id: off.userId },
      data: { isActive: false },
    });

    await run('../../src/platform/cli/reset-password', [off.email]);
    await vi.waitFor(() => expect(stderr.join('')).toContain('Não há nenhuma conta com acesso'), { timeout: 5_000 });
    expect(
      await t.prisma.passwordResetToken.count({
        where: { userId: off.userId },
      }),
    ).toBe(0);
  });

  it('uma conta ativa recebe um caminho de recuperação de uso único, e o token só fica guardado como hash', async () => {
    const before = await t.prisma.passwordResetToken.count({
      where: { userId: owner.userId },
    });

    await run('../../src/platform/cli/reset-password', [owner.email.toUpperCase()]);
    await vi.waitFor(() => expect(stdout.join('')).toContain('/#recuperar='), {
      timeout: 5_000,
    });
    expect(stdout.join('')).toContain('uma única vez');
    expect(process.exitCode).toBeUndefined();

    const token = /\/#recuperar=(\S+)/.exec(stdout.join(''))![1]!;
    const after = await t.prisma.passwordResetToken.count({
      where: { userId: owner.userId },
    });
    expect(after).toBe(before + 1);
    // O token em claro nunca vai para a base.
    const stored = await t.prisma.passwordResetToken.findMany({
      where: { userId: owner.userId },
    });
    expect(stored.some((row) => JSON.stringify(row).includes(token))).toBe(false);
  });
});

describe('arranque (cli/preflight)', () => {
  let dir: string;

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'home-erp-preflight-'));
    process.env.STORAGE_DIR = dir;
  });

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  it('com utilizadores na base, arranca sem registar nem recusar', async () => {
    const disconnect = vi.spyOn(PrismaClient.prototype, '$disconnect');
    await run('../../src/platform/cli/preflight', []);
    await vi.waitFor(() => expect(disconnect).toHaveBeenCalled(), {
      timeout: 10_000,
    });
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(process.exitCode).toBeUndefined();
    expect(stderr.join('')).not.toContain('PARADO');
  });

  it('recusa arrancar quando a base em falta tem indícios de uma instalação anterior', async () => {
    // Base inexistente no mesmo servidor: o comando só lê, nunca a cria.
    const real = process.env.DATABASE_URL;
    process.env.DATABASE_URL = real!.replace(/\/[^/?]+(\?|$)/, '/homeerp_cov_absent_it$1');
    writeFileSync(join(dir, INSTALLATION_MARKER), 'instalado\n');
    try {
      await run('../../src/platform/cli/preflight', []);
      await vi.waitFor(() => expect(stderr.join('')).toContain('PARADO'), {
        timeout: 10_000,
      });
      expect(process.exitCode).toBe(1);
      expect(stderr.join('')).toContain('Não apague volumes');
    } finally {
      process.env.DATABASE_URL = real;
    }
  });

  it('uma base inalcançável para o arranque para e não cria nada', async () => {
    const real = process.env.DATABASE_URL;
    process.env.DATABASE_URL = 'postgresql://nobody@127.0.0.1:9/nothing_it?connect_timeout=1';
    try {
      await run('../../src/platform/cli/preflight', []);
      await vi.waitFor(() => expect(stderr.join('')).toContain('PARADO: não foi possível verificar'), { timeout: 20_000 });
      expect(process.exitCode).toBe(1);
    } finally {
      process.env.DATABASE_URL = real;
    }
  }, 30_000);

  it('uma base da versão anterior à separação de schemas (users em public) não é tratada como vazia', async () => {
    // Antes da migração de schemas a tabela de utilizadores está em `public`. Com dados, o
    // arranque tem de continuar a ser permitido: a migração move-a para `core`.
    const real = process.env.DATABASE_URL;
    const legacyName = 'homeerp_legacy_preflight_it';
    await t.prisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${legacyName}`);
    await t.prisma.$executeRawUnsafe(`CREATE DATABASE ${legacyName}`);
    const legacyUrl = real!.replace(/\/[^/?]+(\?|$)/, `/${legacyName}$1`);
    const legacy = new PrismaClient({ datasources: { db: { url: legacyUrl } }, log: [] });
    try {
      await legacy.$executeRawUnsafe('CREATE TABLE public.users (id uuid PRIMARY KEY)');
      await legacy.$executeRawUnsafe('INSERT INTO public.users (id) VALUES (gen_random_uuid())');
      await legacy.$disconnect();
      writeFileSync(join(dir, INSTALLATION_MARKER), 'instalado\n');
      process.env.DATABASE_URL = legacyUrl;
      const disconnect = vi.spyOn(PrismaClient.prototype, '$disconnect');
      await run('../../src/platform/cli/preflight', []);
      await vi.waitFor(() => expect(disconnect).toHaveBeenCalled(), { timeout: 10_000 });
      await new Promise((resolve) => setTimeout(resolve, 50));
      expect(stderr.join('')).not.toContain('PARADO');
      expect(process.exitCode).toBeUndefined();
    } finally {
      process.env.DATABASE_URL = real;
      await t.prisma.$executeRawUnsafe(`DROP DATABASE IF EXISTS ${legacyName} WITH (FORCE)`);
    }
  }, 30_000);
});
