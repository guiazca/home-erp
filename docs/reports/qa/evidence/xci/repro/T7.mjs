// T7 (XCI-007): the Banco do Brasil and Bradesco readers discard lines without recording them.
// usage: node T7.mjs <apiBaseUrl>   (fresh empty database). Uses read-only SQL on my own throwaway database for evidence when available.
import { hardTimeout, base, must, setup, bankAccount, upload, brief, out, sql, MAP, finish } from '../lib/h.mjs';
hardTimeout();
const { c } = await setup(base(), 't7');
let n = 0; const results = {};
async function show(label, lines, { marker } = {}) {
  const content = lines.join('\n');
  const acc = await bankAccount(c, `Conta ${++n}`, 'BRL');
  const r = await c.post('/imports', { accountId: acc, filename: 'qa.csv', content, mapping: MAP });
  console.log(`\n--- ${label}`); lines.forEach((l, i) => console.log(`  ${String(i + 1).padStart(2)} ${l}`));
  if (r.status >= 300) { out('refused', [r.status, r.json?.detail]); results[label] = { refused: true }; return; }
  const p = r.json;
  out('records', brief(p.records).map((x) => [x.line, x.date, x.amount, x.description]));
  out('summary.total', p.summary.total); out('warnings', p.warnings);
  let stored = null, markerStored = null;
  try {
    stored = Number(sql(`select count(*) from imported_records where "batchId"='${p.batchId}'`));
    if (marker) markerStored = Number(sql(`select count(*) from imported_records where "batchId"='${p.batchId}' and ("rawData"::text like '%${marker}%')`));
  } catch { /* evidence only */ }
  out('rows stored in imported_records / rows containing the dropped marker', [stored, markerStored]);
  results[label] = { n: p.records.length, warnings: p.warnings.length, markerStored, text: JSON.stringify(p.records) };
}
const BBH = 'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento';
const bb = (extra, balances = true) => [BBH, ...(balances ? ['01/10/2026,Saldo Anterior,,0,"1.000,00",'] : []), '02/10/2026,Pix - Enviado,LOJA EXEMPLO,111,"-100,00",Saída', ...extra, '03/10/2026,Depósito,SALARIO FICTICIO,0,"500,00",Entrada', ...(balances ? ['03/10/2026,S A L D O,,0,"1.330,00",'] : [])];
await show('BB-1 movement with two-digit year, with balances', bb(['02/10/26,Compra,MARCADORX,222,"-70,00",Saída']), { marker: 'MARCADORX' });
await show('BB-2 movement with two-digit year, no balance lines', bb(['02/10/26,Compra,MARCADORX,222,"-70,00",Saída'], false), { marker: 'MARCADORX' });
await show('BB-3 movement with empty date, no balance lines', bb([',Compra,MARCADORX,222,"-70,00",Saída'], false), { marker: 'MARCADORX' });
await show('BB-4 movement with impossible date 31/09, no balance lines', bb(['31/09/2026,Compra,MARCADORX,222,"-70,00",Saída'], false), { marker: 'MARCADORX' });
await show('BB-5 dated movement whose label starts with "Saldo", no balance lines', bb(['02/10/2026,Saldo devedor cobrado,MARCADORX,222,"-70,00",Saída'], false), { marker: 'MARCADORX' });
await show('BB-CONTROL the documented balance lines only', bb(['02/10/2026,Compra,LOJA B,222,"-70,00",Saída']));
const BRH = ['Extrato de: Ag: 0000 | Conta: 0000000-0', 'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)', '01/10/2026;SALDO ANTERIOR;;;;1.000,00'];
const m1 = '02/10/2026;PIX ENVIADO;11;;100,00;900,00';
const m3 = '05/10/2026;SALARIO FICTICIO;13;500,00;;1.330,00';
await show('BR-1 continuation line (description complement, no date, no values)', [...BRH, m1, ';DES: MARCADORX FICTICIO;;;;', 'Total;;;;;'], { marker: 'MARCADORX' });
await show('BR-2 movement row without date between two dated rows (balance check can notice)', [...BRH, m1, ';MARCADORX;12;;70,00;830,00', m3, 'Total;;;;;'], { marker: 'MARCADORX' });
await show('BR-3 movement row without date as the LAST movement', [...BRH, m1, ';MARCADORX;12;;70,00;830,00', 'Total;;;;;'], { marker: 'MARCADORX' });
await show('BR-4 two-digit year as the last movement', [...BRH, m1, '05/10/26;MARCADORX;12;;70,00;830,00', 'Total;;;;;'], { marker: 'MARCADORX' });
await show('BR-5 second table after the "Total" row', [...BRH, m1, 'Total;;;;100,00;', 'Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)', '06/10/2026;MARCADORX;14;;70,00;830,00', 'Total;;;;70,00;'], { marker: 'MARCADORX' });
await show('BR-CONTROL-6 periodic-entries section after the footer (excluded by design)', [...BRH, m1, 'Os dados acima têm como base o processamento', 'Lançamentos periódicos', '06/10/2026;MARCADORX;14;;70,00;830,00'], { marker: 'MARCADORX' });
await show('BR-7 every date with two-digit year', ['Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)', '02/10/26;PIX;11;;100,00;900,00']);
await show('BR-CONTROL generic reader keeps an unreadable date as an error row', ['date;description;amount', '31/09/2026;MARCADORX;-70,00'], { marker: 'MARCADORX' });
const silent = Object.entries(results).filter(([k, v]) => !/CONTROL/.test(k) && !v.refused && !v.text.includes('MARCADORX') && v.warnings === 0).map(([k]) => k.split(' ')[0]);
out('movement-like or detail lines dropped with NO warning and NO record', silent);
finish(silent.length > 0, `${silent.length} synthetic variants lose a line with no record and no warning: ${silent.join(', ')}`);
