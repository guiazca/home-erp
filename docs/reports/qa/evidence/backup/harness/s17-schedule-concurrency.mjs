// Scheduled backups around restarts and maintenance, and concurrent operations.
import { BASE, freshAdmin, backup, waitJob, jobOn, restore, sleep, log, dc, dcTry, agentSh, maintenance, listBackups, recover, spawn, SRC, PASSWORD, checker, fs, path, A } from './lib.mjs';
const t = checker('schedule and concurrency');
const admin = await freshAdmin();
const scheduled = async () => ((await admin.get('/backup/jobs')).json ?? []).filter((j) => j.trigger === 'schedule');
const inMinutes = (m) => { const [h, min] = agentSh(`date -d "+${m} minute" +%H:%M`).stdout.trim().split(':').map(Number); return { kind: 'daily', hour: h, minute: min }; };
const waitFor = async (n, ms) => { const end = Date.now() + ms; while (Date.now() < end) { const s = await scheduled().catch(() => []); if (s.length >= n) return s; await sleep(2000); } return scheduled(); };
const base = (await backup(admin)).name;

t.section('agent restarted BEFORE the scheduled time');
let sch = inMinutes(1);
await admin.raw('PUT', '/backup/config', { schedule: sch });
dc(['restart', 'backup-agent']);
let s = await waitFor(1, 130_000);
await sleep(35_000);
s = await scheduled();
t.check('exactly one run, succeeded', [1, 'succeeded'], [s.length, s[0]?.status]);
log('  timezone and next run:', await admin.get('/backup/status').then((r) => [r.json.timezone, r.json.config.nextRun]));

t.section('agent stopped across ONE scheduled time');
sch = inMinutes(1);
await admin.raw('PUT', '/backup/config', { schedule: sch });
dc(['stop', 'backup-agent']);
await sleep(100_000);
dc(['start', 'backup-agent']);
s = await waitFor(2, 80_000);
await sleep(35_000);
s = await scheduled();
t.check('one single missed slot runs once after the start', 2, s.length);

t.section('scheduled time falls inside maintenance');
agentSh(`echo '{"since":"2026-11-26T00:00:00Z","phase":"Restauro","jobId":"qa"}' > /data/agent/maintenance.json`);
sch = inMinutes(1);
// The API refuses everything during maintenance: configure through the agent itself.
dc(['exec', '-T', 'api', 'node', '-e', `fetch('http://backup-agent:4444/v1/config',{method:'PUT',headers:{Authorization:'Bearer '+process.env.BACKUP_AGENT_TOKEN},body:JSON.stringify({schedule:${JSON.stringify(sch)}})}).then(r=>process.exit(r.ok?0:1))`]);
await sleep(105_000);
agentSh('rm -f /data/agent/maintenance.json'); await sleep(2500);
s = await scheduled();
t.check('skipped (recorded), not run', [3, 'skipped'], [s.length, s[0]?.status]);
await sleep(35_000);
t.check('a skipped run is not retried when maintenance ends', 3, (await scheduled()).length);
log('  recorded reason:', s[0]?.error);
await admin.raw('PUT', '/backup/config', { schedule: { kind: 'off', hour: 3, minute: 0 } });

t.section('concurrent operations');
agentSh('head -c 150000000 /dev/urandom > /data/files/bulk-synthetic.bin');
const first = await admin.post('/backup/backups');
const [b2, v, rh, rs] = await Promise.all([admin.post('/backup/backups'), admin.post(`/backup/backups/${base}/verify`, {}), admin.post(`/backup/backups/${base}/rehearse`, {}), admin.post(`/backup/backups/${base}/restore`, { confirm: `RESTAURAR ${base}`, password: PASSWORD })]);
t.check('while a backup runs: second backup, verify, rehearsal and restore are refused', [409, 409, 409, 409], [b2.status, v.status, rh.status, rs.status]);
t.check('the running backup succeeds', 'succeeded', (await waitJob(admin, first.json.id)).status);
const [r1, r2] = await Promise.all([admin.post(`/backup/backups/${base}/restore`, { confirm: `RESTAURAR ${base}`, password: PASSWORD }), admin.post(`/backup/backups/${base}/restore`, { confirm: `RESTAURAR ${base}`, password: PASSWORD })]);
t.check('two restores at once: one accepted, one refused', [202, 409], [r1.status, r2.status].sort());
await sleep(1500); for (let i = 0; i < 200 && (await maintenance()).active !== false; i++) await sleep(700); await sleep(1500);
await admin.signIn();
t.check('the accepted restore succeeds', 'succeeded', (await waitJob(admin, (r1.status === 202 ? r1 : r2).json.id)).status);
fs.writeFileSync(path.join(A, 'evidence', 's17-schedule.json'), JSON.stringify((await scheduled()).map((j) => ({ at: j.startedAt, status: j.status, error: j.error })), null, 2));
t.done();
