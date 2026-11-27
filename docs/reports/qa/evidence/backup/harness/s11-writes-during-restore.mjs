// Writes while a restore is running.
//   node s11-writes-during-restore.mjs sweep            every mapped route while the flag is active
//   node s11-writes-during-restore.mjs hammer [rounds]  continuous writes around real restores
//   node s11-writes-during-restore.mjs inflight         deterministic request started before the lock
//                                                       (needs the QA image with pause points)
import { randomUUID } from 'node:crypto';
import { BASE, createClient, freshAdmin, backup, jobOn, waitJob, sleep, log, sql, sqlTry, dc, dcTry, docker, container, agentSh, maintenance, tableDigests, envFile, SRC, spawn, checker, fs, path, A, PASSWORD, DC } from './lib.mjs';
const mode = process.argv[2];
const t = checker(`writes during restore: ${mode}`);
const admin = await freshAdmin();
const cats = (await admin.get('/categories/flat')).json;
const exp = cats.find((c) => c.type === 'EXPENSE' && c.parentId).id;
const acc = (await admin.post('/accounts', { name: 'Conta sintetica', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000.00' })).json.id;
const spend = (d) => admin.post('/transactions/expense', { accountId: acc, categoryId: exp, amount: '1.00', currency: 'EUR', date: '2026-10-05', description: d });
await spend('base');
const inDump = (name) => {
  const r = dcTry(['exec', '-T', 'backup-agent', 'sh', '-c', `pg_restore -a -t transactions -f - /backups/default/${name}/db.dump`]);
  return r.stdout;
};

if (mode === 'sweep') {
  const logs = docker('logs', container('api'));
  const routes = [...new Map([...logs.matchAll(/Mapped \{([^,]+), (GET|POST|PUT|PATCH|DELETE)\}/g)].map((m) => [`${m[2]} ${m[1]}`, [m[2], m[1]]])).values()];
  log(`mapped routes found in the API log: ${routes.length}`);
  const snap = () => JSON.stringify(tableDigests());
  const before = snap();
  agentSh(`echo '{"since":"2026-11-26T00:00:00Z","phase":"Restauro","jobId":"qa"}' > /data/agent/maintenance.json`);
  await sleep(1200);
  const results = [];
  for (const [method, route] of routes) {
    const url = route.replace(/:[A-Za-z]+/g, randomUUID());
    // nginx's `location /api/` is case-sensitive: keep that prefix so the request reaches the API.
    // Health is not proxied by nginx (the SPA answers), so it is not part of the sweep.
    if (url.startsWith('/health')) continue;
    for (const [variant, u] of [['plain', url], ['upper+slash', '/api/' + url.slice(5).toUpperCase() + '/']]) {
      const full = `${BASE}${u}`;
      const res = await fetch(full, { method, headers: { 'Content-Type': 'application/json', cookie: '' }, body: method === 'GET' ? undefined : '{}' });
      results.push({ method, route, variant, status: res.status });
    }
  }
  const allowed = results.filter((r) => r.status !== 503);
  log('answers other than 503:', allowed.map((r) => `${r.method} ${r.route} (${r.variant}) ${r.status}`));
  t.check('only the maintenance status answers during maintenance', [], allowed.filter((r) => !/\/maintenance$/.test(r.route)).map((r) => `${r.method} ${r.route} ${r.status}`));
  t.check('no table changed during the sweep', before, snap());
  // The same inside the API container, where /health is reachable.
  agentSh('rm -f /data/agent/maintenance.json');
  fs.writeFileSync(path.join(A, 'evidence', 's11-route-sweep.json'), JSON.stringify({ routes: routes.length, requests: results.length, not503: allowed }, null, 2));
}

if (mode === 'hammer') {
  const rounds = Number(process.argv[3] ?? 5);
  const out = [];
  for (let round = 1; round <= rounds; round++) {
    await admin.signIn();
    const target = (await backup(admin)).name;
    await sleep(1100);
    const accepted = [];
    let stop = false;
    const writer = async (w) => {
      let i = 0;
      while (!stop) {
        const d = `HAMMER-r${round}-w${w}-${++i}-fim`;
        const sentAt = Date.now();
        const r = await spend(d).catch(() => ({ status: 0 }));
        if (r.status === 201) accepted.push({ d, sentAt, doneAt: Date.now() });
        if (r.status === 503 || r.status === 401) await sleep(40);
        await sleep(10);
      }
    };
    const s = await admin.post(`/backup/backups/${target}/restore`, { confirm: `RESTAURAR ${target}`, password: PASSWORD });
    const writers = [writer(1), writer(2), writer(3), writer(4)];
    const flagAt = { t: 0 };
    for (let i = 0; i < 600; i++) { const m = await maintenance(); if (m.active === true) { flagAt.t = Date.parse(m.since); break; } await sleep(25); }
    for (let i = 0; i < 600 && (await maintenance()).active !== false; i++) await sleep(200);
    stop = true; await Promise.all(writers);
    await sleep(1200); await admin.signIn();
    const job = await waitJob(admin, s.json.id);
    const safety = (await admin.get(`/backup/jobs/${s.json.id}`)).json.log.match(/Backup de segurança criado: (\S+)/)?.[1];
    const dump = inDump(safety);
    const restored = new Set(sql(`select description from transactions where description like 'HAMMER-r${round}-%'`).split('\n').filter(Boolean));
    const lost = accepted.filter((x) => !dump.includes(x.d) && !restored.has(x.d));
    const rehearsal = await jobOn(admin, safety, 'rehearse');
    const rlog = (await admin.get(`/backup/jobs/${rehearsal.id}`)).json?.log ?? '';
    const row = { round, restore: job.status, acceptedWrites: accepted.length, answered201ButNeitherInSafetyBackupNorRestored: lost.length, ofThoseAcceptedAfterTheLock: lost.filter((x) => x.doneAt > flagAt.t).length, safetyBackup: safety, safetyBackupRestorable: rehearsal.status === 'succeeded', why: rlog.split('\n').filter((l) => /MISMATCH|FALHA|^\S+ [-+](transactions|postings)/.test(l)).map((l) => l.slice(25)).join(' | ') };
    log(row); out.push(row);
  }
  log(`rounds with acknowledged writes missing from the safety backup: ${out.filter((r) => r.answered201ButNeitherInSafetyBackupNorRestored > 0).length}/${out.length}; rounds with an UNRESTORABLE safety backup: ${out.filter((r) => !r.safetyBackupRestorable).length}/${out.length}`);
  fs.writeFileSync(path.join(A, 'evidence', 's11-hammer.json'), JSON.stringify(out, null, 2));
}

if (mode === 'inflight') {
  const target = (await backup(admin)).name;
  await sleep(1100);
  const arm = (n) => agentSh(`touch /data/agent/qa-hook-${n}`);
  const release = (n) => agentSh(`rm -f /data/agent/qa-hook-${n}`);
  const waitAt = async (n) => { for (let i = 0; i < 300; i++) { if (agentSh(`test -f /data/agent/qa-at-${n} && echo y`).stdout.trim() === 'y') return; await sleep(150); } throw new Error(`never at ${n}`); };
  arm('rehearsal-end'); arm('backup-prerestore-after-dump');
  const s = await admin.post(`/backup/backups/${target}/restore`, { confirm: `RESTAURAR ${target}`, password: PASSWORD });
  await waitAt('rehearsal-end');
  // A slow request: its transaction waits on a lock that does not disturb pg_dump (EXCLUSIVE vs ACCESS SHARE).
  const locker = spawn('docker', [...DC, 'exec', '-T', 'postgres', 'psql', '-U', envFile.POSTGRES_USER, '-d', envFile.POSTGRES_DB, '-c', "set application_name='qa_locker'; begin; lock table audit_events in exclusive mode; select pg_sleep(60); commit;"], { cwd: SRC, env: process.env, stdio: 'ignore' });
  for (let i = 0; i < 100 && sql("select count(*) from pg_locks l join pg_stat_activity a using(pid) where a.application_name='qa_locker' and l.mode='ExclusiveLock' and l.relation='audit_events'::regclass") !== '1'; i++) await sleep(100);
  const t0 = Date.now();
  const inflight = spend('EM-CURSO-antes-do-bloqueio').then((r) => ({ status: r.status, ms: Date.now() - t0 }));
  await sleep(250);
  release('rehearsal-end');
  await waitAt('backup-prerestore-after-dump');
  const during = { maintenanceActive: (await maintenance()).active, newWriteStatus: (await spend('NOVA-durante-bloqueio')).status };
  sql("select pg_terminate_backend(pid) from pg_stat_activity where application_name='qa_locker'");
  const answer = await inflight;
  release('backup-prerestore-after-dump');
  for (let i = 0; i < 300 && (await maintenance()).active !== false; i++) await sleep(300);
  await sleep(1500); await admin.signIn();
  const job = await waitJob(admin, s.json.id);
  const safety = (await admin.get(`/backup/jobs/${s.json.id}`)).json.log.match(/Backup de segurança criado: (\S+)/)?.[1];
  const count = (db) => sqlTry(`select count(*) from transactions where description='EM-CURSO-antes-do-bloqueio'`, db).out;
  const old = sql("select datname from pg_database where datname like '%pre_restore%'", 'postgres');
  const r = { during, inflightAnswer: answer, restore: job.status, inSafetyBackup: inDump(safety).includes('EM-CURSO-antes-do-bloqueio'), inRestoredDb: count(envFile.POSTGRES_DB), inPreRestoreDb: count(old), safetyRehearsal: (await jobOn(admin, safety, 'rehearse')).status };
  log(r);
  fs.writeFileSync(path.join(A, 'evidence', 's11-inflight.json'), JSON.stringify(r, null, 2));
  t.check('a new request during the lock is refused', 503, during.newWriteStatus);
  t.check('an acknowledged (201) request is part of the safety backup', true, answer.status !== 201 || r.inSafetyBackup);
  t.check('the safety backup is restorable', 'succeeded', r.safetyRehearsal);
}
t.done();
