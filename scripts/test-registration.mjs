#!/usr/bin/env node
// Teste de integração do cadastro controlado e do administrador da instância.
// Cria um PostgreSQL descartável (Docker, porta 5441, dados fictícios), aplica as
// migrations e arranca a API compilada (apps/api/dist). Requer `pnpm build`.
//   node scripts/test-registration.mjs
import { execFileSync, spawn } from 'node:child_process';
import { createClient, createChecker, uniqueEmail, PASSWORD } from './lib/client.mjs';

const t = createChecker('cadastro controlado');
const { check, section } = t;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const PG = 'he-test-registration-pg';
const PORT = 3398;
const BASE = `http://127.0.0.1:${PORT}`;
const DB_URL = 'postgresql://homeerp:test_only_pw@127.0.0.1:5441/homeerp?schema=public';
const env = {
  ...process.env,
  DATABASE_URL: DB_URL,
  SESSION_SECRET: 'dummy-session-secret-for-tests-0000000000000',
  API_PORT: String(PORT),
  NODE_ENV: 'test',
};
const psql = (q) => execFileSync('docker', ['exec', PG, 'psql', '-U', 'homeerp', '-d', 'homeerp', '-Atc', q], { encoding: 'utf8' }).trim();

let api;
async function startApi() {
  api = spawn('node', ['dist/main.js'], { cwd: 'apps/api', env, stdio: 'ignore' });
  for (let i = 0; i < 60; i++) {
    try {
      if ((await fetch(`${BASE}/health/live`)).ok) return;
    } catch {
      /* a arrancar */
    }
    await sleep(500);
  }
  throw new Error('a API não arrancou');
}
const stopApi = async () => {
  api.kill('SIGTERM');
  await sleep(800);
};

