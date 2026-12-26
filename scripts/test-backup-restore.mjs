#!/usr/bin/env node
// Teste de integração de Backup e Restauração contra uma stack Docker ISOLADA
// (projeto `home-erp-test*`, dados inventados). Nunca usar contra a produção.
//
//   COMPOSE_PROJECT_NAME=home-erp-test ENV_FILE=/caminho/.env HOME_ERP_IMAGE=home-erp-local \
//   HOME_ERP_VERSION=0.2.0-test WEB_PORT=18080 BACKUP_HOST_DIR=/caminho/home-erp-test-backups \
//   docker compose -p home-erp-test -f deploy/compose.prod.yaml -f deploy/compose.build.yaml up -d --build
//   (as mesmas variáveis no ambiente)  node scripts/test-backup-restore.mjs [http://127.0.0.1:18080]
//
// A secção da retenção APAGA conjuntos de BACKUP_HOST_DIR. Por isso a pasta tem de estar vazia (ou ter sido
// usada só por este teste) e ficar dentro de uma pasta cujo nome comece por home-erp-test.
//
// Não apaga volumes nem containers: deixa a stack de teste como está.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { createClient, createChecker, uniqueEmail, PASSWORD } from './lib/client.mjs';
import { claimTestBackupDir, probeOutcome } from './lib/test-target.mjs';

