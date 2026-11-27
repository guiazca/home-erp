// IMP-003: stray double quotes in unquoted fields.
import { world, csv, balance, ledger, short, log, must } from './lib.mjs';
const w = await world('i003');
const A = csv(['2026-10-01;TV 55" QA;-500.00', '2026-10-02;MERCADO QA;-20.00', '2026-10-03;CABO 2" QA;-5.00', '2026-10-04;CAFE QA;-1.00']);
const p = await w.preview(A);
log('two quotes: preview', short(p.records), p.summary, p.warnings);
log('confirm all NEW', must(await w.confirm(p.batchId, p.records.filter((r) => r.verdict === 'NEW' && !r.errors.length).map((r) => ({ recordId: r.id, categoryId: w.exp })))), ledger(w.bank), balance(w.bank));
const B = csv(['2026-10-01;ECRA 27" QA;-300.00', '2026-10-02;MERCADO B;-20.00', '2026-10-03;CAFE B;-1.00']);
const r = await w.upload(B); log('single quote:', r.status, r.json.records ? short(r.json.records) : r.json.detail, r.json.warnings);
// amount column BEFORE description: what happens to the merged row?
const C = csv(['2026-10-01;-500.00;TV 55" QA', '2026-10-02;-20.00;MERCADO C', '2026-10-03;-5.00;CABO 2" C', '2026-10-04;-1.00;CAFE C'], 'Date;Amount;Description');
const q = await w.preview(C);
log('description last:', short(q.records), q.summary, q.warnings);
