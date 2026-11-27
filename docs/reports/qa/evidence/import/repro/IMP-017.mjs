// IMP-017: what is stored is not the original: bank layouts store a rebuilt row; duplicate/extra columns are lost; nothing about the verdicts is kept.
// usage: node IMP-017.mjs <apiBase> <postgres-container> <database>   (reads the audit database only)
import { execFileSync } from 'node:child_process';
import { setup, GENERIC, report } from './_lib.mjs';
const [base, container, db] = process.argv.slice(2);
if (!container || !db) throw new Error('need <postgres-container> <database>');
const sql = (q) => execFileSync('docker', ['exec', container, 'psql', '-U', 'qa', '-d', db, '-Atc', q]).toString().trim();
const ctx = await setup(base, 'imp017');
const brl = await ctx.account('brl', 'BRL', '0');
const eur = await ctx.account('eur', 'EUR', '0');
const bb = await ctx.preview(brl, 'Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento,Extra\n01/10/2026,Compra,LOJA,123,"1,00",Saída,coluna extra', { date: 'x', description: 'y', amount: 'z' });
const dup = await ctx.preview(eur, 'date;description;amount;amount\n2026-10-01;X;-1.00;-999.00;sobra', GENERIC);
const raw = (id) => JSON.parse(sql(`select "rawData" from imported_records where "batchId"='${id}'`));
const detail = { bbOriginalLine: '01/10/2026,Compra,LOJA,123,"1,00",Saída,coluna extra', bbStoredRaw: raw(bb.batchId), duplicateHeaderStoredRaw: raw(dup.batchId),
  verdictsPersisted: sql('select count(*) filter (where "isDuplicate")||\' / \'||count("duplicateOfId") from imported_records') };
report('IMP-017', !('Tipo Lançamento' in detail.bbStoredRaw) && Object.keys(detail.duplicateHeaderStoredRaw).length === 3, detail);
