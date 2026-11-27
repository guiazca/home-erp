// Scenario: a database of plausible size and exactly ONE expense registered per backup,
// at a seeded random instant of the backup. How many successful backups are unrestorable?
//   node s3-single-write-realistic.mjs [transactions=100000] [rounds=20] [seed=20261126]
import { freshAdmin, backup, jobOn, waitJob, sleep, log, sql, fs, path, A } from './lib.mjs';
const N = Number(process.argv[2] ?? 100000), rounds = Number(process.argv[3] ?? 20), seed = Number(process.argv[4] ?? 20261126);
let state = seed >>> 0;
const rnd = () => { state = (Math.imul(state, 1664525) + 1013904223) >>> 0; return state / 2 ** 32; };
const admin = await freshAdmin();
const cats = (await admin.get('/categories/flat')).json;
const expense = cats.find((c) => c.type === 'EXPENSE' && c.parentId).id;
const account = (await admin.post('/accounts', { name: 'Conta sintetica', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '1000.00' })).json.id;
const write = (i) => admin.post('/transactions/expense', { accountId: account, categoryId: expense, amount: '1.01', currency: 'EUR', date: '2026-10-05', description: `Escrita ${i}` });
const first = (await write(0)).json;
const tpl = sql(`select id from transactions limit 1`);
// Bulk history cloned from a row the API itself created (same shape, balanced pairs).
sql(`begin;
create temp table m as select g, gen_random_uuid() id from generate_series(1, ${N}) g;
insert into transactions select (jsonb_populate_record(null::transactions, to_jsonb(t) || jsonb_build_object('id', m.id, 'description', 'Historico sintetico ' || m.g))).* from m, transactions t where t.id = '${tpl}';
insert into postings select (jsonb_populate_record(null::postings, to_jsonb(p) || jsonb_build_object('id', gen_random_uuid(), 'transactionId', m.id))).* from m, postings p where p."transactionId" = '${tpl}';
commit;`);
log('history:', sql('select (select count(*) from transactions), (select count(*) from postings), pg_size_pretty(pg_database_size(current_database()))'));
// The synchronous bulk insert leaves a dead keep-alive socket behind.
for (let i = 0; i < 5; i++) await admin.get('/accounts').catch(() => sleep(500));
await admin.raw('PUT', '/backup/config', { retention: { keepLast: 100 } });
// Baseline: no concurrent write.
let t0 = Date.now();
const base = await backup(admin);
const durationMs = Date.now() - t0;
log('baseline backup', base.status, `${durationMs} ms`, 'rehearsal', (await jobOn(admin, base.name, 'rehearse')).status);
const out = [];
for (let r = 1; r <= rounds; r++) {
  await sleep(1100);
  const delay = Math.floor(rnd() * durationMs);
  const started = await admin.post('/backup/backups');
  await sleep(delay);
  const w = await write(r);
  const job = await waitJob(admin, started.json.id);
  const reh = job.status === 'succeeded' ? await jobOn(admin, job.backupName, 'rehearse') : null;
  out.push({ round: r, delayMs: delay, write: w.status, backup: job.status, rehearsal: reh?.status ?? '-' });
  log(out.at(-1));
}
const ok = out.filter((o) => o.backup === 'succeeded');
const bad = ok.filter((o) => o.rehearsal !== 'succeeded');
log(`seed=${seed} history=${N}: ${bad.length}/${ok.length} successful backups NOT restorable after ONE concurrent write (backup lasts ~${durationMs} ms)`);
fs.writeFileSync(path.join(A, 'evidence', `s3-single-write-${N}.json`), JSON.stringify({ seed, N, durationMs, out }, null, 2));
