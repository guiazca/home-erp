// Scenario F: hostile / malformed files. Preview only unless stated.
import { GENERIC, uiDefaultSelections } from '../repro/_lib.mjs';
import { session } from './session.mjs';

const ctx = await session(process.argv[2] ?? 'http://127.0.0.1:3343');
await ctx.rule('EXEMPLO', ctx.expense, 100).catch(() => {});
const eur = await ctx.account(`F-eur-${Date.now()}`, 'EUR', '0');
const brl = await ctx.account(`F-brl-${Date.now()}`, 'BRL', '0');
const show = (r) => `${r.date ?? '-'} ${r.amount ?? 'null'} ${r.verdict}${r.errors.length ? ' ERR' : ''} ${JSON.stringify(r.description)}`;

console.log('== amounts (preview parsedAmount) ==');
const values = ['1.234,56', '1 234,56', '1 234,56', '1.234', '1,234', '1,234.56', '12.50', '1234.56', '12,50', '-12,50', '12,50-', '(12,50)', 'R$ -12,50', '€ 12,50', '+12,50',
  '−12,50', '–12,50', '12,50 D', '12,50D', 'D 12,50', '12,50 DB', '-12,50 C', '1.5e3', '1E+03', '12,50 (2x)', 'REF 123', 'abc12def', '=1+2', '12..50', '1.23.456,00', '0,00', '12,5000001', '999999999999999,00', '- 12,50', 'CR 12,50', '12,50−'];
for (const sep of [',', '.']) {
  for (const v of values) {
    const r = await ctx.previewRaw(eur, `date;description;amount\n2026-10-01;CASO EXEMPLO;"${v}"`, { ...GENERIC, decimalSeparator: sep });
    const rec = r.json?.records?.[0];
    console.log(`sep=${sep} ${JSON.stringify(v).padEnd(24)} -> ${r.status >= 300 ? `${r.status} ${r.json?.detail}` : `${rec.amount}${rec.errors.length ? ' (error)' : ''}`}`);
  }
}

console.log('== dates ==');
for (const [fmt, v] of [['DMY', '31/02/2026'], ['DMY', '29/02/2028'], ['DMY', '29/02/2026'], ['DMY', '13/13/2026'], ['ISO', '2026-02-30'], ['DMY', '1/1/26'], ['DMY', '01/01/70'], ['DMY', '01/01/202'], ['DMY', '01/10/20261'], ['DMY', '01-10-2026 lixo'], ['ISO', '2026-10-011'], ['ISO', '10/01/2026'], ['MDY', '10/01/2026'], ['DMY', '10/01/2026'], ['MDY', '25/10/2026'], ['DMY', '20261001'], ['DMY', '01/10/0026'], ['DMY', '01/10/9999']]) {
  const r = await ctx.previewRaw(eur, `date;description;amount\n${v};CASO EXEMPLO;-1.00`, { ...GENERIC, dateFormat: fmt });
  const rec = r.json?.records?.[0];
  console.log(`${fmt} ${v.padEnd(18)} -> ${r.status >= 300 ? `${r.status} ${r.json?.detail}` : `${rec.date}${rec.errors.length ? ' (error)' : ''}`}`);
}

