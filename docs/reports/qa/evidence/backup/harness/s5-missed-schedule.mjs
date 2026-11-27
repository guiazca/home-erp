// Scenario: the backup service was off for several days. The documentation says a missed
// run "runs once on start". The downtime is simulated in the ISOLATED stack by moving
// config.lastScheduledSlot back in the agent state while the agent is stopped.
//   node s5-missed-schedule.mjs [daysOff=12] [keepLast=4] [watchSeconds=420]
import { freshAdmin, backup, listBackups, sleep, log, dc, waitUp, fs, path, A } from './lib.mjs';
const days = Number(process.argv[2] ?? 12), keep = Number(process.argv[3] ?? 4), watch = Number(process.argv[4] ?? 420);
const admin = await freshAdmin();
await admin.raw('PUT', '/backup/config', { retention: { keepLast: keep } });
const history = [];
for (let i = 0; i < keep; i++) { history.push((await backup(admin)).name); await sleep(1100); }
log('backups that existed before the outage:', history);
// A time of day far from "now", so no regular run falls inside the observation window.
const hour = (new Date().getUTCHours() + 12) % 24;
await admin.raw('PUT', '/backup/config', { schedule: { kind: 'daily', hour, minute: 0 } });
dc(['stop', 'backup-agent']);
const past = new Date(Date.now() - days * 86400_000).toISOString();
dc(['run', '--rm', '--no-deps', '--entrypoint', 'node', 'backup-agent', '-e',
  `const f='/data/agent/state.json',fs=require('fs');const s=JSON.parse(fs.readFileSync(f));s.config.lastScheduledSlot=${JSON.stringify(past)};fs.writeFileSync(f,JSON.stringify(s))`]);
dc(['start', 'backup-agent']);
const t0 = Date.now();
let last = -1, jobs = [];
while (Date.now() - t0 < watch * 1000) {
  const r = await admin.get('/backup/jobs').catch(() => null);
  if (Array.isArray(r?.json)) {
    jobs = r.json.filter((j) => j.trigger === 'schedule');
    if (jobs.length !== last) { last = jobs.length; log(`t+${Math.round((Date.now() - t0) / 1000)}s scheduled runs: ${jobs.length}`); }
    const st = (await admin.get('/backup/status')).json;
    if (jobs.length > 1 && new Date(st.config.nextRun) > new Date()) break;
  }
  await sleep(5000);
}
const left = (await listBackups(admin)).filter((b) => b.kind === 'scheduled-or-manual').map((b) => b.name);
const survivors = history.filter((n) => left.includes(n));
log(`daysOff=${days} keepLast=${keep}: scheduled runs after restart=${jobs.length} within ${Math.round((Date.now() - t0) / 1000)}s; pre-outage backups surviving: ${survivors.length}/${history.length}`);
log('backups now:', left);
fs.writeFileSync(path.join(A, 'evidence', 'BKP-004.json'), JSON.stringify({ days, keep, runs: jobs.map((j) => ({ at: j.startedAt, status: j.status, name: j.backupName })), history, left, survivors }, null, 2));
await admin.raw('PUT', '/backup/config', { schedule: { kind: 'off', hour: 3, minute: 0 } });
const defect = jobs.length > 1;
log(defect ? 'DEFECT PRESENT: one run per missed slot; history replaced by copies of the current state' : 'defect absent');
process.exit(defect ? 1 : 0);
