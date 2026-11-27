// IMP-002: repeated bank external id inside one file; reused id on a different movement.
import { world, csv, MAP, balance, ledger, short, log, must } from './lib.mjs';
const w = await world('i002');
const M = { ...MAP, externalId: 'Id' };
const H = 'Date;Description;Amount;Id';
const A = csv(['2026-10-02;PADARIA QA;-3.00;X1', '2026-10-03;FARMACIA QA;-12.00;X1', '2026-10-04;GASOLINA QA;-40.00;X1'], H);
const p = await w.preview(A, w.bank, M);
log('preview', short(p.records), p.summary, p.warnings);
log('confirm (3 selected, as UI would for NEW)', must(await w.confirm(p.batchId, p.records.map((r) => ({ recordId: r.id, categoryId: w.exp })))));
log('ledger', ledger(w.bank), balance(w.bank));
const B = csv(['2026-11-20;COMPLETAMENTE DIFERENTE;-999.99;X1'], H);
const q = await w.preview(B, w.bank, M);
log('preview B', q.records.map((r) => [r.verdict, r.duplicateReason]));
log('confirm B, no flag', must(await w.confirm(q.batchId, [{ recordId: q.records[0].id, categoryId: w.exp }])), balance(w.bank));
const q2 = await w.preview(B, w.bank, M);
log('confirm B, separateMovement (what UI sends when an EXACT row is ticked)', must(await w.confirm(q2.batchId, [{ recordId: q2.records[0].id, categoryId: w.exp, separateMovement: true }])), balance(w.bank));