try {
  execFileSync('docker', ['rm', '-f', PG], { stdio: 'ignore' });
} catch {
  /* não existia */
}
execFileSync(
  'docker',
  [
    'run',
    '-d',
    '--rm',
    '--name',
    PG,
    '-e',
    'POSTGRES_USER=homeerp',
    '-e',
    'POSTGRES_PASSWORD=test_only_pw',
    '-e',
    'POSTGRES_DB=homeerp',
    '-p',
    '127.0.0.1:5441:5432',
    'postgres:17-bookworm',
  ],
  { stdio: 'ignore' },
);
try {
  // A espera e o migrate ficam dentro do try: se falharem, o contentor é removido no finally (L14-09).
  let ready = false;
  for (let i = 0; i < 40 && !ready; i++) {
    try {
      psql('select 1');
      ready = true;
    } catch {
      await sleep(1000);
    }
  }
  if (!ready) throw new Error(`PostgreSQL de teste não ficou pronto em 40 s (${PG})`);
  execFileSync('node_modules/.bin/prisma', ['migrate', 'deploy'], { cwd: 'apps/api', env, stdio: 'ignore' });

  // ---------------------------------------------------------------------
  section('1. Migration: administrador de instalações existentes (backfill)');
  {
    // Simula uma base anterior à tabela: utilizadores já existentes e a linha ainda por criar.
    psql(`delete from core.instance_settings`);
    psql(`insert into core.users (id, email, "passwordHash", "displayName", "hashVersion", "isActive", "createdAt", "updatedAt") values
      ('00000000-0000-7000-8000-000000000002', 'b@exemplo.local', 'x', 'B', 1, true, '2026-02-01', now()),
      ('00000000-0000-7000-8000-000000000001', 'a@exemplo.local', 'x', 'A', 1, true, '2026-01-01', now())`);
    const sqlText = execFileSync('cat', ['apps/api/prisma/migrations/20261122090000_instance_settings/migration.sql'], {
      encoding: 'utf8',
    });
    // The backfill is the INSERT at the end of the migration. If the marker is missing the test must
    // fail, not replay a fragment (a slice from -1 ran a single ';' and the checks below failed for no reason).
    const at = sqlText.indexOf('INSERT INTO "instance_settings"');
    if (at < 0) throw new Error('migração sem o INSERT de backfill: o teste tem de ser atualizado');
    psql(`set search_path to core; ${sqlText.slice(at)}`); // the migration's tables live in the core schema
    check(
      'o administrador é o utilizador mais antigo',
      '00000000-0000-7000-8000-000000000001',
      psql('select "adminUserId" from core.instance_settings'),
    );
    check('o cadastro mantém-se aberto numa instalação existente', 't', psql('select "registrationOpen" from core.instance_settings'));
    psql('delete from core.instance_settings');
    psql('delete from core.users');
    psql('insert into core.instance_settings (id) values (1)');
  }

  await startApi();

  // ---------------------------------------------------------------------
  section('2. Primeiro administrador sem condições de corrida');
  const clients = Array.from({ length: 8 }, () => createClient(BASE));
  const emails = clients.map((_, i) => uniqueEmail(`par${i}`));
  const results = await Promise.all(
    clients.map((c, i) => c.post('/auth/register', { email: emails[i], password: PASSWORD, displayName: `P${i}` })),
  );
  check(
    '8 registos simultâneos numa instância vazia: todos aceites (cadastro aberto por omissão)',
    8,
    results.filter((r) => r.status === 200 || r.status === 201).length,
  );
  const views = await Promise.all(clients.map((c) => c.get('/instance')));
  check('exatamente UM administrador da instância', 1, views.filter((v) => v.json?.isInstanceAdmin === true).length);
  const adminIdx = views.findIndex((v) => v.json?.isInstanceAdmin);
  const adminEmail = psql(`select email from core.users where id = (select "adminUserId" from core.instance_settings)`);
  check('o administrador registado é um dos utilizadores criados', true, emails.includes(adminEmail));
  const ADMIN = clients[adminIdx];
  const OTHER = clients[adminIdx === 0 ? 1 : 0];

  // ---------------------------------------------------------------------
  section('3. Autorização');
  const anon = createClient(BASE);
  check('sem sessão: GET /instance', 401, (await anon.get('/instance')).status);
  check('sem sessão: PATCH registo', 401, (await anon.patch('/instance/registration', { open: false })).status);
  check(
    'proprietário do seu household (não administrador da instância) é recusado',
    403,
    (await OTHER.patch('/instance/registration', { open: false })).status,
  );
  check('… e o cadastro continua aberto', 't', psql('select "registrationOpen" from core.instance_settings'));
  check('corpo inválido recusado', 400, (await ADMIN.patch('/instance/registration', { open: 'sim' })).status);
  check('o administrador de household não gere backups', 403, (await OTHER.get('/backup/status')).status);
  check(
    'o administrador da instância passa a autorização do backup (sem serviço configurado: 503)',
    503,
    (await ADMIN.get('/backup/status')).status,
  );
  check('estado público (aberto)', true, (await anon.get('/instance/public')).json.registrationOpen);

  // ---------------------------------------------------------------------
  section('4. Fechar o cadastro');
  const closed = await ADMIN.patch('/instance/registration', { open: false });
  check('o administrador fecha o cadastro', [200, false], [closed.status, closed.json.registrationOpen]);
  check('estado público (fechado)', false, (await anon.get('/instance/public')).json.registrationOpen);
  const blocked = await Promise.all(
    Array.from({ length: 5 }, (_, i) =>
      createClient(BASE).post('/auth/register', { email: uniqueEmail(`fecho${i}`), password: PASSWORD, displayName: 'X' }),
    ),
  );
  check(
    '5 registos simultâneos com o cadastro fechado: todos 403',
    [403, 403, 403, 403, 403],
    blocked.map((r) => r.status),
  );
  check('nenhum utilizador foi criado', '8', psql('select count(*) from core.users'));
  check('a recusa não revela o administrador', false, /@|exemplo/.test(blocked[0].text));
  check(
    'utilizadores existentes continuam a entrar',
    200,
    (await createClient(BASE).post('/auth/login', { email: adminEmail, password: PASSWORD })).status,
  );
  check('a sessão existente continua válida', 200, (await OTHER.get('/finance/accounts')).status);
  check(
    'a alteração ficou auditada',
    true,
    Number(psql(`select count(*) from core.audit_events where action = 'instance.registration_closed'`)) === 1,
  );

  // ---------------------------------------------------------------------
  section('5. Persistência após reinício');
  await stopApi();
  await startApi();
  check(
    'depois de reiniciar a API o cadastro continua fechado',
    false,
    (await createClient(BASE).get('/instance/public')).json.registrationOpen,
  );
  check(
    '… e um registo continua a ser recusado',
    403,
    (await createClient(BASE).post('/auth/register', { email: uniqueEmail('apos'), password: PASSWORD, displayName: 'X' })).status,
  );
  check(
    '… e o administrador continua a poder gerir (nova sessão)',
    200,
    (
      await (async () => {
        const c = createClient(BASE);
        await c.post('/auth/login', { email: adminEmail, password: PASSWORD });
        return c.get('/instance');
      })()
    ).status,
  );

  // ---------------------------------------------------------------------
  section('6. Reabrir');
  const fresh = createClient(BASE);
  await fresh.post('/auth/login', { email: adminEmail, password: PASSWORD });
  check('o administrador reabre', true, (await fresh.patch('/instance/registration', { open: true })).json.registrationOpen);
  check(
    'um registo volta a ser aceite',
    true,
    [200, 201].includes(
      (await createClient(BASE).post('/auth/register', { email: uniqueEmail('reaberto'), password: PASSWORD, displayName: 'Novo' })).status,
    ),
  );
  check(
    'o administrador não mudou',
    adminEmail,
    psql(`select email from core.users where id = (select "adminUserId" from core.instance_settings)`),
  );
} finally {
  if (api) api.kill('SIGTERM');
  try {
    execFileSync('docker', ['rm', '-f', PG], { stdio: 'ignore' });
  } catch {
    /* ok */
  }
}
t.done();
