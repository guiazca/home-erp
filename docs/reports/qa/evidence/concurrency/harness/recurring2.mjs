// Two API processes against one database (ports 3344 and 3348-like second instance): recurrence top-up at start-up, generate, run-checks.
// usage: node recurring2.mjs <apiA-base> [rounds]   (apiA must use database "main"; this spawns apiB on 3344)
import { household, must, uniq, one, sql, API, ok, burst, tally } from './lib.mjs';
import { invariants } from './invariants.mjs';
import { startApi } from './apiproc.mjs';
const ROUNDS = Number(process.argv[3] ?? 10);
const hh = await household(); const a = hh.c;
const rules = [];
for (let i = 0; i < 16; i++) rules.push(must(await a.post('/recurring', { name: uniq('r2'), currency: 'EUR', frequency: i % 2 ? 'MONTHLY' : 'WEEKLY', startDate: '2026-01-05', expectedAmount: '10.00', toleranceDays: 0 }), 'rule').id);
const inList = `(${rules.map((r) => `'${r}'`).join(',')})`;
const dup = () => sql(`select "ruleId","dueDate",count(*) from expected_charges where "ruleId" in ${inList} group by 1,2 having count(*)>1`).length;
const perPeriod = () => sql(`select r.id, to_char(e."dueDate",'YYYY-MM'), count(*) from expected_charges e join recurring_rules r on r.id=e."ruleId" where r.id in ${inList} and r.frequency='MONTHLY' group by 1,2 having count(*)>1`).length;
let b = await startApi({ port: 3344, db: process.env.QA_DB ?? 'main', log: 'api-second.log' });
const out = { startupTopUpRounds: 0, startupViolations: 0, generateRounds: 0, generateStatuses: {}, runChecksRounds: 0, duplicateInboxPerCharge: {}, runChecksStatuses: {} };
for (let r = 0; r < ROUNDS; r++) {
  // both processes start (top-up runs at bootstrap) while the other one generates
  sql(`delete from expected_charges where "ruleId" in ${inList} and status='EXPECTED'`);
  await b.kill();
  const starting = startApi({ port: 3344, db: process.env.QA_DB ?? 'main', log: 'api-second.log' });
  // at most 8 requests in flight (host under memory pressure)
  const gen = (async () => { const all = []; for (let k = 0; k < rules.length; k += 8) all.push(...await Promise.all(rules.slice(k, k + 8).map((id) => a.post(`/recurring/${id}/generate`, {})))); return all; })();
  b = await starting; const rs = await gen; await new Promise((res) => b.child && setImmediate(res));
  for (const x of rs) out.generateStatuses[x.status] = (out.generateStatuses[x.status] ?? 0) + 1;
  out.startupTopUpRounds++;
  if (dup() || perPeriod()) out.startupViolations++;
  const bc = a.clone(b.base);
  const both = await burst(8, (i) => (i % 2 ? bc : a).post(`/recurring/${rules[(i >> 1) % rules.length]}/generate`, {}));
  both.forEach((x) => (out.generateStatuses[x.status] = (out.generateStatuses[x.status] ?? 0) + 1)); out.generateRounds++;
  // one overdue charge, run-checks on both processes at once
  const ch = one(`insert into expected_charges(id,"ruleId","dueDate",currency,status,"updatedAt") values (gen_random_uuid(),'${rules[r]}','2025-0${1 + (r % 9)}-0${1 + (r % 8)}','EUR','EXPECTED',now()) returning id`);
  const checks = await Promise.all([a.post('/inbox/run-checks', {}), bc.post('/inbox/run-checks', {})]);
  checks.forEach((x) => (out.runChecksStatuses[x.status] = (out.runChecksStatuses[x.status] ?? 0) + 1));
  const n = one(`select count(*) from review_items where "subjectId"='${ch}'`); out.duplicateInboxPerCharge[n] = (out.duplicateInboxPerCharge[n] ?? 0) + 1; out.runChecksRounds++;
}
await b.kill();
out.duplicateRuleDate = dup(); out.invariants = invariants(undefined, hh.id);
console.log(JSON.stringify(out));
void ok; void tally; void API;
