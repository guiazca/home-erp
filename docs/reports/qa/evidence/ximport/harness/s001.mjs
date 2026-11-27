// IMP-001: second legitimate identical purchase in an overlapping statement.
import { world, csv, balance, ledger, short, log, must, sql } from './lib.mjs';
const w = await world('i001');
await w.rule('CAFE');
const A = csv(['2026-10-02;CAFE FICTICIO;-2.50']);
const B = csv(['2026-10-02;CAFE FICTICIO;-2.50', '2026-10-02;CAFE FICTICIO;-2.50', '2026-10-03;OUTRA COISA;-10.00']);
const pa = await w.preview(A);
log('A confirm', must(await w.confirm(pa.batchId, [{ recordId: pa.records[0].id, categoryId: w.exp }])));
for (const [label, pick, sep] of [['UI: tick both (separateMovement)', [0, 1], true], ['UI: tick one (second)', [1], true], ['UI: tick one (first)', [0], true], ['API: both without separateMovement', [0, 1], false], ['API: only second w/o flag', [1], false], ['API: only first w/o flag', [0], false]]) {
  const v = await world('i001v');
  const p1 = await v.preview(A);
  must(await v.confirm(p1.batchId, [{ recordId: p1.records[0].id, categoryId: v.exp }]));
  const p2 = await v.preview(B);
  if (label.startsWith('UI: tick both')) log('preview B', short(p2.records), p2.warnings, p2.summary);
  const r = must(await v.confirm(p2.batchId, pick.map((i) => ({ recordId: p2.records[i].id, categoryId: v.exp, ...(sep ? { separateMovement: true } : {}) }))));
  const coffees = ledger(v.bank).filter((x) => x[3] === 'CAFE FICTICIO').length;
  log(label, r, 'coffees in ledger =', coffees, 'balance', balance(v.bank));
}