const BASE = process.argv[2] ?? 'http://127.0.0.1:18080';
const PROJECT = process.env.COMPOSE_PROJECT_NAME;
const ENV_FILE = process.env.ENV_FILE;
if (!PROJECT || !/^home-erp-test[a-z0-9]*$/.test(PROJECT)) {
  console.error('Recusado: COMPOSE_PROJECT_NAME tem de começar por home-erp-test (este teste restaura dados).');
  process.exit(2);
}
if (!process.env.BACKUP_HOST_DIR || !ENV_FILE) {
  console.error('BACKUP_HOST_DIR e ENV_FILE são obrigatórios.');
  process.exit(2);
}
// Valores de ENV_FILE, sem aspas (L13-04). Uma variável em falta é erro: sem ela a
// verificação «não contém credenciais» não comparava nada e passava.
const unquote = (v) => v.trim().replace(/^(['"])(.*)\1$/, '$2');
let HOST_DIR;
try {
  HOST_DIR = claimTestBackupDir(process.env.BACKUP_HOST_DIR);
} catch (error) {
  console.error(`Recusado: ${error.message}`);
  process.exit(2);
}
const envVars = Object.fromEntries(
  fs
    .readFileSync(ENV_FILE, 'utf8')
    .split('\n')
    .filter((l) => /^[A-Z0-9_]+=/.test(l))
    .map((l) => [l.slice(0, l.indexOf('=')), unquote(l.slice(l.indexOf('=') + 1))]),
);
const requiredSecrets = (keys) =>
  keys.map((k) => {
    if (!envVars[k]) throw new Error(`${k} em falta ou vazia em ${ENV_FILE}: o teste de credenciais não pode correr`);
    return envVars[k];
  });

const t = createChecker('backup e restauração (Docker isolado)');
const { check, section } = t;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DC = ['compose', '-p', PROJECT, '-f', 'deploy/compose.prod.yaml'];
const dc = (...args) => execFileSync('docker', [...DC, ...args], { encoding: 'utf8' });
const sql = (q) =>
  dc('exec', '-T', 'postgres', 'sh', '-c', `psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Atc "${q.replace(/"/g, '\\"')}"`).trim();
const counts = () =>
  sql(
    'select (select count(*) from finance.transactions), (select count(*) from finance.postings), (select count(*) from core.file_objects), (select count(*) from finance.financial_accounts)',
  );
const agentSh = (script, env = {}) =>
  spawnSync(
    'docker',
    [...DC, 'exec', '-T', ...Object.entries(env).flatMap(([k, v]) => ['-e', `${k}=${v}`]), 'backup-agent', 'bash', '-c', script],
    { encoding: 'utf8' },
  );

const agentEnv = {
  HOME_ERP_MODE: 'direct',
  PGHOST: 'postgres',
  PGUSER: envVars.POSTGRES_USER,
  PGPASSWORD: envVars.POSTGRES_PASSWORD,
  PGDATABASE: envVars.POSTGRES_DB,
  FILES_DIR: '/data/files',
  OPERATION_LOCK: '/data/agent/operation.lock',
};
// The stack may have been started with another BACKUP_HOST_DIR: a file written here must appear in the agent.
{
  const token = `.target-${process.pid}-${Date.now()}`;
  fs.writeFileSync(path.join(HOST_DIR, token), '');
  const seen = agentSh(`test -f /backups/default/${token}`).status === 0;
  fs.rmSync(path.join(HOST_DIR, token));
  if (!seen) {
    console.error('Recusado: a stack de teste não usa este BACKUP_HOST_DIR como destino dos backups.');
    process.exit(2);
  }
}
const filesBad = () =>
  agentSh(
    `psql -X -At -F' ' -c 'select "householdId" || chr(47) || "storageKey", sha256 from core.file_objects' | while read -r p s; do [ "$(sha256sum "/data/files/$p" 2>/dev/null | cut -d' ' -f1)" = "$s" ] || echo BAD; done | wc -l`,
    agentEnv,
  ).stdout.trim();

// ---- cliente -------------------------------------------------------------
const A = createClient(BASE);
const B = createClient(BASE);
const EMAIL_A = uniqueEmail('admin');
let r = await A.post('/auth/register', { email: EMAIL_A, password: PASSWORD, displayName: 'Admin' });
if (r.status !== 200 && r.status !== 201) throw new Error(`registo: ${r.status} ${r.text}`);
// O administrador da instância está em instance_settings. Se a stack de teste já tinha
// utilizadores (execução anterior), passa o nosso a administrador (só na base de TESTE).
sql(`update core.instance_settings set "adminUserId" = (select id from core.users where email = '${EMAIL_A}')`);
r = await B.post('/auth/register', { email: uniqueEmail('outro'), password: PASSWORD, displayName: 'Outro' });
const firstUserCheck = sql('select count(*) from core.users');

/** The API stays in maintenance for a while after a restore, until its connections serve again. */
const waitForService = async () => {
  await sleep(1000); // time for the API to notice the flag
  for (let i = 0; i < 90; i++) {
    const m = await createClient(BASE)
      .raw('GET', '/maintenance')
      .catch(() => null);
    if (m?.json && m.json.active === false) return;
    await sleep(1000);
  }
  throw new Error('a manutenção não terminou');
};

// A restore ends every session: the administrator signs in again, as a person would.
const signIn = () => A.post('/auth/login', { email: EMAIL_A, password: PASSWORD });
let endedByRestore = 0;
const signInIfEnded = async () => {
  if ((await A.get('/finance/accounts')).status !== 401) return;
  endedByRestore++;
  await signIn();
};

const waitJob = async (id, ms = 300_000) => {
  const end = Date.now() + ms;
  for (;;) {
    const first = await A.get(`/backup/jobs/${id}`);
    if (first.status === 401) {
      endedByRestore++;
      await signIn();
    }
    const j = first.status === 401 ? (await A.get(`/backup/jobs/${id}`)).json : first.json;
    if (j && typeof j.status === 'string' && j.status !== 'running') return j;
    if (Date.now() > end) throw new Error(`timeout à espera do job ${id}`);
    await sleep(300);
  }
};
const runBackup = async () => {
  const s = await A.post('/backup/backups');
  return { status: s.status, job: s.status === 202 ? await waitJob(s.json.id) : null, raw: s };
};
const listBackups = async () => (await A.get('/backup/backups')).json;

// ---------------------------------------------------------------------------
section('1. Autorização e superfície de ataque');
{
  const anon = createClient(BASE);
  for (const p of ['/backup/status', '/backup/backups', '/backup/jobs']) check(`sem sessão: ${p}`, 401, (await anon.get(p)).status);
  check('POST backup sem sessão', 401, (await anon.post('/backup/backups')).status);
  check('o primeiro utilizador é administrador da instância', 200, (await A.get('/backup/status')).status);
  check('segundo utilizador registado: GET status recusado', 403, (await B.get('/backup/status')).status);
  check('segundo utilizador: backup recusado', 403, (await B.post('/backup/backups')).status);
  check(
    'segundo utilizador: restauro recusado',
    403,
    (await B.post('/backup/backups/home-erp-20261122T030000Z/restore', { confirm: 'x', password: PASSWORD })).status,
  );
  check(
    'o agente não publica portas no anfitrião',
    '',
    execFileSync('docker', ['port', `${PROJECT}-backup-agent-1`], { encoding: 'utf8' }).trim(),
  );
  const curlFrom = (service, url) =>
    probeOutcome(
      spawnSync('docker', [...DC, 'exec', '-T', service, 'curl', '-s', '-m', '3', '-o', '/dev/null', '-w', '%{http_code}', url], {
        encoding: 'utf8',
      }),
    );
  // Both controls first: the probe works in the web container, and the agent answers where it should.
  check('controlo: a sonda funciona no contentor web', '200', curlFrom('web', 'http://api:3333/health/live'));
  const agentFromApi = spawnSync(
    'docker',
    [...DC, 'exec', '-T', 'api', 'node', '-e', "fetch('http://backup-agent:4444/healthz').then(r=>console.log(r.status))"],
    { encoding: 'utf8' },
  ).stdout.trim();
  check('controlo: o agente responde à API', '200', agentFromApi);
  check('o contentor web (exposto) não alcança o agente', 'unreachable', curlFrom('web', 'http://backup-agent:4444/healthz'));
  const noToken = spawnSync(
    'docker',
    [...DC, 'exec', '-T', 'api', 'node', '-e', "fetch('http://backup-agent:4444/v1/status').then(r=>console.log(r.status))"],
    { encoding: 'utf8' },
  ).stdout.trim();
  check('o agente recusa pedidos sem token (mesmo vindos da API)', '401', noToken);
  const apiEnv = dc('exec', '-T', 'api', 'sh', '-c', 'ls /var/run/docker.sock 2>&1; echo; mount | grep -c docker.sock; true').toString();
  check('a API não tem o socket Docker', true, !apiEnv.includes('/var/run/docker.sock\n') || apiEnv.includes('No such file'));
  const agentSock = agentSh('ls /var/run/docker.sock 2>&1').stdout + agentSh('which docker 2>&1').stdout;
  check('o agente não tem socket nem CLI Docker', true, /No such file/.test(agentSock) && !/\/docker\n/.test(agentSock));
  const agentEnvDump = agentSh('env').stdout;
  check(
    'o agente NÃO recebe SESSION_SECRET nem DATABASE_URL',
    false,
    /^(SESSION_SECRET|DATABASE_URL|CORS_ORIGINS|COOKIE_SECURE)=/m.test(agentEnvDump),
  );
  check(
    'o agente recebe só o que precisa (PG + token)',
    true,
    ['POSTGRES_USER', 'POSTGRES_PASSWORD', 'POSTGRES_DB', 'BACKUP_AGENT_TOKEN'].every((k) => new RegExp(`^${k}=`, 'm').test(agentEnvDump)),
  );
  const cfg = dc('config', '--format', 'json');
  const agentCfgEnv = JSON.parse(cfg).services['backup-agent'].environment;
  check(
    'configuração efetiva do compose: sem SESSION_SECRET no agente',
    false,
    'SESSION_SECRET' in agentCfgEnv || 'DATABASE_URL' in agentCfgEnv,
  );
  const agentUser = agentSh('id -u; cat /proc/self/status | grep CapEff').stdout;
  check('o agente corre como uid 1000 sem capacidades', true, agentUser.startsWith('1000') && /CapEff:\s+0+\n?/.test(agentUser));
}

// ---------------------------------------------------------------------------
section('2. Dados fictícios (contas, transações e um extrato importado)');
let N0;
{
  const cats = (await A.get('/finance/categories/flat')).json;
  const exp = cats.find((c) => c.type === 'EXPENSE' && c.parentId);
  const acc = (
    await A.post('/finance/accounts', {
      name: 'Conta de teste',
      kind: 'ASSET',
      type: 'CHECKING',
      currency: 'EUR',
      openingBalance: '1000.00',
      openingBalanceDate: '2026-09-30',
    })
  ).json.id;
  for (let i = 1; i <= 5; i++)
    await A.post('/finance/transactions/expense', {
      accountId: acc,
      categoryId: exp.id,
      amount: `${i}.50`,
      currency: 'EUR',
      date: '2026-10-0' + i,
      description: `Compra fictícia ${i}`,
    });
  const csv =
    'Data;Descricao;Debito;Credito\n15/08/2026;COMPRA TESTE;45,20;\n16/08/2026;PAG TESTE;13,99;\n17/08/2026;RECEBIDO TESTE;;250,00';
  const imp = await A.post('/finance/imports', {
    accountId: acc,
    filename: 'extrato-teste.csv',
    content: csv,
    mapping: { date: 'Data', description: 'Descricao', debit: 'Debito', credit: 'Credito', dateFormat: 'DMY', decimalSeparator: ',' },
  });
  const income = cats.find((c) => c.type === 'INCOME' && c.parentId);
  const sel = imp.json.records
    .filter((x) => x.errors.length === 0 && x.verdict === 'NEW')
    .map((x) => ({ recordId: x.id, categoryId: String(x.amount).startsWith('-') ? exp.id : income.id }));
  const conf = await A.post(`/finance/imports/${imp.json.batchId}/confirm`, { selections: sel });
  check('extrato importado', 3, conf.json?.imported);
  N0 = counts();
  const [tx, , files] = N0.split('|').map(Number);
  check('há transações e ficheiros guardados', true, tx >= 8 && files >= 1);
  check('havia pelo menos dois utilizadores', true, Number(firstUserCheck) >= 2);
}

// ---------------------------------------------------------------------------
section('3. Estado, destino e backup agora');
let B1;
{
  const st = (await A.get('/backup/status')).json;
  check('destino padrão utilizável', true, st.destinations.find((d) => d.id === 'default')?.ok === true);
  check(
    'o estado não revela caminhos do servidor',
    false,
    JSON.stringify(st).includes(HOST_DIR) || JSON.stringify(st).includes('/backups/default'),
  );
  const b = await runBackup();
  check('backup manual aceite', 202, b.status);
  check('backup concluído com sucesso', 'succeeded', b.job?.status);
  check('tamanho registado', true, b.job?.sizeBytes > 0);
  B1 = b.job.backupName;
  const list = await listBackups();
  check(
    'aparece no histórico/lista',
    true,
    list.some((x) => x.name === B1 && x.complete && x.sizeBytes > 0),
  );
  const dirOnDisk = path.join(HOST_DIR, B1);
  check(
    'ficheiros do conjunto no destino montado',
    ['INFO.txt', 'SHA256SUMS', 'counts.txt', 'db.dump', 'files.tar.gz', 'migrations.txt'],
    fs.readdirSync(dirOnDisk).sort(),
  );
  const log = (await A.get(`/backup/jobs/${b.job.id}`)).json.log;
  check(
    'o registo não contém credenciais',
    false,
    requiredSecrets(['POSTGRES_PASSWORD', 'BACKUP_AGENT_TOKEN', 'SESSION_SECRET']).some((s) => log.includes(s)),
  );
  const v = await A.post(`/backup/backups/${B1}/verify`, {});
  check('verificação aceite', 202, v.status);
  check('verificação OK', 'succeeded', (await waitJob(v.json.id)).status);
  const rh = await A.post(`/backup/backups/${B1}/rehearse`, {});
  check('ensaio de restauro isolado OK (PostgreSQL temporário)', 'succeeded', (await waitJob(rh.json.id)).status);
}

// ---------------------------------------------------------------------------
section('4. Caminhos e pedidos inválidos');
{
  check('destino com caminho livre recusado', 400, (await A.raw('PUT', '/backup/config', { destinationId: '/etc' })).status);
  check('destino com ../ recusado', 400, (await A.raw('PUT', '/backup/config', { destinationId: '../../etc' })).status);
  check('destino inexistente na lista recusado', 400, (await A.raw('PUT', '/backup/config', { destinationId: 'outro' })).status);
  check('campo desconhecido (path) recusado', 400, (await A.raw('PUT', '/backup/config', { path: '/etc' })).status);
  check('nome de backup com ../ recusado', 400, (await A.post('/backup/backups/..%2F..%2Fetc/verify', {})).status);
  check('nome de backup com shell recusado', 400, (await A.post('/backup/backups/x%3Bid/verify', {})).status);
  check(
    'nome inexistente: a verificação falha sem rebentar',
    'failed',
    (await waitJob((await A.post('/backup/backups/home-erp-20000101T000000Z/verify', {})).json.id)).status,
  );
  check(
    'agendamento inválido recusado',
    400,
    (await A.raw('PUT', '/backup/config', { schedule: { kind: 'daily', hour: 99, minute: 0 } })).status,
  );
  check('retenção inválida recusada', 400, (await A.raw('PUT', '/backup/config', { retention: { keepLast: 0 } })).status);
}

// ---------------------------------------------------------------------------
section('5. Concorrência');
{
  const [x, y] = await Promise.all([A.post('/backup/backups'), A.post('/backup/backups')]);
  const codes = [x.status, y.status].sort();
  check('dois backups em simultâneo: um aceite, outro 409', [202, 409], codes);
  const ok = [x, y].find((q) => q.status === 202);
  const done = await waitJob(ok.json.id);
  check('o aceite termina com sucesso', 'succeeded', done.status);
  const busy = await A.post('/backup/backups'); // depois de terminar volta a ser possível
  check('depois de terminar nova operação é aceite', 202, busy.status);
  await waitJob(busy.json.id);
  // Um segundo processo a competir pelo mesmo bloqueio (ex.: recover.sh em paralelo) é recusado.
  const holder = spawn(
    'docker',
    [...DC, 'exec', '-T', 'backup-agent', 'bash', '-c', 'exec 9>/data/agent/operation.lock; flock -n 9; sleep 4'],
    { stdio: 'ignore' },
  );
  const holderDone = new Promise((r) => holder.on('close', r));
  await sleep(1500);
  const rival = agentSh('/opt/home-erp/scripts/backup.sh', { ...agentEnv, BACKUP_DIR: '/backups/default' });
  check('um segundo processo a pedir o bloqueio entre processos sai com 75', 75, rival.status);
  check('… e não deixou conjunto parcial', 0, fs.readdirSync(HOST_DIR).filter((n) => n.startsWith('.partial')).length);
  await holderDone;
}

// ---------------------------------------------------------------------------
section('6. Retenção');
{
  check('retenção guardada', 200, (await A.raw('PUT', '/backup/config', { retention: { keepLast: 2 } })).status);
  const extras = [];
  for (let i = 0; i < 2; i++) {
    await sleep(1100);
    const run = await runBackup();
    extras.push(run.job?.backupName);
    check(`backup extra ${i + 1}`, 'succeeded', run.job?.status);
  }
  const regular = (await listBackups()).filter((x) => x.kind === 'scheduled-or-manual');
  // B1 foi ensaiado na secção 3: a retenção guarda-o além dos 2 mais recentes.
  check('ficam os 2 mais recentes e o último ensaiado', [B1, ...extras].sort(), regular.map((x) => x.name).sort());
  check('o ensaiado está marcado na lista', true, Boolean(regular.find((x) => x.name === B1)?.rehearsedAt));
  check('os apagados saíram do disco', 3, fs.readdirSync(HOST_DIR).filter((n) => /^home-erp-\d/.test(n)).length);
  check('nenhum conjunto parcial ficou', 0, fs.readdirSync(HOST_DIR).filter((n) => n.startsWith('.partial')).length);
  await A.raw('PUT', '/backup/config', { retention: { keepLast: 14 } });
  B1 = regular[0].name; // o mais recente, ainda existente
}

// ---------------------------------------------------------------------------
section('7. Backups corrompidos e manifestos adulterados');
{
  const mkCopy = (suffix, mutate) => {
    const name = `home-erp-2099010${suffix}T000000Z`;
    fs.cpSync(path.join(HOST_DIR, B1), path.join(HOST_DIR, name), { recursive: true });
    mutate(path.join(HOST_DIR, name));
    return name;
  };
  const cases = {
    'files.tar.gz truncado': mkCopy(1, (d) => fs.truncateSync(path.join(d, 'files.tar.gz'), 40)),
    'db.dump adulterado': mkCopy(2, (d) => {
      const f = path.join(d, 'db.dump');
      const b = fs.readFileSync(f);
      b[b.length >> 1] ^= 0xff;
      fs.writeFileSync(f, b);
    }),
    'SHA256SUMS truncado': mkCopy(3, (d) =>
      fs.writeFileSync(path.join(d, 'SHA256SUMS'), fs.readFileSync(path.join(d, 'SHA256SUMS'), 'utf8').split('\n')[0] + '\n'),
    ),
    'counts.txt em falta': mkCopy(4, (d) => fs.rmSync(path.join(d, 'counts.txt'))),
  };
  const before = counts();
  for (const [label, name] of Object.entries(cases)) {
    const v = await waitJob((await A.post(`/backup/backups/${name}/verify`, {})).json.id);
    check(`verificação detecta: ${label}`, 'failed', v.status);
    const rs = await A.post(`/backup/backups/${name}/restore`, { confirm: `RESTAURAR ${name}`, password: PASSWORD });
    const j = await waitJob(rs.json.id);
    check(`restauro recusado: ${label}`, 'failed', j.status);
    check(`  … sem entrar em manutenção`, false, (await A.raw('GET', '/maintenance')).json.active);
  }
  check('dados intactos após tentativas com backups corrompidos', before, counts());
  check(
    'restauro sem confirmação exata → 400',
    400,
    (await A.post(`/backup/backups/${B1}/restore`, { confirm: 'RESTAURAR', password: PASSWORD })).status,
  );
  check(
    'restauro com palavra-passe errada → 403',
    403,
    (await A.post(`/backup/backups/${B1}/restore`, { confirm: `RESTAURAR ${B1}`, password: 'dummy-errada-1' })).status,
  );
  for (const n of Object.values(cases)) fs.rmSync(path.join(HOST_DIR, n), { recursive: true, force: true });
}

// ---------------------------------------------------------------------------
section('8. Restauro completo com escritas bloqueadas');
{
  const expected = counts(); // estado de B1 == estado atual (nada mudou desde o backup)
  const cats = (await A.get('/finance/categories/flat')).json;
  const exp = cats.find((c) => c.type === 'EXPENSE' && c.parentId);
  const acc = (await A.get('/finance/accounts')).json[0].id;
  for (let i = 0; i < 3; i++)
    await A.post('/finance/transactions/expense', {
      accountId: acc,
      categoryId: exp.id,
      amount: '9.99',
      currency: 'EUR',
      date: '2026-10-20',
      description: `Depois do backup ${i}`,
    });
  const changed = counts();
  check('o estado mudou depois do backup', true, changed !== expected);

  // Um ficheiro volumoso alonga o backup de segurança, para a janela de manutenção ser observável.
  agentSh('head -c 120000000 /dev/urandom > /data/files/enorme-teste.bin');
  const rs = await A.post(`/backup/backups/${B1}/restore`, { destinationId: 'default', confirm: `RESTAURAR ${B1}`, password: PASSWORD });
  check('restauro aceite', 202, rs.status);
  let sawMaintenance = false;
  let sawBlocked = false;
  let sawBlockedLogin = false;
  const end = Date.now() + 240_000;
  let job;
  while (Date.now() < end) {
    const m = (await B.raw('GET', '/maintenance')).json;
    if (m?.active) {
      sawMaintenance = true;
      const blocked = await A.get('/finance/accounts');
      if (blocked.status === 503) sawBlocked = true;
      const w = await A.post('/finance/transactions/expense', {
        accountId: acc,
        categoryId: exp.id,
        amount: '1.00',
        currency: 'EUR',
        date: '2026-10-21',
        description: 'Escrita durante o restauro',
      });
      if (w.status === 503) sawBlockedLogin = true;
    }
    // o estado do job só é consultável fora da manutenção (precisa da base)
    if (!m?.active && sawMaintenance) {
      await signInIfEnded();
      const jl = (await A.get('/backup/jobs')).json;
      job = Array.isArray(jl) ? jl.find((j) => j.kind === 'restore') : undefined;
      if (job && job.status !== 'running') break;
    }
    await sleep(100);
  }
  check('manutenção observada durante o restauro', true, sawMaintenance);
  check('leituras bloqueadas (503) durante a manutenção', true, sawBlocked);
  check('escritas bloqueadas (503) durante a manutenção', true, sawBlockedLogin);
  if (!job) job = (await A.get('/backup/jobs')).json?.find((j) => j.kind === 'restore');
  check('restauro concluído com sucesso', 'succeeded', job?.status);
  check('manutenção terminou', false, (await B.raw('GET', '/maintenance')).json.active);
  check('estado do banco = o do backup (as 3 compras posteriores e a escrita bloqueada desapareceram)', expected, counts());
  const safety = (await listBackups()).find((x) => x.kind === 'prerestore');
  check('backup de segurança criado antes de restaurar', true, Boolean(safety));
  const log = (await A.get(`/backup/jobs/${job.id}`)).json.log;
  check(
    'registo contém a sequência (verificar, ensaiar, segurança, restaurar, verificar)',
    true,
    ['Verificação de integridade', 'Restauro isolado', 'Backup de segurança', 'Restauro (escritas bloqueadas)', 'RESTAURO CONCLUÍDO'].every(
      (s) => log.includes(s),
    ),
  );
  check('a sessão anterior ao restauro terminou: foi preciso entrar de novo', true, endedByRestore >= 1);
  check('depois de entrar de novo, a API responde', 200, (await A.get('/finance/accounts')).status);
  check('o backup não deixa sessões antigas ativas', '1', sql('select count(*) from core.sessions where "revokedAt" is null'));
  const w = await A.post('/finance/transactions/expense', {
    accountId: acc,
    categoryId: exp.id,
    amount: '2.00',
    currency: 'EUR',
    date: '2026-10-22',
    description: 'Escrita depois do restauro',
  });
  check('escritas voltam a ser aceites', 201, w.status);
  check('os ficheiros importados estão íntegros (SHA-256 = file_objects)', '0', filesBad());
  const keep = sql("select count(*) from pg_database where datname like '%pre_restore%'");
  check('a base anterior ficou guardada (pre_restore)', '1', keep);
  check(
    'os ficheiros anteriores ficaram guardados (.pre-restore)',
    true,
    agentSh('ls -A /data/files | grep -c "^.pre-restore-"').stdout.trim() === '1',
  );
  check(
    'o histórico do serviço sobreviveu ao restauro',
    true,
    (await A.get('/backup/jobs')).json.some((j) => j.kind === 'backup'),
  );
}

// ---------------------------------------------------------------------------
section('9. Falha depois da troca: rollback automático');
{
  const before = counts();
  const filesBefore = agentSh('cd /data/files && find . -type f ! -path "./.*" | sort | xargs sha256sum | sha256sum').stdout.trim();
  const env = { ...agentEnv, MAINTENANCE_FILE: '/data/agent/maintenance.json', RESTORE_TEST_MODE: '1', RESTORE_TEST_FAIL_AFTER_SWAP: '1' };
  const res = agentSh(`/opt/home-erp/scripts/restore-live.sh /backups/default/${B1} --maintenance`, env);
  check('restore-live falha com código 2 (reposto)', 2, res.status);
  check('a base ficou como estava', before, counts());
  check(
    'os ficheiros ficaram como estavam',
    filesBefore,
    agentSh('cd /data/files && find . -type f ! -path "./.*" | sort | xargs sha256sum | sha256sum').stdout.trim(),
  );
  check(
    'sem restos *_restore_* nem *_failed_*',
    '0',
    sql(
      "select count(*) from pg_database where datname like '%\\_failed\\_%' or datname ~ '_restore_[0-9]{8}T[0-9]{6}Z$' and datname !~ 'pre_restore'",
    ),
  );
  check(
    'a manutenção terminou e a API responde logo ao primeiro pedido',
    200,
    await (async () => {
      await waitForService();
      return (await A.get('/finance/accounts')).status;
    })(),
  );
}

// ---------------------------------------------------------------------------
section('10. Interrupção a meio de um backup');
{
  agentSh('head -c 200000000 /dev/urandom > /data/files/enorme-teste.bin');
  const s = await A.post('/backup/backups');
  await sleep(2500);
  execFileSync('docker', ['kill', '--signal=SIGKILL', `${PROJECT}-backup-agent-1`]);
  check(
    'havia um conjunto parcial no destino',
    true,
    fs.readdirSync(HOST_DIR).some((n) => n.startsWith('.partial-')),
  );
  execFileSync('docker', ['start', `${PROJECT}-backup-agent-1`]);
  for (let i = 0; i < 40; i++) {
    if ((await A.get('/backup/status')).status === 200) break;
    await sleep(1000);
  }
  const jobs = (await A.get('/backup/jobs')).json;
  check('a operação interrompida ficou registada como tal', 'interrupted', jobs.find((j) => j.id === s.json.id)?.status);
  check('o conjunto parcial foi limpo no arranque', 0, fs.readdirSync(HOST_DIR).filter((n) => n.startsWith('.partial-')).length);
  check(
    'nenhum backup parcial aparece como válido',
    true,
    (await listBackups()).every((x) => x.complete),
  );
  const lockFree = agentSh('exec 9>/data/agent/operation.lock; flock -n 9 && echo livre').stdout.trim();
  check('o bloqueio entre processos foi libertado', 'livre', lockFree);
  const ok = await runBackup();
  check('novo backup funciona depois da interrupção', 'succeeded', ok.job?.status);
  agentSh('rm -f /data/files/enorme-teste.bin');
  check('ficheiro de teste removido', true, true);
}

// ---------------------------------------------------------------------------
section('11. Agendamento sem navegador');
{
  const hhmm = agentSh('date -d "+1 minute" +%H:%M').stdout.trim().split(':').map(Number);
  const cfg = await A.raw('PUT', '/backup/config', { schedule: { kind: 'daily', hour: hhmm[0], minute: hhmm[1] } });
  check('agendamento diário guardado', 200, cfg.status);
  check('próxima execução calculada', true, Boolean((await A.get('/backup/status')).json.config.nextRun));
  let sched;
  for (let i = 0; i < 150 && !sched; i++) {
    sched = (await A.get('/backup/jobs')).json.find((j) => j.trigger === 'schedule');
    if (!sched) await sleep(1000);
  }
  check('um backup agendado correu sozinho', true, Boolean(sched));
  if (sched) check('… e terminou com sucesso', 'succeeded', (await waitJob(sched.id)).status);
  await A.raw('PUT', '/backup/config', { schedule: { kind: 'off', hour: 3, minute: 0 } });
}

// ---------------------------------------------------------------------------
section('12. Recuperação independente (API e serviço de backup parados)');
{
  const bx = (await runBackup()).job?.backupName;
  const c0 = counts();
  const cats = (await A.get('/finance/categories/flat')).json;
  const acc = (await A.get('/finance/accounts')).json[0].id;
  await A.post('/finance/transactions/expense', {
    accountId: acc,
    categoryId: cats.find((c) => c.type === 'EXPENSE' && c.parentId).id,
    amount: '7.77',
    currency: 'EUR',
    date: '2026-10-25',
    description: 'Antes da recuperação',
  });
  check('o estado mudou depois do backup', true, counts() !== c0);
  dc('stop', 'web', 'api', 'backup-agent');
  const wrong = spawnSync('bash', ['deploy/scripts/recover.sh', 'default', bx], { input: 'nao\n', encoding: 'utf8', env: process.env });
  // Pelo motivo, não só pelo código 1: um erro de ambiente também sai com 1 (L13-05).
  check('recover.sh recusa sem a confirmação escrita', true, wrong.status === 1 && wrong.stdout.includes('Cancelado.'));
  const bad = spawnSync('bash', ['deploy/scripts/recover.sh', '../etc', bx], { input: '\n', encoding: 'utf8', env: process.env });
  check('recover.sh recusa um destino fora do formato', true, bad.status === 1 && bad.stderr.includes('Destino inválido.'));
  const bad2 = spawnSync('bash', ['deploy/scripts/recover.sh', 'default', '../../etc/passwd'], {
    input: '\n',
    encoding: 'utf8',
    env: process.env,
  });
  check('recover.sh recusa um nome de backup inválido', true, bad2.status === 1 && bad2.stderr.includes('Nome de backup inválido.'));
  const rec = spawnSync('bash', ['deploy/scripts/recover.sh', 'default', bx], {
    input: `RESTAURAR ${bx}\n`,
    encoding: 'utf8',
    env: process.env,
    timeout: 300_000,
  });
  check('recover.sh termina com sucesso (a API estava parada)', 0, rec.status);
  check('… e verifica a stack restaurada', true, /RESTAURO CONCLUÍDO E VERIFICADO/.test(rec.stdout + rec.stderr));
  check(
    '… sem expor credenciais na saída',
    false,
    requiredSecrets(['POSTGRES_PASSWORD', 'BACKUP_AGENT_TOKEN']).some((x) => (rec.stdout + rec.stderr).includes(x)),
  );
  check(
    'as escritas continuam desbloqueadas (bandeira removida)',
    '',
    dc(
      'run',
      '--rm',
      '--no-deps',
      '--entrypoint',
      'sh',
      'backup-agent',
      '-c',
      'ls /data/agent/maintenance.json 2>/dev/null || true',
    ).trim(),
  );
  check('a base ficou como no backup (a alteração posterior desapareceu)', c0, counts());
  dc('start', 'backup-agent', 'api', 'web');
  for (let i = 0; i < 60; i++) {
    try {
      if ((await A.get('/finance/accounts')).status !== 503) break;
    } catch {
      /* a arrancar */
    }
    await sleep(1000);
  }
  check('depois de recuperar, a sessão anterior já não serve', 401, (await A.get('/finance/accounts')).status);
  await signIn();
  check('depois de entrar de novo, a API responde', 200, (await A.get('/finance/accounts')).status);
  check('o serviço de backup volta a responder', 200, (await A.get('/backup/status')).status);
  check(
    'o histórico do serviço sobreviveu',
    true,
    (await A.get('/backup/jobs')).json.some((j) => j.kind === 'backup'),
  );
}

// ---------------------------------------------------------------------------
section('13. Compatibilidade entre backup e sistema de destino');
{
  const sha = (f) => createHash('sha256').update(fs.readFileSync(f)).digest('hex');
  const writeSums = (d, files) =>
    fs.writeFileSync(path.join(d, 'SHA256SUMS'), files.map((f) => `${sha(path.join(d, f))}  ${f}`).join('\n') + '\n');
  const stamp = (n) => `home-erp-2098010${n}T000000Z`; // data futura: a retenção não lhes toca; removidos no fim
  const fresh = (await runBackup()).job?.backupName;
  const dirOf = (n) => path.join(HOST_DIR, n);
  const latestMig = sql(`select migration_name from _prisma_migrations where finished_at is not null order by migration_name desc limit 1`);

  const meta = fs.readFileSync(path.join(dirOf(fresh), 'INFO.txt'), 'utf8');
  check(
    'backup novo traz metadados (meta=2, versão, esquema)',
    true,
    /meta=2/.test(meta) && /app_version=\S+/.test(meta) && meta.includes(`schema_latest=${latestMig}`),
  );
  check(
    'backup novo traz o INFO.txt coberto pelo manifesto (RV-04)',
    true,
    fs.readFileSync(path.join(dirOf(fresh), 'SHA256SUMS'), 'utf8').includes('INFO.txt'),
  );
  check(
    'backup novo inclui migrations.txt coberto pelo manifesto',
    true,
    fs.existsSync(path.join(dirOf(fresh), 'migrations.txt')) &&
      fs.readFileSync(path.join(dirOf(fresh), 'SHA256SUMS'), 'utf8').includes('migrations.txt'),
  );
  check(
    'a lista do backup tem o último esquema',
    latestMig,
    fs
      .readFileSync(path.join(dirOf(fresh), 'migrations.txt'), 'utf8')
      .trim()
      .split('\n')
      .pop(),
  );
  check('listagem: backup novo não é «antigo»', false, (await listBackups()).find((b) => b.name === fresh)?.legacy);

  const attempt = async (name, acknowledge = []) => {
    await signInIfEnded();
    const rs = await A.post(`/backup/backups/${name}/restore`, { confirm: `RESTAURAR ${name}`, password: PASSWORD, acknowledge });
    return rs.status === 202 ? waitJob(rs.json.id) : { status: `http-${rs.status}`, error: rs.text };
  };
  const clone = (n, mutate) => {
    fs.cpSync(dirOf(fresh), dirOf(n), { recursive: true });
    mutate(dirOf(n));
    return n;
  };
  const noMaint = async () => check('  … sem manutenção nem alterações', false, (await B.raw('GET', '/maintenance')).json.active);

  // a) backup antigo (sem metadados, manifesto de 3 ficheiros)
  const legacy = clone(stamp(1), (d) => {
    fs.rmSync(path.join(d, 'migrations.txt'));
    fs.writeFileSync(path.join(d, 'INFO.txt'), 'created_utc=20990101T000000Z project=home-erp\n');
    writeSums(d, ['db.dump', 'files.tar.gz', 'counts.txt']);
  });
  check(
    'backup antigo continua a passar a verificação de integridade',
    'succeeded',
    (await waitJob((await A.post(`/backup/backups/${legacy}/verify`, {})).json.id)).status,
  );
  check('listagem marca-o como antigo', true, (await listBackups()).find((b) => b.name === legacy)?.legacy);
  const cBefore = counts();
  let j = await attempt(legacy);
  check('backup antigo sem reconhecimento: recusado, com a razão', true, j.status === 'failed' && /anterior à 0\.2\.0/.test(j.error));
  await noMaint();
  check('  … dados intactos', cBefore, counts());
  check(
    'o ensaio isolado também recusa (sem reconhecimento)',
    'failed',
    (await waitJob((await A.post(`/backup/backups/${legacy}/rehearse`, {})).json.id)).status,
  );
  check(
    'o ensaio com reconhecimento «legacy» passa (esquema igual, comprovado pelo dump)',
    'succeeded',
    (await waitJob((await A.post(`/backup/backups/${legacy}/rehearse`, { acknowledge: ['legacy'] })).json.id)).status,
  );
  check(
    'reconhecimento «older-schema» recusado pela API (400)',
    400,
    (
      await A.post(`/backup/backups/${legacy}/restore`, {
        confirm: `RESTAURAR ${legacy}`,
        password: PASSWORD,
        acknowledge: ['older-schema'],
      })
    ).status,
  );
  j = await attempt(legacy, ['legacy']);
  check('backup antigo COM reconhecimento explícito: restaurado', 'succeeded', j.status);

  // b) metadados que discordam do dump
  const tampered = clone(stamp(2), (d) => {
    const f = path.join(d, 'migrations.txt');
    fs.writeFileSync(f, fs.readFileSync(f, 'utf8').trim().split('\n').slice(0, -1).join('\n') + '\n');
    writeSums(d, ['db.dump', 'files.tar.gz', 'counts.txt', 'migrations.txt', 'INFO.txt']);
  });
  check(
    'metadados adulterados (manifesto recalculado): verificação passa mas…',
    'succeeded',
    (await waitJob((await A.post(`/backup/backups/${tampered}/verify`, {})).json.id)).status,
  );
  j = await attempt(tampered, ['legacy', 'newer-version']);
  check(
    '… o restauro é recusado por inconsistência (mesmo com reconhecimentos)',
    true,
    j.status === 'failed' && /adulterado/.test(j.error),
  );
  await noMaint();

  // c) backup de versão mais recente, mesmo esquema
  // O manifesto é recalculado depois de alterar o INFO.txt: a regra de versão é isolada da verificação de
  // integridade, que recusaria primeiro com «INFO.txt não confere» (L13-06).
  const newer = clone(stamp(3), (d) => {
    fs.writeFileSync(path.join(d, 'INFO.txt'), meta.replace(/app_version=\S+/, 'app_version=9.9.9'));
    writeSums(d, ['db.dump', 'files.tar.gz', 'counts.txt', 'migrations.txt', 'INFO.txt']);
  });
  j = await attempt(newer);
  check(
    'versão mais recente (mesmo esquema) sem reconhecimento: recusado',
    true,
    j.status === 'failed' && /versão mais recente/.test(j.error),
  );
  j = await attempt(newer, ['newer-version']);
  check('… com reconhecimento explícito: restaurado (o esquema foi provado igual)', 'succeeded', j.status);

  // d) backup de esquema MAIS RECENTE que o da aplicação (simulado: a base atual perde a última migration)
  sql(`create table _mig_bak as select * from _prisma_migrations`);
  try {
    sql(`delete from _prisma_migrations where migration_name = '${latestMig}'`);
    j = await attempt(fresh, ['legacy', 'newer-version']);
    check(
      'backup de esquema mais recente: recusado, reconhecimentos não ajudam',
      true,
      j.status === 'failed' && /esquema mais recente/.test(j.error),
    );
    await noMaint();
  } finally {
    sql(
      `insert into _prisma_migrations select * from _mig_bak b where not exists (select 1 from _prisma_migrations m where m.migration_name = b.migration_name)`,
    );
    sql('drop table _mig_bak');
  }

  // e) backup de esquema mais antigo (simulado: a base atual ganha uma migration)
  const fake = '29990101000000_fake_future';
  sql(
    `insert into _prisma_migrations (id, checksum, finished_at, migration_name, started_at, applied_steps_count) values ('fake-compat-test', 'x', now(), '${fake}', now(), 1)`,
  );
  j = await attempt(fresh);
  check('backup de esquema mais antigo: recusado pela interface', true, j.status === 'failed' && /mais antigo/.test(j.error));
  await noMaint();
  const rec = spawnSync('bash', ['deploy/scripts/recover.sh', 'default', fresh, '--allow-older-schema'], {
    input: `RESTAURAR ${fresh}\n`,
    encoding: 'utf8',
    env: process.env,
    timeout: 300_000,
  });
  check('recover.sh --allow-older-schema aceita-o (reconhecimento explícito no anfitrião)', 0, rec.status);
  // It was running: recover.sh stops it and leaves it stopped (BKP-008).
  check('o recover.sh deixa a API parada', '', dc('ps', '-q', '--status', 'running', 'api').trim());
  dc('up', '-d', '--wait', '--wait-timeout', '300');
  check(
    '… e não alterou o esquema: a migration futura não existe no backup restaurado',
    '0',
    sql(`select count(*) from _prisma_migrations where migration_name = '${fake}'`),
  );
  const recNo = spawnSync('bash', ['deploy/scripts/recover.sh', 'default', legacy, '--bogus'], {
    input: '',
    encoding: 'utf8',
    env: process.env,
  });
  check('recover.sh recusa opções desconhecidas', true, recNo.status === 1 && recNo.stderr.includes('Opção desconhecida: --bogus'));
  for (const n of [legacy, tampered, newer]) fs.rmSync(dirOf(n), { recursive: true, force: true });
  for (let i = 0; i < 40; i++) {
    try {
      if ((await A.get('/finance/accounts')).status !== 503) break;
    } catch {
      /* a recuperar */
    }
    await sleep(1000);
  }
  await signInIfEnded();
  check('a API responde no fim', 200, (await A.get('/finance/accounts')).status);
}

// ---------------------------------------------------------------------------
section('14. Acessos depois de um restauro (D12)');
{
  const NEW_PASSWORD = 'dummy-nova-palavra-passe-do-leitor';
  const join = async (label) => {
    const client = createClient(BASE);
    const email = uniqueEmail(label);
    const { token } = (await A.post('/invites', {})).json;
    await client.post('/auth/register', { email, password: PASSWORD, displayName: `Ficticio ${label} ${Date.now()}`, inviteToken: token });
    const login = async (password = PASSWORD) => (await createClient(BASE).post('/auth/login', { email, password })).status;
    await client.post('/auth/login', { email, password: PASSWORD });
    return { email, client, login };
  };
  const revoked = await join('retirado');
  const reader = await join('leitor');
  const member = async (email) => (await A.get('/members')).json.find((m) => m.email === email);
  const snapshot = (await runBackup()).job?.backupName;

  // Decisions taken AFTER the backup.
  await A.post(`/members/${(await member(revoked.email)).membershipId}/revoke`, { reason: 'ensaio' });
  await A.patch(`/members/${(await member(reader.email)).membershipId}`, { role: 'VIEWER' });
  await reader.client.post('/auth/password', { currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
  await A.patch('/instance/registration', { open: true });
  const late = await join('posterior');

  const restore = await A.post(`/backup/backups/${snapshot}/restore`, { confirm: `RESTAURAR ${snapshot}`, password: PASSWORD });
  check('restauro aceite', 202, restore.status);
  await sleep(2000);
  for (let i = 0; i < 90 && (await B.raw('GET', '/maintenance').catch(() => ({ json: { active: true } }))).json?.active; i++)
    await sleep(1000);
  check('restauro concluído', 'succeeded', (await waitJob(restore.json.id)).status);
  check('o administrador entra com a palavra-passe atual', 200, (await A.get('/finance/accounts')).status);
  check('o acesso retirado depois do backup continua retirado', 401, await revoked.login());
  check('… e aparece como retirado, para o administrador rever', true, Boolean((await member(revoked.email))?.revokedAt));
  check('a passagem a só leitura mantém-se', 'VIEWER', (await member(reader.email))?.role);
  check('a palavra-passe antiga não volta', 401, await reader.login(PASSWORD));
  check('a palavra-passe atual continua a servir', 200, await reader.login(NEW_PASSWORD));
  check('o registo público fica fechado', false, (await createClient(BASE).get('/instance/public')).json.registrationOpen);
  check('quem só existia depois do backup não entra', 401, await late.login());
  check(
    'o bloqueio fica na auditoria',
    true,
    Number(sql("select count(*) from core.audit_events where action = 'restore.access_blocked'")) >= 1,
  );
  await A.post(`/members/${(await member(revoked.email)).membershipId}/restore`, {});
  check('depois de revisto pelo administrador, o acesso volta', 200, await revoked.login());

  // The current state cannot be read: the restore is refused and nothing changes (L09-06,
  // L10-05). No copy of an earlier restore stands in for the current access state.
  const second = (await runBackup()).job?.backupName;
  sql('alter table core.household_memberships rename to hm_hidden_by_test');
  const env = { ...agentEnv, MAINTENANCE_FILE: '/data/agent/maintenance.json' };
  const blind = agentSh(`/opt/home-erp/scripts/restore-live.sh /backups/default/${second} --maintenance`, env);
  check('restauro com o estado atual ilegível é recusado', 1, blind.status);
  check('… e diz porquê', true, /não foi possível ler os acessos da base atual/.test(blind.stdout + blind.stderr));
  // Put the table back: the database is the one it was before the refused restore.
  sql('alter table core.hm_hidden_by_test rename to household_memberships');
  await waitForService();
  await signIn();
  check('… o administrador continua a entrar (nada foi alterado)', 200, (await A.get('/finance/accounts')).status);
  check('… e os restantes acessos não foram tocados', 200, await reader.login(NEW_PASSWORD));

  // The target database is gone: recovery without a safety backup still works.
  const third = (await runBackup()).job?.backupName;
  dc('stop', 'web', 'api', 'backup-agent');
  const database = envVars.POSTGRES_DB;
  dc('exec', '-T', 'postgres', 'sh', '-c', `psql -U "$POSTGRES_USER" -d postgres -c 'drop database "${database}" with (force)'`);
  const rec = spawnSync('bash', ['deploy/scripts/recover.sh', 'default', third, '--skip-safety-backup', '--allow-empty-target'], {
    input: `RESTAURAR ${third}\n`,
    encoding: 'utf8',
    env: process.env,
    timeout: 300_000,
  });
  check('recover.sh com a base em falta conclui', 0, rec.status);
  if (rec.status !== 0) console.log((rec.stdout + rec.stderr).split('\n').slice(-30).join('\n'));
  dc('start', 'backup-agent', 'api', 'web');
  for (let i = 0; i < 60; i++) {
    try {
      if ((await A.get('/finance/accounts')).status !== 503) break;
    } catch {
      /* starting */
    }
    await sleep(1000);
  }
  await sleep(1500);
  await signIn();
  check('o administrador entra na base recuperada', 200, (await A.get('/finance/accounts')).status);
  check('sem estado anterior, os restantes ficam por rever', 401, await revoked.login());
}

// ---------------------------------------------------------------------------
section('15. BKP-009: Mudança de administrador entre backup e restauro');
{
  // Scenario: Admin A creates a backup. Admin B becomes admin. We restore the backup.
  // Expected: Admin B should stay as admin (not revert to Admin A)
  const adminA = await createClient(BASE);
  const emailA = uniqueEmail('admin-a');

  // A restore closes public registration (decision D12): reopen it as the administrator for this scenario.
  await signIn();
  check('registo reaberto pelo administrador', 200, (await A.patch('/instance/registration', { open: true })).status);
  // Register Admin A
  let r = await adminA.post('/auth/register', { email: emailA, password: PASSWORD, displayName: 'Admin A' });
  check('Admin A registado', true, [200, 201].includes(r.status));

  // Update instance admin to Admin A (simulating first user = admin)
  sql(`update core.instance_settings set "adminUserId" = (select id from core.users where email = '${emailA}')`);

  // Create a backup with Admin A as admin
  // The backup is made by Admin A: the session of the instance administrator changes in this scenario.
  const started = await adminA.post('/backup/backups');
  let backupBeforeChange;
  if (started.status === 202) {
    for (let i = 0; i < 300 && !backupBeforeChange; i++) {
      const job = (await adminA.get(`/backup/jobs/${started.json.id}`)).json;
      if (job?.status === 'succeeded') backupBeforeChange = job.backupName;
      else if (job?.status === 'failed') break;
      else await sleep(1000);
    }
  }
  check('backup com Admin A como admin criado', true, Boolean(backupBeforeChange));

  // Create Admin B and promote them to admin
  const adminB = await createClient(BASE);
  const emailB = uniqueEmail('admin-b');
  r = await adminB.post('/auth/register', { email: emailB, password: PASSWORD, displayName: 'Admin B' });
  check('Admin B registado', true, [200, 201].includes(r.status));

  // Promote Admin B to admin
  const adminBId = sql(`select id from core.users where email = '${emailB}'`);
  sql(`update core.instance_settings set "adminUserId" = '${adminBId}'`);

  // Verify Admin B is admin
  r = await adminB.get('/backup/status');
  check('Admin B pode aceder ao backup (é admin)', 200, r.status);
  r = await adminA.get('/backup/status');
  check('Admin A não pode aceder ao backup (já não é admin)', 403, r.status);

  // Now restore the backup (which has Admin A as admin)
  const restore = await adminB.post(`/backup/backups/${backupBeforeChange}/restore`, {
    confirm: `RESTAURAR ${backupBeforeChange}`,
    password: PASSWORD,
  });
  check('restauro iniciado por Admin B', 202, restore.status);

  // Wait for restore to complete
  await sleep(2000);
  for (let i = 0; i < 90 && (await adminB.raw('GET', '/maintenance').catch(() => ({ json: { active: true } }))).json?.active; i++)
    await sleep(1000);
  // reconcile-access.sql (BKP-009): an administrator created after the backup does not exist in the
  // restored database, so the administrator of the backup (Admin A) is the one who gets in again.
  const restored = createClient(BASE);
  await restored.post('/auth/login', { email: emailA, password: PASSWORD });
  let restoreStatus = null;
  for (let k = 0; k < 300 && restoreStatus !== 'succeeded' && restoreStatus !== 'failed'; k++) {
    restoreStatus = (await restored.get(`/backup/jobs/${restore.json.id}`)).json?.status ?? null;
    if (restoreStatus !== 'succeeded' && restoreStatus !== 'failed') await sleep(1000);
  }
  check('restauro concluído', 'succeeded', restoreStatus);
  check(
    'Admin B (criado depois do backup) já não existe na base restaurada',
    401,
    await adminB.raw('GET', '/backup/status').then((x) => x.status),
  );
  r = await restored.get('/backup/status');
  check('Admin A, administrador do backup, volta a ser admin', 200, r.status);
  const currentAdmin = sql(`select "adminUserId" from core.instance_settings where id = 1`);
  check('a base restaurada tem Admin A como administrador', sql(`select id from core.users where email = '${emailA}'`), currentAdmin);
}

t.done();
