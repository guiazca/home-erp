// Traceability, audit trail, stored original file and cross-household ids.
// usage: node harness/scenarioIso.mjs <base> <db>
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { createApi, wrap, genericCsv, GENERIC } from '../repro/_lib.mjs';
import { session } from './session.mjs';

const base = process.argv[2] ?? 'http://127.0.0.1:3343';
const db = process.argv[3] ?? 'imp';
const sql = (q) => execFileSync('docker', ['exec', 'home-erp-qa-import-pg', 'psql', '-U', 'qa', '-d', db, '-Atc', q]).toString().trim();
const A = await session(base);
await A.rule('EXEMPLO', A.expense, 100).catch(() => {});

// second household: the instance admin (first user) opens registration
const open = await A.api.raw('PATCH', '/instance/registration', { open: true });
console.log('open registration', open.status);
const bApi = createApi(base);
await bApi.ok('POST', '/auth/register', { email: `other-${Date.now()}@example.test`, password: 'synthetic-password-123', displayName: 'Other Synthetic' });
const B = await wrap(bApi);
await A.api.raw('PATCH', '/instance/registration', { open: false });

const accA = await A.account(`iso-A-${Date.now()}`, 'EUR', '100');
const accB = await B.account('iso-B', 'EUR', '100');
const content = genericCsv([{ date: '2026-10-01', description: 'ISO EXEMPLO', amount: '-9.00' }]) + '\r\n';
const pa = await A.preview(accA, content, GENERIC, '../../etc/passwd.csv');
const pb = await B.preview(accB, content, GENERIC);
console.log('same content in another household is NOT flagged:', pb.records[0].verdict, pb.warnings.length);
const bTx = await B.expenseTx(accB, '9.00', '2026-10-01', 'b manual');
const recA = pa.records[0].id; const recB = pb.records[0].id;
const show = (label, r) => console.log(`  ${label}: ${r.status} ${JSON.stringify(r.json?.detail ?? r.json)}`);
show('B previews account of A', await B.previewRaw(accA, content, GENERIC));
show('B reads preview of A', await B.api.raw('GET', `/imports/${pa.batchId}/preview`));
show('B confirms batch of A', await B.confirmRaw(pa.batchId, [{ recordId: recA, categoryId: B.expense }]));
show('A confirms with record id of B', await A.confirmRaw((await A.preview(accA, content, GENERIC)).batchId, [{ recordId: recB, categoryId: A.expense }]));
const p2 = await A.preview(accA, content, GENERIC);
show('A uses category of B', await A.confirmRaw(p2.batchId, [{ recordId: p2.records[0].id, categoryId: B.expense }]));
show('A links to transaction of B', await A.confirmRaw(p2.batchId, [{ recordId: p2.records[0].id, linkToTransactionId: bTx.id }]));
const cardA = await A.card(`iso-card-${Date.now()}`);
const cardB = await B.card('iso-card-B');
const pc = await A.preview(cardA.accountId, genericCsv([{ date: '2026-10-01', description: 'PAGAMENTO ISO', amount: '9.00' }]), GENERIC);
show('A card payment from bank account of B', await A.confirmRaw(pc.batchId, [{ recordId: pc.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: accB, allowExcess: true }]));
const bst = (await (async () => { await B.confirm((await B.preview(cardB.accountId, genericCsv([{ date: '2026-10-01', description: 'X EXEMPLO', amount: '-1.00' }]), GENERIC)).batchId, []); return B.api.ok('GET', `/cards/${cardB.cardId}/statements`); })());
show('A card payment on a foreign statement id', await A.confirmRaw(pc.batchId, [{ recordId: pc.records[0].id, cardLine: 'PAYMENT', paymentFromAccountId: accA, statementId: bst[0]?.id ?? '00000000-0000-7000-8000-000000000000' }]));
console.log('B account untouched:', await B.balance(accB), (await B.movements(accB)).length, '| B history rows', (await B.api.ok('GET', '/imports')).length);

