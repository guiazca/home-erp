// BKP-004 cross-check. node XBKP-bkp004.mjs <stackN> <ver> [keepLast=14] [daysDown=16]
// Fresh stack. History = keepLast sets (product backups, folders re-dated to the days before the outage).
// The outage is simulated by stopping the agent and writing the ONLY value the scheduler persists
// (config.lastScheduledSlot) as it would be after N days off. The clock is not faked. Exit 1 = present.
import fs from 'node:fs';
import { stack, setup, job, expense, sleep } from '../harness/xlib.mjs';
const [n, ver, KEEP = '14', DAYS = '16'] = process.argv.slice(2);
const keep = Number(KEEP), days = Number(DAYS);
const s = stack(n, ver); const ctx = await setup(s); const c = ctx.client;
await c.put('/backup/config', { retention: { keepLast: keep }, schedule: { kind: 'daily', hour: 3, minute: 0 } });
const stamp = (d) => d.toISOString().slice(0, 10).replace(/-/g, '') + 'T030000Z';
const slot = (back) => { const d = new Date(); d.setUTCDate(d.getUTCDate() - back); d.setUTCHours(3, 0, 0, 0); return d; };
const history = [];
for (let i = 0; i < keep; i++) {
  await expense(ctx, `history day ${i}`); await sleep(1100);
  const b = await job(c, '/backup/backups');
  const dated = `home-erp-${stamp(slot(days + keep - 1 - i))}`;
  fs.renameSync(`${s.backupsDir}/${b.backupName}`, `${s.backupsDir}/${dated}`); history.push(dated);
}
console.log(`history (${history.length} daily sets): ${history[0]} .. ${history.at(-1)}`);
s.dc('stop', 'backup-agent');
const last = slot(days).toISOString();
const r = s.dcRaw(['run', '--rm', '--no-deps', '-T', '--entrypoint', 'node', 'backup-agent', '-e', `const fs=require('fs');const f='/data/agent/state.json';const d=JSON.parse(fs.readFileSync(f));d.config.lastScheduledSlot='${last}';d.jobs=[];fs.writeFileSync(f,JSON.stringify(d));`]);
if (r.status) throw new Error(r.stderr);
console.log(`agent stopped; lastScheduledSlot=${last} (${days} days off). starting agent at ${new Date().toISOString()}`);
s.dc('start', 'backup-agent');
const t0 = Date.now(); let seen = 0, quiet = 0, jobs = [];
while (quiet < 6) { // stop after 90 s without a new scheduled job
  await sleep(15000);
  const res = await c.get('/backup/jobs?limit=200');
  jobs = (res.json ?? []).filter?.((j) => j.trigger === 'schedule') ?? [];
  if (jobs.length > seen) { seen = jobs.length; quiet = 0; console.log(`t+${Math.round((Date.now() - t0) / 1000)}s scheduled jobs=${seen} oldHistoryLeft=${s.listDir().filter((x) => history.includes(x)).length}`); } else quiet++;
  if (Date.now() - t0 > 20 * 60_000) break;
}
const sets = s.listDir().filter((x) => /^home-erp-\d{8}T\d{6}Z$/.test(x));
console.log(`scheduled jobs=${jobs.length} statuses=${JSON.stringify([...new Set(jobs.map((j) => j.status))])} span=${jobs.length ? Math.round((new Date(jobs[0].startedAt) - new Date(jobs.at(-1).startedAt)) / 1000) : 0}s`);
console.log(`sets on disk=${sets.length}: ${sets[0]} .. ${sets.at(-1)}`);
console.log(`old history surviving=${sets.filter((x) => history.includes(x)).length} of ${history.length}`);
process.exit(jobs.length > 1 ? 1 : 0);
