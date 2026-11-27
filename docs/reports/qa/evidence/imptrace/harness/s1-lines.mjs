// S1: physical line inventory against preview records and the database, one case per file.
import { writeFileSync } from 'node:fs';
import { session, categories, bank, upload, fates, physicalLines, MAP, must } from './lib.mjs';

const c = await session();
await categories(c);
const evidence = [];
const only = process.env.ONLY;

/**
 * Every data line of a fixture carries a marker "K<n>x" in its text; the oracle
 * finds which record (if any) holds each marker, independently of lineNumber.
 */
async function run(id, content, { mapping = MAP, currency = 'EUR', headerLine = 1 } = {}) {
  if (only && !only.split(',').includes(id)) return;
  const acc = await bank(c, currency);
  const res = await upload(c, acc, content, mapping, `${id}.csv`);
  const lines = physicalLines(content);
  const entry = { id, status: res.status, physical: lines.length, content: JSON.stringify(content).slice(0, 600) };
  if (res.status >= 300) {
    entry.refused = res.json?.detail ?? res.json?.title ?? res.text.slice(0, 200);
    evidence.push(entry);
    console.log(`\n== ${id}: HTTP ${res.status} ${entry.refused}`);
    return;
  }
  const rows = fates(res.json.batchId);
  const table = [];
  for (const line of lines) {
    const markers = line.raw.match(/K\d+x/g) ?? [];
    const holders = rows.filter((r) => markers.some((m) => JSON.stringify(r.raw).includes(m)));
    const claimed = rows.filter((r) => r.line === line.n);
    table.push({
      physical: line.n,
      role: line.n === headerLine ? 'header' : markers.length ? 'data' : 'other',
      text: line.raw.slice(0, 70),
      heldByRecordLine: holders.map((r) => r.line),
      recordClaimingThisNumber: claimed.map((r) => (JSON.stringify(r.raw).match(/K\d+x/g) ?? []).join('+') || '(no marker)'),
    });
  }
  const markerLines = table.filter((t) => t.role === 'data');
  const missing = markerLines.filter((t) => t.heldByRecordLine.length === 0).map((t) => t.physical);
  const wrongNumber = markerLines.filter((t) => t.heldByRecordLine.length && !t.heldByRecordLine.includes(t.physical)).map((t) => `${t.physical}->${t.heldByRecordLine}`);
  const unaccounted = table.filter((t) => t.role !== 'header' && t.heldByRecordLine.length === 0 && t.recordClaimingThisNumber.length === 0).map((t) => t.physical);
  entry.records = res.json.records.map((r) => ({ line: r.lineNumber, date: r.date, amount: r.amount, currency: r.currency, description: r.description, verdict: r.verdict, errors: r.errors }));
  entry.rawData = rows.map((r) => ({ line: r.line, raw: r.raw }));
  entry.summary = res.json.summary;
  entry.warnings = res.json.warnings;
  entry.detectedBank = res.json.detectedBank?.code ?? null;
  const again = must(await c.get(`/imports/${res.json.batchId}/preview`), 'preview');
  entry.reload = {
    keys: Object.keys(again),
    errorsOnCreate: res.json.records.filter((r) => r.errors.length).length,
    errorsOnReload: again.records.filter((r) => r.errors.length).length,
  };
  entry.reconciliation = { physical: lines.length, header: 1, records: rows.length, dataLinesNotHeld: missing, dataLinesWithWrongNumber: wrongNumber, linesNeverReported: unaccounted, residual: lines.length - 1 - rows.length };
  evidence.push(entry);
  console.log(`\n== ${id}: physical=${lines.length} records=${rows.length} residual(phys-1-records)=${entry.reconciliation.residual}`);
  console.log(`   dataNotHeld=${JSON.stringify(missing)} wrongNumber=${JSON.stringify(wrongNumber)} neverReported=${JSON.stringify(unaccounted)}`);
  console.log(`   records=${JSON.stringify(entry.records.map((r) => [r.line, r.date, r.amount, (r.description ?? '').slice(0, 40), r.verdict, r.errors.length]))}`);
  console.log(`   summary=${JSON.stringify(entry.summary)} warnings=${entry.warnings.length} reloadErrors=${entry.reload.errorsOnCreate}->${entry.reload.errorsOnReload}`);
}

const H = 'date,description,amount\n';
const L = (n, d = `Loja K${n}x`, a = `-${n}.10`) => `2026-10-${String((n % 27) + 1).padStart(2, '0')},${d},${a}`;

