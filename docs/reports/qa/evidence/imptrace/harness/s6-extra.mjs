// S6: Brazilian balance check against silent drops, delimiter detection, unknown optional mapping columns, shifted line numbers in confirm errors.
import { writeFileSync } from 'node:fs';
import { session, categories, bank, upload, confirm, must, MAP, physicalLines } from './lib.mjs';

const c = await session();
const cats = await categories(c);
const results = {};
const BR = { date: 'Data', description: 'Lançamento', amount: 'Valor' };
const BB = '"Data","Lançamento","Detalhes","N° documento","Valor","Tipo Lançamento"';
const show = (r) => (r.status >= 300 ? { status: r.status, detail: r.json?.detail } : { status: r.status, detectedBank: r.json.detectedBank?.code ?? null, records: r.json.records.map((x) => [x.lineNumber, x.amount, x.description, x.errors.length]), warnings: r.json.warnings, summary: r.json.summary });

// Opening 1000, moves -10 and -20 (impossible date) => closing 970: the statement is arithmetically right.
results.bbDropWithClosingBalance = show(await upload(c, await bank(c, 'BRL'), [BB,
  '"01/10/2026","Saldo Anterior","","","1.000,00",""',
  '"02/10/2026","Pix enviado","A","1","-10,00","Saída"',
  '"31/09/2026","Pix enviado","B","2","-20,00","Saída"',
  '"31/10/2026","S A L D O","","","970,00",""'].join('\n'), BR));
results.bbDropWithoutBalanceLines = show(await upload(c, await bank(c, 'BRL'), [BB,
  '"02/10/2026","Pix enviado","A","1","-10,00","Saída"',
  '"31/09/2026","Pix enviado","B","2","-20,00","Saída"',
  '"2/10/26","Pix enviado","C","3","-30,00","Saída"'].join('\n'), BR));
// Movement whose bank label starts with "Saldo": taken as a balance line, with and without balances around it.
results.bbMovementLabelledSaldo = show(await upload(c, await bank(c, 'BRL'), [BB,
  '"02/10/2026","Pix enviado","A","1","-10,00","Saída"',
  '"03/10/2026","Saldo devedor - juros","B","2","-20,00","Saída"'].join('\n'), BR));

// Semicolon file whose descriptions and decimals carry more commas than there are semicolons.
const content = ['date;description;amount', ...Array.from({ length: 4 }, (_, i) => `2026-10-0${i + 1};Rua A, 12, Lisboa, loja ${i};-1,50`)].join('\n');
results.commaHeavySemicolonFile = show(await upload(c, await bank(c), content, { ...MAP, decimalSeparator: ',' }));
results.commaHeavyWebWouldUse = physicalLines(content)[0].raw.split(';');

// Optional mapping columns that do not exist are accepted silently.
results.unknownOptionalColumns = show(await upload(c, await bank(c), 'date,description,amount,moeda\n2026-10-01,Linha,-1.00,BRL\n', { ...MAP, currency: 'Moeda', externalId: 'nao-existe' }));

// The line number given with a confirmation error is the shifted one.
const acc = await bank(c);
const file = 'date,description,amount\n\n\n2026-10-01,Boa,-1.00\n2026-10-02,Entrada com categoria errada,5.00\n';
const up = must(await upload(c, acc, file), 'upload');
const res = must(await confirm(c, up.batchId, up.records.map((r) => ({ recordId: r.id, categoryId: cats.expense }))), 'confirm');
results.errorLineNumber = {
  physicalLineOfBadRow: physicalLines(file).find((l) => l.raw.includes('categoria errada')).n,
  lineShownToPerson: res.errors.map((e) => up.records.find((r) => r.id === e.recordId).lineNumber),
  result: res,
};
console.log(JSON.stringify(results, null, 1));
writeFileSync(new URL('../evidence/s6-extra.json', import.meta.url), JSON.stringify(results, null, 1));
