// IMP-010 (API side) and IMP-011.
import { world, csv, balance, ledger, must, log, short } from './lib.mjs';
const w = await world('i010');
const man = must(await w.c.post('/transactions/expense', { accountId: w.bank, categoryId: w.exp, amount: '45.00', currency: 'EUR', date: '2026-10-02', description: 'Jantar manual QA' }));
const p = await w.preview(csv(['2026-10-03;REST QA 123;-45.00']));
log('IMP-010 preview', p.records[0].verdict, p.records[0].linkCandidate);
log('API link works:', must(await w.confirm(p.batchId, [{ recordId: p.records[0].id, linkToTransactionId: p.records[0].linkCandidate.transactionId }])), balance(w.bank));
// IMP-011: the server suggests linking to a movement that already holds a line of this account
const v = await world('i011');
const a = await v.preview(csv(['2026-10-02;LOJA UM QA;-45.00']));
must(await v.confirm(a.batchId, [{ recordId: a.records[0].id, categoryId: v.exp }]));
const b = await v.preview(csv(['2026-10-03;LOJA OUTRO TEXTO QA;-45.00']));
log('IMP-011 preview suggests', b.records[0].verdict, b.records[0].linkCandidate);
log('follow suggestion ->', must(await v.confirm(b.batchId, [{ recordId: b.records[0].id, linkToTransactionId: b.records[0].linkCandidate.transactionId }])), balance(v.bank));
// other silent skips
const c = await v.preview(csv(['2026-09-01;SEM CATEGORIA;-1.00', 'xx;DATA MA;-2.00', '2026-09-03;LOJA UM QA;-3.00']));
log('no category / error row / unknown record id ->', must(await v.confirm(c.batchId, [{ recordId: c.records[0].id }, { recordId: c.records[1].id, categoryId: v.exp }, { recordId: '00000000-0000-7000-8000-000000000000', categoryId: v.exp }])));
