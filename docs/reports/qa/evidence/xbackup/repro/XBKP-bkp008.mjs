// BKP-008 cross-check. node XBKP-bkp008.mjs <stackN> <ver> [trials=5]
// Fresh stack. Fires expense-creation requests in a tight loop around the moment a product
// restore is triggered (POST /backup/.../restore), then checks: for every write the API
// acknowledged with 2xx, is its marker present in EITHER the safety backup's dump OR the
// final restored database? Exit 1 = a 2xx-acknowledged write is in neither (defect present).
import fs from 'node:fs';
import { createHash } from 'node:crypto';
import { stack, setup, login, job, sleep, X, ADMIN, PASSWORD } from '../harness/xlib.mjs';
const [n, ver, TRIALS = '5'] = process.argv.slice(2);
const s = stack(n, ver);
const base0 = await setup(s);
let lost = 0, totalAcked = 0;
for (let t = 0; t < Number(TRIALS); t++) {
  const cl = await login(s.BASE); const ctx = { client: cl, accountId: base0.accountId, expenseCategory: base0.expenseCategory }; const c = ctx.client;
  await c.put('/backup/config', { retention: { keepLast: 365 } });
  const base = await job(c, '/backup/backups');
  if (base.status !== 'succeeded') throw new Error('baseline backup failed: ' + JSON.stringify(base));
  const B = base.backupName;
  const acked = [];
  let hammering = true;
  const hammerStart = Date.now();
  const hammer = (async () => {
    let i = 0;
    while (hammering && Date.now() - hammerStart < 60_000 && i < 5000) {
      const tag = `bkp008-t${t}-${i++}-${Date.now()}`;
      const r = await ctx.client.post('/transactions/expense', { accountId: ctx.accountId, categoryId: ctx.expenseCategory, amount: '1.00', currency: 'EUR', date: '2026-11-01', description: tag });
      if (r.status < 300) acked.push(tag);
      else break; // first non-2xx (503 maintenance, or 401 after session reset) ends the hammer
    }
  })();
  const rr = await ctx.client.post(`/backup/backups/${B}/restore`, { confirm: `RESTAURAR ${B}`, password: PASSWORD });
  if (rr.status !== 202) { hammering = false; await hammer; throw new Error('restore not accepted: ' + rr.status + ' ' + rr.text); }
  let rj = rr.json; const jobId = rr.json.id;
  let poller = cl; // re-login with a fresh client once the original session is revoked by the restore
  for (let w = 0; w < 200; w++) {
    await sleep(500);
    const g = await poller.get(`/backup/jobs/${jobId}`);
    if (g.status === 401) { poller = await login(s.BASE); continue; }
    if (g.status === 503) continue; // maintenance blocking even this GET (documented, see maintenance.middleware.ts)
    if (g.status !== 200) continue;
    rj = g.json; if (rj && rj.status !== 'running') break;
  }
  hammering = false; await hammer;
  console.log(`trial ${t}: restore job=${rj.status} acked writes during the window=${acked.length}`);
  if (rj.status === 'running') throw new Error('restore did not finish within the wait budget (100s) -- rerun with more patience, do not trust this trial');
  totalAcked += acked.length;
  if (acked.length === 0) { console.log('  (no write landed in the race window on this trial)'); continue; }
  // Where did each acked write end up? Check (a) the live restored db, (b) the safety backup dump.
  const safetyName = rj.log ? (/Backup de segurança criado: (\S+)/.exec(rj.log)?.[1]) : null;
  const inLive = new Set(s.sql(`select description from transactions where description like 'bkp008-t${t}-%'`).split('\n').filter(Boolean));
  let inSafety = new Set();
  if (safetyName) {
    s.sql('drop database if exists qa_bkp008 with (force)', 'postgres'); s.sql('create database qa_bkp008', 'postgres');
    const pr = s.agent(`pg_restore -d qa_bkp008 --no-owner --exit-on-error < /backups/default/${safetyName}/db.dump`);
    if (pr.status === 0) inSafety = new Set(s.sql(`select description from transactions where description like 'bkp008-t${t}-%'`, 'qa_bkp008').split('\n').filter(Boolean));
    s.sql('drop database if exists qa_bkp008 with (force)', 'postgres');
  }
  const missing = acked.filter((a) => !inLive.has(a) && !inSafety.has(a));
  console.log(`  safety backup=${safetyName ?? '(none found in log)'}; in live restored db=${inLive.size}; in safety backup=${inSafety.size}; acknowledged-but-in-NEITHER=${missing.length}`);
  if (missing.length) { lost += missing.length; console.log(`  => BKP-008: ${missing.length} write(s) got a 2xx from the API but are not recoverable from the restored db NOR the safety backup. First: ${missing[0]}`); fs.writeFileSync(`${X}/evidence/bkp008-missing-${ver}-t${t}.json`, JSON.stringify({ acked, missing, safetyName }, null, 2)); }
}
console.log(`\n=== ${ver}: ${lost} lost write(s) across ${totalAcked} acknowledged writes in the restore-start window, over ${TRIALS} trials ===`);
process.exit(lost > 0 ? 1 : 0);
