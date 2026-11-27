// IMP-012: preview vs confirm comparison of descriptions.
import { world, csv, balance, ledger, must, log } from './lib.mjs';
const w = await world('i012');
const a = await w.preview(csv(['2026-10-02;COMPRA LOJA-QA, LDA.;-45.00']));
must(await w.confirm(a.batchId, [{ recordId: a.records[0].id, categoryId: w.exp }]));
const b = await w.preview(csv(['2026-10-02;COMPRA LOJA QA LDA;-45.00']));
log('punctuation-only change: preview', b.records[0].verdict, b.records[0].duplicateReason);
log('API confirm without flag:', must(await w.confirm(b.batchId, [{ recordId: b.records[0].id, categoryId: w.exp }])), balance(w.bank));
const v = await world('i012b');
const p = await v.preview(csv(['2026-10-02;Кофе;-5.00', '2026-10-02;Аптека;-5.00', '2026-10-02;超市;-5.00', '2026-10-02;***;-5.00']));
log('non-Latin / symbol-only in one file:', p.records.map((r) => [r.description, r.verdict, r.duplicateReason]), p.summary);
const c = await v.preview(csv(['2026-10-09;Кофе;-5.00'])); must(await v.confirm(c.batchId, [{ recordId: c.records[0].id, categoryId: v.exp }]));
const d = await v.preview(csv(['2026-10-09;Аптека;-5.00']));
log('different non-Latin text, later file:', d.records[0].verdict, d.records[0].duplicateReason);
log('API confirm without flag (server rule):', must(await v.confirm(d.batchId, [{ recordId: d.records[0].id, categoryId: v.exp }])), balance(v.bank));
