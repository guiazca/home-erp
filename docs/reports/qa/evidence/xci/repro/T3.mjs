// T3 (XCI-003): a lone CR is deleted by the parser: two lines are glued, an amount changes and a movement is lost.
// usage: node T3.mjs <apiBaseUrl>   (fresh empty database)
import { hardTimeout, base, must, setup, bankAccount, accountBalance, upload, confirm, batchStatus, brief, out, MAP, finish } from '../lib/h.mjs';
hardTimeout();
const { c, expense } = await setup(base(), 't3');
let n = 0;
async function show(label, content, mapping = MAP, currency = 'EUR') {
  const acc = await bankAccount(c, `Conta ${++n}`, currency);
  const r = await c.post('/imports', { accountId: acc, filename: 'qa.csv', content, mapping });
  console.log(`\n--- ${label}\nfile: ${JSON.stringify(content)}`);
  if (r.status >= 300) { out('refused', [r.status, r.json?.detail]); return { acc, p: null }; }
  out('preview', brief(r.json.records)); out('warnings', r.json.warnings);
  return { acc, p: r.json };
}
const H = 'date;description;amount';
const L = ['10/10/2026;CAFE;-10,00', '11/10/2026;PAO;-5,00', '12/10/2026;AGUA;-2,00'];
// V1: LF file where ONE line break is a lone CR (between data lines 1 and 2).
const v1 = await show('V1 LF file with one lone CR, amount is the last column', `${H}\n${L[0]}\r${L[1]}\n${L[2]}\n`);
const before = await accountBalance(c, v1.acc);
const res = must(await confirm(c, v1.p.batchId, v1.p.records.filter((r) => !r.errors.length).map((r) => ({ recordId: r.id, categoryId: expense }))));
const after = await accountBalance(c, v1.acc);
out('V1 confirm', res); out('V1 balance (expected 5000 - 17.00 = 4983.00)', [before, after]); out('V1 batch', await batchStatus(c, v1.p.batchId));
await show('V2 same with CRLF elsewhere (one CRLF replaced by CR)', `${H}\r\n${L[0]}\r${L[1]}\r\n${L[2]}\r\n`);
await show('V3 dot decimal, DMY slash dates', 'date;description;amount\n10/10/2026;CAFE;-10.00\r11/10/2026;PAO;-5.00\n', { ...MAP, decimalSeparator: '.' });
await show('V4 ISO dates (the dashes of the glued date are stripped too)', 'date;description;amount\n2026-10-10;CAFE;-10,00\r2026-10-11;PAO;-5,00\n2026-10-12;AGUA;-2,00\n', { ...MAP, dateFormat: 'ISO' });
await show('V5 a balance column after the amount: amount intact, next line vanishes', 'date;description;amount;balance\n10/10/2026;CAFE;-10,00;990,00\r11/10/2026;PAO;-5,00;985,00\n12/10/2026;AGUA;-2,00;983,00\n');
await show('V6 Millennium layout, lone CR', 'Conta:;000\nMoeda:;EUR\nData lançamento;Data valor;Descrição;Montante;Saldo\n09-10-2026;09-10-2026;LUZ;-1.00;1000.00\n10-10-2026;10-10-2026;CAFE;-10.00;990.00\r11-10-2026;11-10-2026;PAO;-5.00;985.00\n12-10-2026;12-10-2026;AGUA;-2.00;983.00\n', { date: 'Data lançamento', description: 'Descrição', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: '.' });
await show('V7 Bradesco layout, lone CR (control: balance check)', 'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)\n01/10/2026;SALDO ANTERIOR;;;;1.000,00\n10/10/2026;CAFE;11;;10,00;990,00\r11/10/2026;PAO;12;;5,00;985,00\n12/10/2026;AGUA;13;;2,00;983,00\nTotal;;;;;\n', MAP, 'BRL');
await show('V8 Banco do Brasil layout, lone CR', 'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento\n10/10/2026,Compra,CAFE,1,"-10,00",Saída\r11/10/2026,Compra,PAO,2,"-5,00",Saída\n12/10/2026,Compra,AGUA,3,"-2,00",Saída\n', MAP, 'BRL');
await show('CONTROL LF', `${H}\n${L.join('\n')}\n`);
await show('CONTROL CRLF', `${H}\r\n${L.join('\r\n')}\r\n`);
await show('CONTROL CR CR LF', `${H}\r\r\n${L.join('\r\r\n')}\r\r\n`);
await show('CONTROL mixed LF and CRLF', `${H}\r\n${L[0]}\n${L[1]}\r\n${L[2]}`);
await show('MIX CR-only file (classic Mac)', `${H}\r${L.join('\r')}\r`);
await show('MIX LF header, CR-only body', `${H}\n${L.join('\r')}\r`);
const amounts = v1.p.records.map((r) => r.amount);
const defect = v1.p.records.length === 2 && v1.p.records[0].errors.length === 0 && Number(amounts[0]) !== -10;
finish(defect, `V1: 3 data lines -> ${v1.p.records.length} records, amounts ${JSON.stringify(amounts)}, balance ${before} -> ${after}`);
