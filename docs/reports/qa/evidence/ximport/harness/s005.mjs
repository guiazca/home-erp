// IMP-005 / IMP-006: amount parsing.
import { world, csv, MAP, short, log, must, balance, ledger } from './lib.mjs';
const w = await world('i005');
const show = async (label, rows, mapping = MAP, header) => {
  const p = await w.preview(csv(rows, header), w.bank, mapping);
  log(label, p.records.map((r) => `${r.description} => ${r.amount} ${r.verdict}${r.errors.length ? ' ERR' : ''}`), p.warnings);
  return p;
};
const c = await show('dot file, comma setting:', ['2026-10-01;A;-12.50', '2026-10-02;B;1,234.56', '2026-10-03;C;-1234.5'], { ...MAP, decimalSeparator: ',' });
log(must(await w.confirm(c.batchId, c.records.filter((r) => !r.errors.length).map((r) => ({ recordId: r.id, categoryId: r.amount.startsWith('-') ? w.exp : w.inc })))), ledger(w.bank));
await show('comma file, dot setting:', ['2026-10-11;D;-12,50', '2026-10-12;E;-1.234,56', '2026-10-13;F;1.234'], MAP);
await show('IMP-006 cases (dot):', [
  '2026-09-01;UNICODE MINUS;−12.50', '2026-09-02;SUFFIX D;12.50 D', '2026-09-03;SCI;1.5e3', '2026-09-04;EN DASH;–12.50', '2026-09-05;DB suffix;12.50DB', '2026-09-06;LETTERS;12abc50', '2026-09-07;PERCENT;5%', '2026-09-08;DATEASAMOUNT;02/10/2026'], MAP);
await show('IMP-006 comma:', ['2026-08-01;UNICODE MINUS C;−12,50', '2026-08-02;SUFFIX D C;12,50 D'], { ...MAP, decimalSeparator: ',' });
await show('IMP-006 extra ; in description:', ['2026-07-01;LOJA QA; LOTE 123;-45.00'], MAP);
await show('IMP-006 repeated amount column:', ['2026-06-01;X;-45.00;999.00'], MAP, 'Date;Description;Amount;Amount');
