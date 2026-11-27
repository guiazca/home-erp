import { world, csv, short, log, must, balance } from './lib.mjs';
const w = await world('i003b');
const C = csv(['2026-10-01;-500.00;TV 55" QA', '2026-10-02;-20.00;MERCADO C', '2026-10-03;-5.00;PADARIA C', '2026-10-04;-1.00;CAFE C'], 'Date;Amount;Description');
const q = await w.preview(C);
log('ONE stray quote, description last:', short(q.records), q.summary, q.warnings);
log(must(await w.confirm(q.batchId, q.records.map((r) => ({ recordId: r.id, categoryId: w.exp })))), balance(w.bank));