await run('base-lf', `${H}${L(1)}\n${L(2)}\n${L(3)}\n`);
await run('bom-crlf-nofinal', `﻿${[H.trim(), L(1), L(2), L(3)].join('\r\n')}`);
await run('cr-only', [H.trim(), L(1), L(2), L(3)].join('\r'));
await run('mixed-one-bare-cr', `${H}${L(1)}\n${L(2)}\r${L(3)}\n${L(4)}\n`);
await run('blank-lines', `${H}${L(1)}\n\n${L(3)}\n   \n\n${L(6)}\n`);
await run('leading-blank-before-header', `\n\n${H}${L(4)}\n${L(5)}\n`, { headerLine: 3 });
await run('delimiter-only-lines', `${H}${L(1)}\n,,\n , , \n${L(4)}\n`);
await run('quoted-multiline', `${H}${L(1)}\n2026-10-05,"Linha K3x\ncontinua K4x",-3.30\n${L(5)}\n`);
await run('quoted-delimiter-escaped', `${H}2026-10-05,"Cafe, ""Central"" K2x",-3.30\n${L(3)}\n`);
await run('stray-quote-once', `${H}${L(1)}\n2026-10-03,Monitor 27" K3x,-199.00\n${L(4)}\n${L(5)}\n${L(6)}\n`);
await run('stray-quote-twice', `${H}${L(1)}\n2026-10-03,Monitor 27" K3x,-199.00\n${L(4)}\n${L(5)}\n2026-10-07,Cabo 2" K6x,-9.00\n${L(7)}\n`);
await run('unbalanced-field-start', `${H}${L(1)}\n2026-10-03,"Sem fecho K3x,-3.00\n${L(4)}\n${L(5)}\n`);
await run('extra-cell-unquoted-delimiter', `date;description;amount\n2026-10-02;Fatura K2x;123;-45.00\n2026-10-03;Loja K3x;-1.00;sobra K3x\n`);
await run('missing-cells', `${H}2026-10-02,Loja K2x\n2026-10-03\nK4x\n${L(5)}\n`);
await run('trailing-totals', `${H}${L(1)}\n${L(2)}\n,TOTAL K4x,-3.20\n2026-10-31,Saldo final K5x,996.80\nProcessado por computador K6x\n`);
await run('duplicate-header', `date,description,amount,amount\n2026-10-02,Loja K2x,-10.00,999.00\n`);
await run('empty-header-names', `date,description,amount,,\n2026-10-02,Loja K2x,-10.00,nota K2x,outra\n`);
await run('debit-and-credit-same-line', `date,description,debit,credit\n2026-10-02,Ambos K2x,100.00,25.00\n2026-10-03,ZeroZero K3x,0.00,0.00\n`, { mapping: { date: 'date', description: 'description', debit: 'debit', credit: 'credit', dateFormat: 'ISO', decimalSeparator: '.' } });
await run('wrong-decimal-separator', `date;description;amount\n2026-10-02;Loja K2x;-1,234.56\n2026-10-03;Loja K3x;-5.00\n`, { mapping: { ...MAP, decimalSeparator: ',' } });
await run('junk-amounts', `date;description;amount\n2026-10-02;A K2x;12abc34\n2026-10-03;B K3x;1e3\n2026-10-04;C K4x;5.00 (2x)\n2026-10-05;D K5x;-0.1234567\n2026-10-06abc;E K6x;-1.00\n`);
await run('zero-amount', `${H}2026-10-02,Zero K2x,0.00\n`);

// Millennium-like layout with a metadata block and a blank line inside it.
await run('millennium-metadata', `Extrato sintetico:;K1x\nMoeda:;EUR\n\nPeriodo:;Outubro K4x\n\nData lançamento;Data valor;Descrição;Montante;Saldo\n02-10-2026;02-10-2026;Compra K7x;-10.00;990.00\n\n03-10-2026;03-10-2026;Compra K9x;-5.00;985.00\nSaldo contabilístico:;985.00 K10x\n`, { headerLine: 6, mapping: { date: 'Data lançamento', description: 'Descrição', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: '.' } });

// Banco do Brasil layout.
const BB = '"Data","Lançamento","Detalhes","N° documento","Valor","Tipo Lançamento"\n';
await run('bb-silent-drops', `${BB}"01/10/2026","Saldo Anterior","","","1.000,00",""
"02/10/2026","Pix enviado","K3x","111","-10,00","Saída"
"31/02/2026","Compra com data impossivel","K4x","112","-20,00","Saída"
"5/10/26","Compra com ano de dois digitos","K5x","113","-30,00","Saída"
"2026-10-06","Compra com data ISO","K6x","114","-40,00","Saída"
"","Compra sem data","K7x","115","-50,00","Saída"
"07/10/2026","Saldo investido em CDB","K8x","116","-60,00","Saída"
"08/10/2026","Compra sem valor","K9x","117","","Saída"
"09/10/2026","Pix recebido","K10x","118","70,00","Entrada"
"31/10/2026","S A L D O","K11x","","1.000,00",""
`, { currency: 'BRL' });

// Bradesco layout.
await run('bradesco-silent-drops', `Extrato de: Ag: 0000 | Conta: 0000-0 K1x
Data;Histórico;Docto.;Crédito (R$);Débito (R$);Saldo (R$)
01/10/2026;SALDO ANTERIOR K3x;;;;1.000,00
02/10/2026;COMPRA K4x;100;;-10,00;990,00
;Destinatario sintetico K5x;;;;
31/09/2026;COMPRA data impossivel K6x;101;;-20,00;
03/10/26;COMPRA ano curto K7x;102;;-30,00;
04/10/2026;COMPRA sem valor K8x;103;;;
Total;K9x;;0,00;-60,00;
05/10/2026;COMPRA depois do total K10x;104;;-40,00;
06/10/2026;COMPRA depois do total K11x;105;;-50,00;
Lançamentos periodicos K12x;;;;;
07/10/2026;COMPRA futura K13x;106;;-60,00;
`, { currency: 'BRL', headerLine: 2 });

writeFileSync(new URL(only ? '../evidence/s1-lines-rerun.json' : '../evidence/s1-lines.json', import.meta.url), JSON.stringify(evidence, null, 1));
