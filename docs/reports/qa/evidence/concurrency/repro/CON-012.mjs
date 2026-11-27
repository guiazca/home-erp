// CON-012: concurrent edits record a "previous value" that was already replaced: the audit trail of a category change no
// longer chains. usage: node CON-012.mjs <apiBase>   (needs QA_PG and QA_DB: no route returns a movement's audit trail)
import { spawnSync } from 'node:child_process';
import { household, must, uniq, verdict } from './_client.mjs';
const PG = process.env.QA_PG ?? 'home-erp-qa-concurrency-pg', DB = process.env.QA_DB ?? 'repro';
if (!/^home-erp-qa-concurrency/.test(PG)) { console.error('refusing container'); process.exit(2); }
const sql = (q) => spawnSync('docker', ['exec', PG, 'psql', '-U', 'qa', '-d', DB, '-Atc', q], { encoding: 'utf8' }).stdout.trim().split('\n').filter(Boolean);
const h = await household(); const accountId = await h.account(); const cats = must(await h.c.get('/categories/flat'), 'cats').filter((c) => c.type === 'EXPENSE').map((c) => c.id);
let broken = 0; let sample; const ROUNDS = 10;
for (let r = 0; r < ROUNDS; r++) {
  const id = must(await h.c.post('/transactions/expense', { accountId, categoryId: cats[0], amount: '1.00', currency: 'EUR', date: '2026-11-20', description: uniq('x') }), 'e').id;
  await Promise.all([cats[1], cats[2]].map((categoryId) => h.c.patch(`/transactions/${id}/category`, { categoryId })));
  const reasons = sql(`select reason from audit_events where "entityId"='${id}' and action='transaction.recategorized' order by "occurredAt", id`);
  const froms = reasons.map((x) => x.replace('Categoria: ', '').split(' → ')[0]);
  if (reasons.length === 2 && froms[0] === froms[1]) { broken++; sample = reasons; }
}
verdict(broken > 0, `both audit events claim the same previous category in ${broken}/${ROUNDS} rounds; e.g. ${JSON.stringify(sample)}`);
