#!/usr/bin/env node
// A restore takes its safety backup only when nothing else can still be written
// (QA-001 BKP-008). Runs against an ISOLATED, disposable Docker stack (project
// `home-erp-testq8*`, synthetic data) that is already up. It restores and
// replaces databases: never against a real installation.
//
//   COMPOSE_PROJECT_NAME=home-erp-testq8 ENV_FILE=... BACKUP_AGENT_ENV_FILE=... \
//   HOME_ERP_IMAGE=... HOME_ERP_VERSION=... WEB_PORT=18097 BACKUP_HOST_DIR=... \
//   node scripts/test-restore-quiescence.mjs
//
// The oracle is its own: every write the API acknowledged with 201 must be in the
// safety backup AND in the database the restore set aside. A write is made slow
// on purpose by holding a table lock, which a dump can still read past.
// The agent env file should set MAINTENANCE_DRAIN_TIMEOUT_MS=15000.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createClient, createChecker, uniqueEmail, PASSWORD } from './lib/client.mjs';

const { COMPOSE_PROJECT_NAME: PROJECT, BACKUP_HOST_DIR: HOST_DIR, ENV_FILE, WEB_PORT = '18097' } = process.env;
if (!/^home-erp-testq8[a-z0-9]*$/.test(PROJECT ?? '') || !HOST_DIR || !ENV_FILE) {
  console.error('Recusado: exige COMPOSE_PROJECT_NAME=home-erp-testq8*, BACKUP_HOST_DIR e ENV_FILE.');
  process.exit(2);
}
const BASE = `http://127.0.0.1:${WEB_PORT}`;
const DRAIN_MS = 15_000;
const { section, check, done } = createChecker('escritas durante um restauro (stack descartável)');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const DC = ['compose', '-p', PROJECT, '-f', 'deploy/compose.prod.yaml'];
const dc = (...args) => execFileSync('docker', [...DC, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const PSQL = 'psql -U "$POSTGRES_USER" -X -q -At -v ON_ERROR_STOP=1';
function sql(query, db) {
  const r = spawnSync('docker', [...DC, 'exec', '-T', 'postgres', 'sh', '-c', `${PSQL} -d "${db ?? '$POSTGRES_DB'}"`], {
    input: query,
    encoding: 'utf8',
  });
  if (r.status !== 0) throw new Error(`sql: ${r.stderr}`);
  return r.stdout.trim();
}

const databases = () =>
  sql("select datname from pg_database where datname ~ '_pre_restore_' order by 1", 'postgres').split('\n').filter(Boolean);
const safetySets = () =>
  fs
    .readdirSync(HOST_DIR)
    .filter((n) => n.startsWith('home-erp-prerestore-'))
    .sort();
const titles = (db) => new Set(sql('select title from finance.calendar_events', db).split('\n').filter(Boolean));
const rates = (db) => new Set(sql('select source from finance.reporting_rates', db).split('\n').filter(Boolean));

/** What `read` finds inside the dump of a backup set, restored into a scratch database. */
function inBackup(name, read) {
  sql('drop database if exists q8_scratch with (force)', 'postgres');
  sql('create database q8_scratch', 'postgres');
  const dump = fs.readFileSync(path.join(HOST_DIR, name, 'db.dump'));
  const r = spawnSync(
    'docker',
    [...DC, 'exec', '-T', 'postgres', 'sh', '-c', 'pg_restore -U "$POSTGRES_USER" -d q8_scratch --no-owner --exit-on-error'],
    { input: dump, maxBuffer: 1 << 28 },
  );
  if (r.status !== 0) throw new Error(`pg_restore: ${r.stderr}`);
  const found = read('q8_scratch');
  sql('drop database q8_scratch with (force)', 'postgres');
  return found;
}

/** The agent, asked directly: it still answers while the API is down. */
function agentJob(id) {
  const code = `fetch('http://127.0.0.1:4444/v1/jobs/${id}',{headers:{Authorization:'Bearer '+process.env.BACKUP_AGENT_TOKEN}}).then(r=>r.text()).then(t=>console.log(t))`;
  return JSON.parse(dc('exec', '-T', 'backup-agent', 'node', '-e', code));
}
const flagOn = () => spawnSync('docker', [...DC, 'exec', '-T', 'backup-agent', 'test', '-f', '/data/agent/maintenance.json']).status === 0;

async function waitJob(id, until, ms = 180_000) {
  const end = Date.now() + ms;
  for (;;) {
    const job = agentJob(id);
    if (until(job)) return job;
    if (Date.now() > end)
      throw new Error(`o trabalho ${id} não chegou ao estado esperado: ${JSON.stringify({ status: job.status, phase: job.phase })}`);
    await sleep(500);
  }
}
const finished = (job) => job.status !== 'running';
const waiting = (job) => job.phase === 'A aguardar o fim das escritas' || finished(job);

async function serviceBack() {
  for (let i = 0; i < 120; i++) {
    const m = await createClient(BASE)
      .raw('GET', '/maintenance')
      .catch(() => null);
    if (m?.json && m.json.active === false) return;
    await sleep(1000);
  }
  throw new Error('a API não voltou');
}

const EMAIL = uniqueEmail('q8');
async function signIn() {
  const client = createClient(BASE);
  const r = await client.post('/auth/login', { email: EMAIL, password: PASSWORD });
  if (r.status >= 300) throw new Error(`login: ${r.status} ${r.text}`);
  return client;
}
const writeEvent = (client, title) => client.post('/finance/calendar/events', { title, startDate: '2027-03-01' });
// A single statement, outside any interactive transaction: held in the database it
// waits for as long as it takes (an interactive one expires after 5 s).
const writeRate = (client, source) =>
  client.post('/finance/exchange-rates', { fromCurrency: 'EUR', toCurrency: 'BRL', rate: '6.10', referenceDate: '2027-03-01', source });

/** Holds a lock that stops inserts into finance.reporting_rates but not reads. */
function holdWrites() {
  const child = spawn('docker', [...DC, 'exec', '-T', 'postgres', 'sh', '-c', `${PSQL} -d "$POSTGRES_DB"`], {
    stdio: ['pipe', 'ignore', 'ignore'],
  });
  child.stdin.end(
    "set application_name = 'q8-lock';\nbegin;\nlock table finance.reporting_rates in exclusive mode;\nselect pg_sleep(600);\ncommit;\n",
  );
  return {
    async held() {
      for (let i = 0; i < 100; i++) {
        if (
          sql(
            "select count(*) from pg_locks l join pg_stat_activity a using (pid) where a.application_name = 'q8-lock' and l.mode = 'ExclusiveLock' and l.relation = 'finance.reporting_rates'::regclass and l.granted",
          ) === '1'
        )
          return;
        await sleep(100);
      }
      throw new Error('o bloqueio de teste não foi obtido');
    },
    release() {
      sql("select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'q8-lock'", 'postgres');
    },
  };
}

/** A write admitted by the API and then left waiting in the database. */
async function slowWrite(client, title) {
  const lock = holdWrites();
  await lock.held();
  const response = writeRate(client, title).then(
    (r) => r.status,
    () => 0,
  );
  for (let i = 0; i < 100; i++) {
    if (sql("select count(*) from pg_stat_activity where wait_event_type = 'Lock' and datname = current_database()") !== '0')
      return { lock, response };
    await sleep(100);
  }
  lock.release();
  throw new Error('a escrita lenta não ficou à espera');
}

const startRestore = async (client, backup) => {
  const r = await client.post(`/backup/backups/${backup}/restore`, { confirm: `RESTAURAR ${backup}`, password: PASSWORD, acknowledge: [] });
  if (r.status !== 202) throw new Error(`restauro recusado: ${r.status} ${r.text}`);
  return r.json.id;
};

/** Writes without pause until refused for good; returns the titles acknowledged. */
function writers(client, prefix, count = 6) {
  let stop = false;
  let n = 0;
  const acknowledged = [];
  const loops = Array.from({ length: count }, async () => {
    while (!stop) {
      const title = `${prefix}-${++n}`;
      const r = await writeEvent(client, title).catch(() => ({ status: 0 }));
      if (r.status === 201) acknowledged.push(title);
      else await sleep(50);
    }
  });
  return {
    acknowledged,
    async stop() {
      stop = true;
      await Promise.all(loops);
    },
  };
}

const lost = (acknowledged, present) => acknowledged.filter((t) => !present.has(t));

// ---------------------------------------------------------------------------
section('0. Instalação sintética com um backup');
const first = createClient(BASE);
const registered = await first.post('/auth/register', { email: EMAIL, password: PASSWORD, displayName: 'Admin Ficticio' });
if (registered.status >= 300) throw new Error(`registo (a stack tem de ser nova): ${registered.status} ${registered.text}`);
await writeRate(first, 'antes do backup');
const started = await first.post('/backup/backups');
const base = (await waitJob(started.json.id, finished)).backupName;
check('backup inicial feito', true, Boolean(base));

async function inspect(jobId, setsBefore, copiesBefore) {
  const job = await waitJob(jobId, finished);
  await serviceBack();
  return {
    job,
    newSets: safetySets().filter((s) => !setsBefore.includes(s)),
    newCopies: databases().filter((d) => !copiesBefore.includes(d)),
  };
}

section('1. Uma escrita em curso adia o backup de segurança até terminar');
{
  const client = await signIn();
  const sets = safetySets(),
    copies = databases();
  const slow = await slowWrite(client, 'em curso');
  const id = await startRestore(client, base);
  await waitJob(id, waiting);
  await sleep(4000);
  const waitingJob = agentJob(id);
  check('o restauro está à espera', ['running', 'A aguardar o fim das escritas'], [waitingJob.status, waitingJob.phase]);
  check(
    'sem backup de segurança enquanto a escrita não termina',
    [],
    safetySets().filter((s) => !sets.includes(s)),
  );
  slow.lock.release();
  // During a restore every request gets 503 (maintenance.middleware.ts), including one already running:
  // a write that ends during the replacement would land on the database being replaced (see the PR).
  check('a escrita em curso é recusada com 503 (modo de manutenção)', 503, await slow.response);
  const r = await inspect(id, sets, copies);
  check('o restauro conclui', ['succeeded', 1, 1], [r.job.status, r.newSets.length, r.newCopies.length]);
  check(
    'a escrita recusada não está no backup de segurança',
    true,
    r.newSets.length === 1 && !inBackup(r.newSets[0], rates).has('em curso'),
  );
  check('nem na base posta de lado', true, r.newCopies.length === 1 && !rates(r.newCopies[0]).has('em curso'));
}

section('2. Escritas que não terminam a tempo: o restauro desiste sem alterar nada');
{
  const client = await signIn();
  const sets = safetySets(),
    copies = databases();
  const slow = await slowWrite(client, 'demorada');
  const before = [...rates()].sort();
  const t0 = Date.now();
  const id = await startRestore(client, base);
  const job = await waitJob(id, finished);
  check(
    'falha a dizer que a API não confirmou e que nada foi alterado',
    ['failed', true, true],
    [job.status, /não confirmou/.test(job.error ?? ''), /nada foi alterado/.test(job.error ?? '')],
  );
  check('com a razão', true, /escritas em curso/.test(job.error ?? ''));
  check('só depois do tempo de espera', true, Date.now() - t0 >= DRAIN_MS);
  check(
    'sem backup de segurança, sem base posta de lado, sem bloqueio',
    [[], [], false],
    [safetySets().filter((s) => !sets.includes(s)), databases().filter((d) => !copies.includes(d)), flagOn()],
  );
  slow.lock.release();
  check('a escrita demorada é recusada com 503, não acaba gravada', 503, await slow.response);
  await serviceBack();
  check('e os dados são os de antes, sem essa escrita', before, [...rates()].sort());
}

section('3. A API deixa de responder durante a espera');
{
  const client = await signIn();
  const sets = safetySets(),
    copies = databases();
  const slow = await slowWrite(client, 'com a API a morrer');
  const before = [...rates()].sort();
  const id = await startRestore(client, base);
  await waitJob(id, waiting);
  dc('kill', 'api');
  const job = await waitJob(id, finished);
  check(
    'falha por a API não responder, sem alterar nada',
    ['failed', true, true],
    [job.status, /sem resposta/.test(job.error ?? ''), /nada foi alterado/.test(job.error ?? '')],
  );
  check(
    'sem backup de segurança, sem base posta de lado, sem bloqueio',
    [[], [], false],
    [safetySets().filter((s) => !sets.includes(s)), databases().filter((d) => !copies.includes(d)), flagOn()],
  );
  slow.lock.release();
  await slow.response;
  dc('up', '-d', '--wait', '--wait-timeout', '300');
  await serviceBack();
  check(
    'depois de a API voltar, nada do que existia desapareceu',
    [],
    before.filter((x) => !rates().has(x)),
  );
}

section('4. Escritas contínuas durante um restauro pelo ecrã');
for (const round of [1, 2, 3]) {
  const client = await signIn();
  const sets = safetySets(),
    copies = databases();
  const load = writers(client, `ecra-${round}`);
  await sleep(1500);
  const id = await startRestore(client, base);
  const r = await inspect(id, sets, copies);
  await load.stop();
  check(`ronda ${round}: o restauro conclui`, ['succeeded', 1, 1], [r.job.status, r.newSets.length, r.newCopies.length]);
  check(`ronda ${round}: houve escritas confirmadas`, true, load.acknowledged.length > 0);
  check(
    `ronda ${round}: nenhuma confirmada falta no backup de segurança`,
    [],
    r.newSets.length === 1 ? lost(load.acknowledged, inBackup(r.newSets[0], titles)) : ['sem conjunto'],
  );
  check(
    `ronda ${round}: nem na base posta de lado`,
    [],
    r.newCopies.length === 1 ? lost(load.acknowledged, titles(r.newCopies[0])) : ['sem cópia'],
  );
}

section('5. Escritas contínuas durante uma recuperação pelo anfitrião (recover.sh)');
{
  const client = await signIn();
  const sets = safetySets(),
    copies = databases();
  const load = writers(client, 'anfitriao');
  await sleep(1500);
  const child = spawn('bash', ['deploy/scripts/recover.sh', 'default', base], { stdio: ['pipe', 'pipe', 'pipe'] });
  let output = '';
  child.stdout.on('data', (d) => (output += d));
  child.stderr.on('data', (d) => (output += d));
  child.stdin.end(`RESTAURAR ${base}\n`);
  const code = await new Promise((resolve) => child.on('close', resolve));
  await load.stop();
  check('o recover.sh termina com êxito', 0, code);
  if (code !== 0) console.log(output.split('\n').slice(-20).join('\n'));
  check('e deixa a API parada', '', dc('ps', '-q', '--status', 'running', 'api').trim());
  const newSets = safetySets().filter((s) => !sets.includes(s));
  const newCopies = databases().filter((d) => !copies.includes(d));
  check('um backup de segurança e uma base posta de lado', [1, 1], [newSets.length, newCopies.length]);
  check('houve escritas confirmadas', true, load.acknowledged.length > 0);
  check(
    'nenhuma confirmada falta no backup de segurança',
    [],
    newSets.length === 1 ? lost(load.acknowledged, inBackup(newSets[0], titles)) : ['sem conjunto'],
  );
  check('nem na base posta de lado', [], newCopies.length === 1 ? lost(load.acknowledged, titles(newCopies[0])) : ['sem cópia']);
  dc('up', '-d', '--wait', '--wait-timeout', '300');
  await serviceBack();
}

done();
