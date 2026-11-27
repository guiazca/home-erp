// IMP-020: pairing candidates only look at the 2000 newest movements of the window.
import { world, must, log, sql } from './lib.mjs';
const w = await world('i020');
const other = await w.account('Poupanca QA', 'SAVINGS');
const today = new Date(); const iso = (d) => new Date(today.getTime() - d * 86_400_000).toISOString().slice(0, 10);
must(await w.c.post('/transactions/expense', { accountId: w.bank, categoryId: w.exp, amount: '333.33', currency: 'EUR', date: iso(40), description: 'TRF SAIDA QA' }));
must(await w.c.post('/transactions/income', { accountId: other, categoryId: w.inc, amount: '333.33', currency: 'EUR', date: iso(40), description: 'TRF ENTRADA QA' }));
const filler = must(await w.c.post('/transactions/expense', { accountId: w.bank, categoryId: w.exp, amount: '0.01', currency: 'EUR', date: iso(1), description: 'ENCHIMENTO' })).id;
const find = async () => { const r = must(await w.c.get(`/transfers/candidates?from=${iso(60)}&to=${iso(0)}`)); return { pairs: r.candidates.filter((c) => c.debit.amount.startsWith('-333.33')).length, keys: Object.keys(r) }; };
log('before filler', await find());
const clone = (n) => sql(`with src as (select * from transactions where id='${filler}'), ids as (select gen_random_uuid() as id, g from generate_series(1,${n}) g),
 t as (insert into transactions select (jsonb_populate_record(null::transactions, to_jsonb(src) || jsonb_build_object('id', ids.id, 'idempotencyKey', null, 'importedRecordId', null))).* from src, ids returning id)
 insert into postings select (jsonb_populate_record(null::postings, to_jsonb(p) || jsonb_build_object('id', gen_random_uuid(), 'transactionId', t.id))).* from t, postings p where p."transactionId"='${filler}';`);
clone(1996); log('with 1999 movements in window', sql(`select count(*) from transactions t join postings p on p."transactionId"=t.id where p."accountId" in ('${w.bank}','${other}') and t.status<>'CANCELLED'`), await find());
clone(3); log('with 2002 movements in window', await find());
log('narrow window around the pair', must(await w.c.get(`/transfers/candidates?from=${iso(45)}&to=${iso(35)}`)).candidates.length);
