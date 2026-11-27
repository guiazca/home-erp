// T2 (XCI-002): a double quote inside an UNQUOTED field merges several file lines into one record.
// usage: node T2.mjs <apiBaseUrl>   (fresh empty database)
import { hardTimeout, base, must, setup, bankAccount, accountBalance, upload, confirm, batchStatus, brief, out, MAP, finish } from '../lib/h.mjs';
hardTimeout();
const { c, expense } = await setup(base(), 't2');
let n = 0;
async function show(label, content, mapping = MAP, currency = 'EUR') {
  const acc = await bankAccount(c, `Conta ${++n}`, currency);
  const p = await upload(c, acc, content, mapping);
  console.log(`\n--- ${label}\nfile (${content.trimEnd().split('\n').length} text lines): ${JSON.stringify(content)}`);
  out('preview', brief(p.records)); out('summary', p.summary); out('warnings', p.warnings); out('detectedBank', p.detectedBank);
  return { p, acc };
}
// V1: two inch marks, order date;description;amount. Expected 4 movements: -300.00, -1.50, -2.00, -200.00 (+ -9.99 control line)
const v1 = await show('V1 two inch marks', 'date;description;amount\n10/10/2026;TV 32" LED;-300,00\n11/10/2026;CAFE;-1,50\n12/10/2026;PAO;-2,00\n13/10/2026;MONITOR 27" ;-200,00\n14/10/2026;AGUA;-9,99\n');
const before = await accountBalance(c, v1.acc);
const res = must(await confirm(c, v1.p.batchId, v1.p.records.filter((r) => !r.errors.length).map((r) => ({ recordId: r.id, categoryId: expense }))));
const after = await accountBalance(c, v1.acc);
out('V1 confirm', res); out('V1 balance', [before, after]); out('V1 batch', await batchStatus(c, v1.p.batchId));
// V2: amount BEFORE description (date;amount;description), ONE inch mark: the rest of the file disappears into one valid record.
const v2 = await show('V2 one inch mark, description last', 'date;amount;description\n10/10/2026;-300,00;TV 32" LED\n11/10/2026;-1,50;CAFE\n12/10/2026;-2,00;PAO\n13/10/2026;-9,99;AGUA\n');
// V3: one inch mark, description in the middle: one error row, following lines vanish from the preview.
await show('V3 one inch mark, description middle', 'date;description;amount\n09/10/2026;CAFE;-1,00\n10/10/2026;TV 32" LED;-300,00\n11/10/2026;CAFE;-1,50\n12/10/2026;PAO;-2,00\n');
// CONTROL: properly quoted and escaped field keeps every line.
const ok = await show('CONTROL RFC 4180 escaped quote', 'date;description;amount\n10/10/2026;"TV 32"" LED";-300,00\n11/10/2026;CAFE;-1,50\n13/10/2026;"MONITOR 27""";-200,00\n');
// Bank readers: do their checks notice?
await show('Millennium layout with Saldo column', 'Conta:;000\nMoeda:;EUR\nData lançamento;Data valor;Descrição;Montante;Saldo\n10-10-2026;10-10-2026;TV 32" LED;-300.00;700.00\n11-10-2026;11-10-2026;CAFE;-1.50;698.50\n12-10-2026;12-10-2026;PAO;-2.00;696.50\n13-10-2026;13-10-2026;MONITOR 27" ;-200.00;496.50\n14-10-2026;14-10-2026;AGUA;-9.99;486.51\n', { date: 'Data lançamento', description: 'Descrição', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: '.' });
await show('Bradesco layout', 'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)\n01/10/2026;SALDO ANTERIOR;;;;1.000,00\n10/10/2026;TV 32" LED;11;;300,00;700,00\n11/10/2026;CAFE;12;;1,50;698,50\n13/10/2026;MONITOR 27" ;13;;200,00;498,50\n14/10/2026;AGUA;14;;9,99;488,51\nTotal;;;;;\n', MAP, 'BRL');
await show('Millennium, merged record NOT on the first data row (control: balance check can fire)', 'Conta:;000\nMoeda:;EUR\nData lançamento;Data valor;Descrição;Montante;Saldo\n09-10-2026;09-10-2026;CAFE;-1.00;1000.00\n10-10-2026;10-10-2026;TV 32" LED;-300.00;700.00\n11-10-2026;11-10-2026;CAFE;-1.50;698.50\n13-10-2026;13-10-2026;MONITOR 27" ;-200.00;498.50\n14-10-2026;14-10-2026;AGUA;-9.99;488.51\n', { date: 'Data lançamento', description: 'Descrição', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: '.' });
await show('Banco do Brasil, text unquoted and values quoted (as the repository fixture)', 'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento\n10/10/2026,Compra,TV 32" LED,1,"-300,00",Saída\n11/10/2026,Compra,CAFE,2,"-1,50",Saída\n13/10/2026,Compra,MONITOR 27" ,3,"-200,00",Saída\n', MAP, 'BRL');
const r1 = v1.p.records[0];
const defect = v1.p.records.length < 5 && r1.errors.length === 0 && v1.p.warnings.length === 0;
finish(defect, `V1: 5 data lines -> ${v1.p.records.length} records; first record date=${r1.date} amount=${r1.amount} (line 1 amount is -300.00), errors=${r1.errors.length}, warnings=${v1.p.warnings.length}; V2: 4 data lines -> ${v2.p.records.length} record(s)`);
