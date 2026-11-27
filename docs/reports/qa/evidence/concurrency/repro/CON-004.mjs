// CON-004: "run checks" reads the overdue charges first and later forces them to MISSING without looking again: a charge
// dismissed or paid meanwhile is overwritten. usage: node CON-004.mjs <apiBase>   (needs QA_PG and QA_DB: the overdue
// charges, i.e. "time has passed", are inserted by SQL because the API only generates charges from today on)
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { household, must, uniq, verdict } from './_client.mjs';
const PG = process.env.QA_PG ?? 'home-erp-qa-concurrency-pg', DB = process.env.QA_DB ?? 'repro';
if (!/^home-erp-qa-concurrency/.test(PG)) { console.error('refusing container'); process.exit(2); }
const sql = (q) => { const r = spawnSync('docker', ['exec', '-i', PG, 'psql', '-U', 'qa', '-d', DB, '-AtqX', '-F', '|', '-v', 'ON_ERROR_STOP=1'], { input: q, encoding: 'utf8' }); if (r.status) { console.error(r.stderr); process.exit(2); } return r.stdout.trim(); };
const h = await household(); const c = h.c; const accountId = await h.account(); const results = [];
for (const action of ['dismiss', 'match', 'dismiss', 'match', 'dismiss', 'match']) {
  const h2 = await household(); // one household per round: its run-checks only walks this round's charges
  const acc = await h2.account(); const ids = [];
  for (let i = 0; i < 40; i++) {
    const rule = must(await h2.c.post('/recurring', { name: uniq('Servico'), currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-12-20', expectedAmount: '10.00', toleranceDays: 0 }), 'rule').id;
    ids.push(sql(`insert into expected_charges(id,"ruleId","dueDate","expectedAmount",currency,status,"updatedAt") values (gen_random_uuid(),'${rule}','2026-09-01',10,'EUR','EXPECTED',now()) returning id`));
  }
  // The order run-checks will walk (the same unordered scan): act on the last one.
  const victim = sql(`select id from expected_charges where id in (${ids.map((x) => `'${x}'`).join(',')}) and status='EXPECTED'`).split('\n').at(-1);
  const pay = action === 'match' ? must(await h2.c.post('/transactions/expense', { accountId: acc, categoryId: h2.expenseCat, amount: '10.00', currency: 'EUR', date: '2026-09-02', description: uniq('pagamento') }), 'pay').id : null;
  const sweep = h2.c.post('/inbox/run-checks');
  await delay(40);
  const done = action === 'match' ? await h2.c.post(`/recurring/charges/${victim}/match`, { transactionId: pay }) : await h2.c.post(`/recurring/charges/${victim}/dismiss`, { reason: 'nao vai chegar' });
  await sweep;
  const [status, linked, openAlerts, dismissReason] = sql(`select e.status,(select count(*) from transactions t where t."expectedChargeId"=e.id),(select count(*) from review_items r where r."subjectId"=e.id and r.status='OPEN'),coalesce(e."dismissReason",'') from expected_charges e where e.id='${victim}'`).split('|');
  const expected = action === 'match' ? 'MATCHED' : 'DISMISSED';
  // What can the person do about a paid charge left MISSING? (the same match again)
  let rematch = null;
  if (done.status < 300 && action === 'match' && status !== 'MATCHED') { const again = await h2.c.post(`/recurring/charges/${victim}/match`, { transactionId: pay }); rematch = `${again.status} ${again.json?.detail ?? ''}`; }
  results.push({ rematch, action, actionStatus: done.status, finalStatus: status, linkedMovements: Number(linked), openMissingAlerts: Number(openAlerts), dismissReasonKept: dismissReason !== '', corrupted: done.status < 300 && (status !== expected || Number(openAlerts) > 0) });
}
void c; void accountId;
verdict(results.some((r) => r.corrupted), JSON.stringify(results));
