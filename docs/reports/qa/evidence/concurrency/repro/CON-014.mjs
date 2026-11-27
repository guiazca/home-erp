// CON-014: "the opening balance only changes while the account has no movements" is checked before the write: a first
// movement committed in between is accepted together with the change. usage: node CON-014.mjs <apiBase>
// (needs QA_PG with track_commit_timestamp=on, and QA_DB, to prove the commit order)
import { spawnSync } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { household, must, uniq, verdict } from './_client.mjs';
const PG = process.env.QA_PG ?? 'home-erp-qa-concurrency-pg', DB = process.env.QA_DB ?? 'repro';
if (!/^home-erp-qa-concurrency/.test(PG)) { console.error('refusing container'); process.exit(2); }
const sql = (q) => spawnSync('docker', ['exec', PG, 'psql', '-U', 'qa', '-d', DB, '-Atc', q], { encoding: 'utf8' }).stdout.trim();
if (sql('show track_commit_timestamp') !== 'on') { console.error('track_commit_timestamp must be on'); process.exit(2); }
const h = await household(); let bad = 0; const ROUNDS = 40;
for (let r = 0; r < ROUNDS; r++) {
  const id = await h.account();
  await Promise.all([delay(r % 5 * 2).then(() => h.c.patch(`/accounts/${id}`, { openingBalance: '999' })), delay((r + 2) % 5 * 2).then(() => h.c.post('/transactions/expense', { accountId: id, categoryId: h.expenseCat, amount: '1.00', currency: 'EUR', date: '2026-11-20', description: uniq('m') }))]);
  bad += Number(sql(`select count(*) from audit_events a, transactions t join postings p on p."transactionId"=t.id where p."accountId"='${id}' and a."entityId"='${id}' and a.action='account.updated' and pg_xact_commit_timestamp(a.xmin) > pg_xact_commit_timestamp(t.xmin)`));
}
const control = await h.account(); must(await h.c.post('/transactions/expense', { accountId: control, categoryId: h.expenseCat, amount: '1.00', currency: 'EUR', date: '2026-11-20', description: uniq('m') }), 'm');
const seq = (await h.c.patch(`/accounts/${control}`, { openingBalance: '999' })).status;
verdict(bad > 0, `opening balance changed after a committed movement in ${bad}/${ROUNDS} rounds; sequential control answers ${seq}`);
