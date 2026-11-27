// CON-003: two simultaneous "run checks" create two inbox alerts for the same missing charge. usage: node CON-003.mjs <apiBase>
// The API only generates charges from today on, so "time has passed" is simulated by inserting one overdue EXPECTED
// charge by SQL. Needs QA_PG (own container) and QA_DB (the database of that API).
import { household, must, uniq, verdict } from './_client.mjs';
import { spawnSync } from 'node:child_process';
const PG = process.env.QA_PG ?? 'home-erp-qa-concurrency-pg', DB = process.env.QA_DB ?? 'repro';
if (!/^home-erp-qa-concurrency/.test(PG)) { console.error('refusing container'); process.exit(2); }
const sql = (q) => { const r = spawnSync('docker', ['exec', '-i', PG, 'psql', '-U', 'qa', '-d', DB, '-AtqX', '-v', 'ON_ERROR_STOP=1'], { input: q, encoding: 'utf8' }); if (r.status) { console.error(r.stderr); process.exit(2); } return r.stdout.trim(); };
const { c } = await household();
let worst = 1; const seen = [];
for (let round = 0; round < 5; round++) {
  const rule = must(await c.post('/recurring', { name: uniq('Agua'), currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-12-20', expectedAmount: '20.00', toleranceDays: 0 }), 'rule').id;
  const charge = sql(`insert into expected_charges(id,"ruleId","dueDate","expectedAmount",currency,status,"updatedAt") values (gen_random_uuid(),'${rule}','2026-09-01',20,'EUR','EXPECTED',now()) returning id`);
  await Promise.all([c.post('/inbox/run-checks'), c.post('/inbox/run-checks')]);
  const alerts = must(await c.get('/inbox?status=OPEN'), 'inbox'); const list = (alerts.items ?? alerts).filter((i) => i.subject?.id === charge);
  seen.push(list.length); worst = Math.max(worst, list.length);
}
verdict(worst > 1, `open inbox alerts for one missing charge, per round: ${seen.join(',')} (expected 1)`);
