// BKP-001 cross-check. node XBKP-bkp001.mjs <stackN> <ver> [deterministicTrials] [randomTrials] [seed]
// Fresh seeded stack (harness/seed.mjs). Exit 1 = defect present.
import fs from 'node:fs';
import { stack, context, expense, job, sleep } from '../harness/xlib.mjs';
const [n, ver, DET = '5', RND = '20', SEED = '20261126'] = process.argv.slice(2);
const s = stack(n, ver); const ctx = await context(s); const c = ctx.client;
await c.put('/backup/config', { retention: { keepLast: 365 } });
let st = Number(SEED) >>> 0;
const rnd = () => { st = (Math.imul(st, 1664525) + 1013904223) >>> 0; return st / 2 ** 32; };
const partialDump = () => { for (const e of fs.readdirSync(s.backupsDir)) if (e.startsWith('.partial-')) { try { return fs.statSync(`${s.backupsDir}/${e}/db.dump`).size; } catch { return -1; } } return null; };
const finishBackup = async (id) => { let j; do { await sleep(200); j = (await c.get(`/backup/jobs/${id}`)).json; } while (j.status === 'running'); return j; };
const countsOf = (name) => Object.fromEntries(fs.readFileSync(`${s.backupsDir}/${name}/counts.txt`, 'utf8').trim().split('\n').map((l) => l.split(' ')));
async function check(name) {
  const v = await job(c, `/backup/backups/${name}/verify`);
  const r = await job(c, `/backup/backups/${name}/rehearse`);
  return { verify: v.status, rehearse: r.status, rlog: r.log };
}
// control: no writes at all
const durations = [];
let t0 = Date.now(); let b = await job(c, '/backup/backups'); durations.push(Date.now() - t0);
const ctl = await check(b.backupName);
console.log('control (no writes):', b.status, 'verify', ctl.verify, 'rehearse', ctl.rehearse);
let det = 0;
for (let i = 0; i < Number(DET); i++) {
  await sleep(1100);
  const start = (await c.post('/backup/backups')).json;
  let size; const lim = Date.now() + 60000;
  do { await sleep(10); size = partialDump(); } while (!(size > 4096) && Date.now() < lim);
  const w = await expense(ctx, `during dump ${i}`);
  const j = await finishBackup(start.id);
  const res = await check(j.backupName);
  if (j.status === 'succeeded' && res.verify === 'succeeded' && res.rehearse === 'failed') det++;
  console.log(`det ${i}: dumpBytesAtWrite=${size} write=${w.status} job=${j.status} verify=${res.verify} rehearse=${res.rehearse} tx_in_counts=${countsOf(j.backupName).transactions}`);
  if (i === 0) { fs.writeFileSync(`${s.D}/bad-backup.txt`, j.backupName); fs.writeFileSync(`${s.D}/bad-rehearse.log`, res.rlog); }
}
// random: ONE write at a uniformly random delay within the measured duration of a quiet backup
t0 = Date.now(); b = await job(c, '/backup/backups'); const dur = Date.now() - t0;
let bad = 0, falseOk = 0;
for (let i = 0; i < Number(RND); i++) {
  await sleep(1100);
  const delay = Math.floor(rnd() * dur);
  const start = (await c.post('/backup/backups')).json;
  await sleep(delay);
  const w = await expense(ctx, `random ${i}`);
  const j = await finishBackup(start.id);
  const r = await job(c, `/backup/backups/${j.backupName}/rehearse`);
  if (j.status === 'succeeded' && r.status === 'failed') bad++;
  console.log(`rnd ${i}: delay=${delay}ms write=${w.status} job=${j.status} rehearse=${r.status}`);
}
console.log(`quiet duration=${dur}ms; deterministic bad=${det}/${DET}; random-delay bad=${bad}/${RND} seed=${SEED}`);
process.exit(det + bad > 0 ? 1 : 0);