console.log('== original file, raw rows, audit');
const row = sql(`select f.sha256, f."sizeBytes", f."originalName", f."storageKey" from import_batches b join file_objects f on f.id=b."fileId" where b.id='${pa.batchId}'`).split('|');
const find = (dir, name) => { for (const e of readdirSync(dir)) { const p = join(dir, e); if (statSync(p).isDirectory()) { const f = find(p, name); if (f) return f; } else if (e.startsWith(name)) return p; } return null; };
const stored = find(new URL('../files', import.meta.url).pathname, row[3]);
console.log('  stored file found:', !!stored, 'sha256 equals content:', stored && createHash('sha256').update(readFileSync(stored)).digest('hex') === createHash('sha256').update(content, 'utf8').digest('hex'), 'name kept as metadata only:', row[2]);
const brl = await A.account(`iso-brl-${Date.now()}`, 'BRL', '0');
const BB = 'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento,Extra\n01/10/2026,Compra,LOJA EXEMPLO,123,"1,00",Saída,coluna extra';
const pbb = await A.preview(brl, BB, { date: 'x', description: 'y', amount: 'z' });
console.log('  BB rawData stored:', sql(`select "rawData" from imported_records where "batchId"='${pbb.batchId}'`));
const pd = await A.preview(accA, 'date;description;amount;amount\n2026-10-01;DUP HEADER;-1.00;-999.00;extra', GENERIC);
console.log('  duplicate-header rawData:', sql(`select "rawData" from imported_records where "batchId"='${pd.batchId}'`));
const p3 = await A.preview(accA, genericCsv([{ date: '2026-10-02', description: 'AUDIT EXEMPLO', amount: '-3.00' }]), GENERIC);
await A.confirm(p3.batchId, A.selectAll(p3.records));
console.log('  audit actions for batch:', sql(`select string_agg(action, ',') from audit_events where "entityId"='${p3.batchId}'`));
console.log('  audit actions for movement:', sql(`select string_agg(a.action||' actor='||(a."actorId" is not null), ',') from audit_events a join transactions t on t.id=a."entityId" join imported_records r on r.id=t."importedRecordId" where r."batchId"='${p3.batchId}'`));
console.log('  movement provenance:', sql(`select t.provenance, t."idempotencyKey" = 'import:'||r.id, (select count(*) from reconciliation_matches m where m."transactionId"=t.id) from transactions t join imported_records r on r.id=t."importedRecordId" where r."batchId"='${p3.batchId}'`));
console.log('  duplicate verdicts persisted (isDuplicate true / duplicateOfId set):', sql(`select count(*) filter (where "isDuplicate"), count("duplicateOfId") from imported_records`));
const upd = (() => { try { return sql(`update imported_records set "rawData"='{}' where "batchId"='${p3.batchId}' returning 'DB ALLOWS UPDATE OF rawData (immutability only by application)'`); } catch (e) { return `refused by database: ${String(e.stderr ?? e).slice(0, 120)}`; } })();
console.log('  ', upd);
console.log('== whole-database invariants');
console.log('  unbalanced transaction/currency groups:', sql(`select count(*) from (select "transactionId" from postings group by "transactionId",currency having sum(amount)<>0) x`));
console.log('  active movement lines claimed twice by one account:', sql(`
  with lines as (
    select t.id tx, b."accountId" acc, r.id rec from transactions t join imported_records r on r.id=t."importedRecordId" join import_batches b on b.id=r."batchId" where t.status<>'CANCELLED'
    union select t.id, b."accountId", r.id from imported_record_links l join transactions t on t.id=l."transactionId" join imported_records r on r.id=l."importedRecordId" join import_batches b on b.id=r."batchId" where t.status<>'CANCELLED')
  select count(*) from (select tx, acc from lines group by tx, acc having count(distinct rec)>1) x`));
console.log('  postings currency different from account currency:', sql(`select count(*) from postings p join financial_accounts a on a.id=p."accountId" where p.currency<>a.currency`));