console.log('== structure ==');
const H = 'date;description;amount';
const cases = {
  empty: '', blanks: '\n\n\n', headerOnly: H, bom: `﻿${H}\n2026-10-01;A EXEMPLO;-1.00`,
  comma: 'date,description,amount\n2026-10-01,A EXEMPLO,-1.00', tab: 'date\tdescription\tamount\n2026-10-01\tA EXEMPLO\t-1.00', pipe: 'date|description|amount\n2026-10-01|A EXEMPLO|-1.00',
  crOnly: `${H}\r2026-10-01;A EXEMPLO;-1.00\r2026-10-02;B EXEMPLO;-2.00`,
  quotedSepNewline: `${H}\n2026-10-01;"A; com ""aspas""\ne quebra EXEMPLO";-1.00\n2026-10-02;B EXEMPLO;-2.00`,
  unterminatedQuote: `${H}\n2026-10-01;A EXEMPLO;-1.00\n2026-10-02;"B EXEMPLO;-2.00\n2026-10-03;C EXEMPLO;-3.00\n2026-10-04;D EXEMPLO;-4.00`,
  twoStrayQuotesLastCol: 'date;amount;description\n2026-10-01;-10.00;TV 55" EXEMPLO\n2026-10-02;-20.00;B EXEMPLO\n2026-10-03;-30.00;MONITOR 27" EXEMPLO\n2026-10-04;-40.00;D EXEMPLO',
  extraColumns: `${H}\n2026-10-01;A EXEMPLO;-1.00;lixo;mais`,
  truncated: `${H}\n2026-10-01;A EXEMPLO;-1.00\n2026-10-02;B EXE`,
  unquotedSepInDescription: `${H}\n2026-10-01;COMPRA EXEMPLO; REF 123;-45.00`,
  duplicateHeaders: 'date;description;amount;amount\n2026-10-01;A EXEMPLO;-1.00;999.00',
  missingColumn: 'date;text;amount\n2026-10-01;A;-1.00',
  html: '<html><body><table><tr><td>2026-10-01</td></tr></table></body></html>\n<p>x</p>',
  binary: 'PK\u0003\u0004\u0001\u0002;;;\nxx;\u0007;1',
  nulByte: `${H}\n2026-10-01;A\u0000B EXEMPLO;-1.00`,
  loneSurrogate: `${H}\n2026-10-01;A\ud800B EXEMPLO;-1.00`,
  formula: `${H}\n2026-10-01;=HYPERLINK("http://127.0.0.1/x") EXEMPLO;-1.00`,
  formulaQuoted: `${H}\n2026-10-01;"=1+2 EXEMPLO";-1.00`,
  longDescription: `${H}\n2026-10-01;${'X'.repeat(20000)} EXEMPLO;-1.00`,
  hugeAmount: `${H}\n2026-10-01;A EXEMPLO;-999999999999999999999.00`,
};
for (const [name, content] of Object.entries(cases)) {
  const r = await ctx.previewRaw(eur, content, name === 'missingColumn' ? GENERIC : GENERIC);
  if (r.status >= 300) console.log(`${name}: HTTP ${r.status} ${JSON.stringify(r.json?.detail ?? r.json?.errors)?.slice(0, 200)}`);
  else console.log(`${name}: total=${r.json.summary.total} errors=${r.json.summary.withErrors} warnings=${r.json.warnings.length}\n   ${r.json.records.slice(0, 5).map((x) => show(x).slice(0, 160)).join('\n   ')}`);
}

console.log('== debit/credit columns ==');
for (const [d, c] of [['10,00', ''], ['', '10,00'], ['10,00', '10,00'], ['-10,00', ''], ['', '-10,00'], ['0,00', '0,00'], ['abc', '10,00'], ['', '']]) {
  const r = await ctx.previewRaw(eur, `date;description;deb;cred\n2026-10-01;A EXEMPLO;${d};${c}`, { date: 'date', description: 'description', debit: 'deb', credit: 'cred', dateFormat: 'ISO', decimalSeparator: ',' });
  const rec = r.json.records[0];
  console.log(`debit=${JSON.stringify(d)} credit=${JSON.stringify(c)} -> ${rec.amount}${rec.errors.length ? ' (error)' : ''}`);
}

console.log('== size limits ==');
const big = (n, pad = '') => [H, ...Array.from({ length: n }, (_, i) => `2026-10-${String(1 + (i % 28)).padStart(2, '0')};L${i}${pad} EXEMPLO;-${i + 1}.00`)].join('\n');
for (const n of [5000, 5001, 20000]) {
  const content = big(n);
  const t = Date.now();
  const r = await ctx.previewRaw(eur, content, GENERIC);
  console.log(`rows=${n} chars=${content.length} -> ${r.status} ${r.status >= 300 ? JSON.stringify(r.json?.detail ?? r.json?.errors) : `total=${r.json.summary.total}`} ${Date.now() - t}ms`);
}
{
  const content = big(3000, 'Y'.repeat(400));
  const r = await ctx.previewRaw(eur, content, GENERIC);
  console.log(`rows=3000 chars=${content.length} -> ${r.status} ${r.json?.detail}`);
}

