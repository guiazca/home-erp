// CON-013: some writes leave no audit event, and several HUMAN audit events have no actor. usage: node CON-013.mjs <apiBase>
// (needs QA_PG and QA_DB: there is no route that lists the audit trail)
import { spawnSync } from 'node:child_process';
import { household, must, uniq, verdict } from './_client.mjs';
const PG = process.env.QA_PG ?? 'home-erp-qa-concurrency-pg', DB = process.env.QA_DB ?? 'repro';
if (!/^home-erp-qa-concurrency/.test(PG)) { console.error('refusing container'); process.exit(2); }
const sql = (q) => spawnSync('docker', ['exec', PG, 'psql', '-U', 'qa', '-d', DB, '-Atc', q], { encoding: 'utf8' }).stdout.trim();
const h = await household(); const c = h.c;
const count = () => Number(sql('select count(*) from audit_events'));
const delta = async (fn) => { const a = count(); must(await fn(), 'write'); return count() - a; };
const out = {};
let cat; out['POST /categories'] = await delta(async () => { const r = await c.post('/categories', { name: uniq('c'), type: 'EXPENSE' }); cat = r.json; return r; });
out['PATCH /categories/{id}'] = await delta(() => c.patch(`/categories/${cat.id}`, { isArchived: true }));
out['POST /recurring'] = await delta(() => c.post('/recurring', { name: uniq('r'), currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-12-01', expectedAmount: '10.00' }));
out['POST /exchange-rates'] = await delta(() => c.post('/exchange-rates', { fromCurrency: 'EUR', toCurrency: 'BRL', rate: '6.0', referenceDate: '2026-02-02', source: 'fonte sintetica' }));
const accountId = await h.account();
const providerId = must(await c.post('/providers', { name: uniq('p') }), 'p').id;
must(await c.post('/contracts', { providerId, name: uniq('ct'), currency: 'EUR', startDate: '2026-01-01' }), 'ct');
const noActor = sql(`select string_agg(distinct action, ', ' order by action) from audit_events where "actorType"='HUMAN' and "actorId" is null`);
void accountId;
verdict(Object.values(out).includes(0) || noActor !== '', `audit events per successful write: ${JSON.stringify(out)}; HUMAN events without actor: ${noActor}`);
