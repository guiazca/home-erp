// IMP-015..019, IMP-022
import { world, csv, MAP, balance, ledger, must, log, short, sql, client } from './lib.mjs';
const w = await world('i015');
const brl = await w.account('Conta BRL', 'CHECKING', 'BRL');
const mill = ['Extrato de movimentos;', 'Moeda:;EUR', '', 'Data lançamento;Data valor;Descrição;Montante;Tipo;Saldo', '02-10-2026;02-10-2026;LOJA MILL;-3.29;Débito;996.71'].join('\n');
const p = await w.preview(mill, brl, { date: 'x', description: 'y', amount: 'z' }).catch((e) => e.message);
log('IMP-015 with dummy mapping:', typeof p === 'string' ? p : '');
const m = await w.preview(mill, brl, { date: 'Data lançamento', description: 'Descrição', amount: 'Montante', dateFormat: 'DMY', decimalSeparator: '.' });
log('IMP-015 preview currency', m.records[0].currency, m.warnings);
log('IMP-015 confirm', must(await w.confirm(m.batchId, [{ recordId: m.records[0].id, categoryId: w.exp }])), sql(`select amount::numeric(20,2), currency from postings where "accountId"='${brl}'`));

// IMP-016
const st = async (label, content, mapping) => { const r = await w.upload(content, w.bank, mapping ?? MAP); log('IMP-016', label, r.status, r.status >= 400 ? r.json?.detail : short(r.json.records)); };
await st('NUL byte in description', csv(['2026-10-01;AB\u0000CD;-1.00']));
await st('NUL byte in extra column', csv(['2026-10-01;AB;-1.00;\u0000'], 'Date;Description;Amount;Extra'));
await st('huge amount 20 digits', csv(['2026-10-01;BIG;-99999999999999999999.00']));
await st('huge amount 15 digits', csv(['2026-10-01;BIG15;-999999999999999.00']));
await st('lone surrogate', csv(['2026-10-01;AB\ud800CD;-1.00']));
await st('NUL in filename', csv(['2026-10-01;AB;-1.00']));
const r = await w.c.post('/imports', { accountId: w.bank, filename: 'a\u0000.csv', content: csv(['2026-10-01;AB;-1.00']), mapping: MAP });
log('IMP-016 NUL filename', r.status, r.json?.detail);

// IMP-017
const br = await w.preview(['Data,Lançamento,Detalhes,Nº documento,Valor,Tipo Lançamento,Observacao Extra,Valor', '02/10/2026,Pix,LOJA,111,"-10,00",Saída,TEXTO EXTRA UNICO,"-99,00"'].join('\n'), brl);
log('IMP-017 stored rawData', sql(`select "rawData"::text from imported_records where "batchId"='${br.batchId}'`));
log('IMP-017 original file kept?', sql(`select f."originalName", f."sizeBytes" from import_batches b join file_objects f on f.id=b."fileId" where b.id='${br.batchId}'`));

// IMP-018
const e = await w.preview(csv(['31-31-2026;DATA MA;-5.00', '2026-10-02;;-6.00', '2026-10-03;OK;-7.00']));
log('IMP-018 first preview errors', e.records.map((x) => x.errors));
const again = must(await w.c.get(`/imports/${e.batchId}/preview`));
log('IMP-018 re-fetched errors', again.records.map((x) => [x.errors, x.verdict]));
log('IMP-018 confirm error rows', must(await w.confirm(e.batchId, e.records.slice(0, 2).map((x) => ({ recordId: x.id, categoryId: w.exp })))), ledger(w.bank));

// IMP-019
const d = await w.preview(csv(['0202-10-01;ANO 0202;-1.00', '2026-10-01XYZ;LIXO ISO;-2.00', '2026-10-0199;DIA 0199;-3.00']));
log('IMP-019 ISO', short(d.records).map((x) => [x.desc, x.date, x.errors]));
const d2 = await w.preview(csv(['01/10/202;ANO 3 DIGITOS;-4.00', '01/10/20261;ANO 5 DIGITOS;-5.00', '01/10-2026;MIX;-6.00', '01/10/2026 lixo;SUFIXO;-7.00']), w.bank, { ...MAP, dateFormat: 'DMY' });
log('IMP-019 DMY', short(d2.records).map((x) => [x.desc, x.date, x.errors]));
const y = d.records[0];
log('IMP-019 confirm 0202', must(await w.confirm(d.batchId, [{ recordId: y.id, categoryId: w.exp }])), sql(`select to_char(t.date,'YYYY-MM-DD') from transactions t join postings p on p."transactionId"=t.id where p."accountId"='${w.bank}' and t.description='ANO 0202'`));

// IMP-022
for (const k of ['externalId', 'currency', 'reference', 'debit', 'credit', 'amount']) {
  const r2 = await w.c.post('/imports', { accountId: w.bank, filename: 'a.csv', content: csv(['2026-10-01;AB;-1.00']), mapping: { ...MAP, [k]: '' } });
  log('IMP-022', k, '=""', r2.status, r2.json?.detail ?? '', JSON.stringify(r2.json?.errors ?? ''));
}