console.log('== bank layouts: rows in file vs rows shown ==');
const bank = async (name, content, account = brl) => {
  const r = await ctx.previewRaw(account, content, { date: 'x', description: 'y', amount: 'z' });
  if (r.status >= 300) return console.log(`${name}: HTTP ${r.status} ${r.json?.detail}`);
  console.log(`${name}: bank=${r.json.detectedBank?.code} total=${r.json.summary.total} errors=${r.json.summary.withErrors} warnings=${JSON.stringify(r.json.warnings)}\n   ${r.json.records.map(show).join('\n   ')}`);
};
const BBH = 'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento';
await bank('BB invalid/2-digit/ISO dates (4 movements in file)', [BBH, '01/10/2026,Compra,BOA EXEMPLO,1,"-1,00",Saída', '31/09/2026,Compra,DATA INVALIDA EXEMPLO,2,"-2,00",Saída', '02/10/26,Compra,ANO CURTO EXEMPLO,3,"-3,00",Saída', '2026-10-03,Compra,DATA ISO EXEMPLO,4,"-4,00",Saída'].join('\n'));
await bank('BB movement whose label starts with "Saldo" (2 movements)', [BBH, '01/10/2026,Compra,A EXEMPLO,1,"-1,00",Saída', '02/10/2026,Saldo Devedor - Cobranca de juros,EXEMPLO,2,"-7,00",Saída'].join('\n'));
await bank('BB D/C suffix on value', [BBH, '01/10/2026,Compra,DEBITO D EXEMPLO,1,"50,00 D",Saída', '01/10/2026,Compra,DEBITO D SEM TIPO EXEMPLO,2,"60,00 D",', '01/10/2026,Deposito,CREDITO C EXEMPLO,3,"70,00 C",Entrada'].join('\n'));
await bank('BB D suffix with balances', [BBH, '30/09/2026,Saldo Anterior,,0,"1.000,00",', '01/10/2026,Compra,DEBITO D EXEMPLO,1,"60,00 D",', '01/10/2026,S A L D O,,0,"940,00",'].join('\n'));
await bank('BB truncated line', [BBH, '01/10/2026,Compra,A EXEMPLO,1,"-1,00",Saída', '02/10/2026,Compra,B EX'].join('\n'));
await bank('BB unterminated quote', [BBH, '01/10/2026,Compra,A EXEMPLO,1,"-1,00",Saída', '02/10/2026,Compra,"B EXEMPLO,2,-2,00,Saída', '03/10/2026,Compra,C EXEMPLO,3,"-3,00",Saída'].join('\n'));
const BH = 'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)';
await bank('Bradesco invalid date and amount-less rows (3 movements)', [BH, '01/10/2026;A EXEMPLO;1;;1,00;', '31/09/2026;DATA INVALIDA EXEMPLO;2;;2,00;', '02/10/26;ANO CURTO EXEMPLO;3;;3,00;', 'Total;;;;;'].join('\n'));
await bank('Bradesco continuation line carries the payee', [BH, '01/10/2026;PIX ENVIADO;1;;1,00;', ';DES: FULANO EXEMPLO;;;;', '01/10/2026;PIX ENVIADO;;;5,00;', ';DES: BELTRANO EXEMPLO;;;;', 'Total;;;;;'].join('\n'));
await bank('Bradesco "Ultimos Lancamentos" section after Total (3 movements)', [BH, '01/10/2026;A EXEMPLO;1;;1,00;', 'Total;;;;1,00;', 'Últimos Lançamentos', BH, '02/10/2026;B EXEMPLO;2;;2,00;', '03/10/2026;C EXEMPLO;3;;3,00;', 'Total;;;;5,00;'].join('\n'));
await bank('Bradesco debit already negative, credit negative', [BH, '01/10/2026;A EXEMPLO;1;;-1,00;', '01/10/2026;B EXEMPLO;2;-2,00;;'].join('\n'));
const MIL = ['Moeda:;EUR', '', 'Data lançamento;Data valor;Descrição;Montante;Tipo;Saldo', '02-10-2026;02-10-2026;COMPRA EXEMPLO;-3.29;Débito;996.71', 'Saldo final;;;;;996.71'].join('\n');
const mil = async (name, account) => {
  const r = await ctx.previewRaw(account, MIL, { date: 'Data lançamento', description: 'Descrição', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: '.' });
  console.log(`${name}: ${r.status} total=${r.json?.summary?.total} errors=${r.json?.summary?.withErrors} warnings=${JSON.stringify(r.json?.warnings)}`);
  return r;
};
await mil('Millennium EUR file into EUR account', eur);
const mr = await mil('Millennium EUR file into BRL account', brl);
{
  const res = await ctx.confirm(mr.json.batchId, uiDefaultSelections(mr.json));
  const tx = (await ctx.movements(brl))[0];
  console.log('  confirm with UI defaults ->', res.imported, 'imported;', tx && `${tx.amount} ${tx.currency} "${tx.description}"`);
}
await bank('BB BRL file into EUR account', [BBH, '01/10/2026,Compra,A EXEMPLO,1,"-1,00",Saída'].join('\n'), eur);

console.log('== currency column ==');
{
  const r = await ctx.preview(eur, 'date;description;amount;cur\n2026-10-01;MOEDA ERRADA EXEMPLO;-10.00;USD', { ...GENERIC, currency: 'cur' });
  console.log(show(r.records[0]), r.records[0].currency, r.summary, r.warnings);
  const res = await ctx.confirm(r.batchId, ctx.selectAll(r.records));
  console.log('  confirm ->', JSON.stringify(res));
}

console.log('== getPreview keeps errors? ==');
{
  const r = await ctx.preview(eur, `${H}\n31/31/2026;SEM DATA EXEMPLO;-1.00\n2026-10-02;;-2.00`, GENERIC);
  const g = await ctx.api.ok('GET', `/imports/${r.batchId}/preview`);
  console.log('POST', r.records.map((x) => x.errors.length), 'GET', g.records.map((x) => `${x.errors.length} ${x.verdict}`));
  const res = await ctx.confirm(r.batchId, r.records.map((x) => ({ recordId: x.id, categoryId: ctx.expense })));
  console.log('  confirm lines with errors by API ->', JSON.stringify(res));
}
