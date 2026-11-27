// S3: does the fate of a line stay discoverable (reload, cancel, correction, pairing, archive, list limit) and what does reimport do.
import { writeFileSync } from 'node:fs';
import { session, categories, bank, creditCard, upload, confirm, select, fates, postingsOf, batchRow, db, must, MAP } from './lib.mjs';

const c = await session();
const cats = await categories(c);
const results = {};
const only = process.env.ONLY?.split(',');
const csv = (...rows) => `date,description,amount\n${rows.join('\n')}\n`;
const up = async (acc, content, mapping = MAP) => must(await upload(c, acc, content, mapping), 'upload');
const conf = async (b, sel) => { const r = await confirm(c, b.batchId ?? b, sel); return { status: r.status, body: r.status < 300 ? r.json : (r.json?.detail ?? r.text.slice(0, 300)) }; };
const active = (acc) => postingsOf(acc).filter((p) => p.status !== 'CANCELLED' && p.record);
const state = (id) => fates(id).map((f) => [f.line, f.amount, f.imported, f.ownTx ? f.ownStatus : null, f.linkTx ? f.linkStatus : null]);
const verdicts = (b) => b.records.map((r) => [r.lineNumber, r.verdict, r.duplicateReason]);

async function scenario(name, fn) {
  if (only && !only.includes(name)) return;
  try { results[name] = await fn(); } catch (error) { results[name] = { harnessError: error.message }; }
  console.log(`\n== ${name}\n${JSON.stringify(results[name])}`);
}

await scenario('S-api-surface-of-a-confirmed-line', async () => {
  const acc = await bank(c);
  const b = await up(acc, csv('2026-10-01,Linha seguida,-10.00', 'xx,Linha errada,-2.00', '2026-10-03,Linha nao escolhida,-3.00'));
  const result = await conf(b, [{ recordId: b.records[0].id, categoryId: cats.expense }]);
  const reload = must(await c.get(`/imports/${b.batchId}/preview`), 'preview');
  const list = must(await c.get('/imports'), 'list').find((x) => x.id === b.batchId);
  const tx = must(await c.get(`/transactions?accountId=${acc}`), 'tx').items.find((t) => t.description === 'Linha seguida');
  const probes = {};
  for (const p of [`/imports/${b.batchId}`, `/imports/${b.batchId}/records`, `/imports/${b.batchId}/file`, `/transactions/${tx.id}`]) probes[p.replace(b.batchId, ':batch').replace(tx.id, ':tx')] = (await c.get(p)).status;
  const exportJson = await c.get('/reports/export/transactions.json');
  return {
    result,
    reloadTopKeys: Object.keys(reload),
    reloadRecordKeys: Object.keys(reload.records[0]),
    reloadRecords: reload.records.map((r) => ({ line: r.lineNumber, verdict: r.verdict, reason: r.duplicateReason, errors: r.errors, linkCandidateIsOwnTx: r.linkCandidate?.transactionId === tx.id })),
    listEntry: list,
    transactionKeys: Object.keys(tx),
    exportMentionsRecord: /importedRecord|batchId|lineNumber|provenance/.test(exportJson.text),
    probes,
    dbAfter: state(b.batchId),
  };
});

await scenario('T-cancel-and-correct', async () => {
  const acc = await bank(c);
  const content = csv('2026-10-01,Anular depois,-10.00', '2026-10-02,Recategorizar depois,-11.00');
  const b = await up(acc, content);
  await conf(b, select(b.records, cats));
  const rows = fates(b.batchId);
  must(await c.del(`/transactions/${rows[0].ownTx}`, { reason: 'anulado no teste' }), 'cancel');
  const other = await categories(c);
  must(await c.patch(`/transactions/${rows[1].ownTx}/category`, { categoryId: other.expense }), 'recat');
  const afterCancel = { db: state(b.batchId), batch: batchRow(b.batchId), listCounter: must(await c.get('/imports'), 'l').find((x) => x.id === b.batchId).importedRecords };
  const reload = must(await c.get(`/imports/${b.batchId}/preview`), 'p');
  const oldBatchAgain = await conf(b, select(b.records, cats));
  const again = await up(acc, content);
  const reimport = await conf(again, select(again.records, cats));
  return { afterCancel, reloadVerdicts: reload.records.map((r) => r.verdict), oldBatchAgain, reimportPreview: verdicts(again), reimport, activeCopies: active(acc).map((p) => [p.description, p.amount]) };
});

await scenario('U-transfer-pairing-provenance', async () => {
  const a = await bank(c); const z = await bank(c);
  const fa = csv('2026-10-06,TRF PARA POUPANCA,-250.00');
  const fz = csv('2026-10-06,TRF DE ORDEM,250.00');
  const ba = await up(a, fa); await conf(ba, select(ba.records, cats));
  const bz = await up(z, fz); await conf(bz, select(bz.records, cats));
  const debit = fates(ba.batchId)[0].ownTx; const credit = fates(bz.batchId)[0].ownTx;
  const pair = await c.post('/transfers/pair', { debitTransactionId: debit, creditTransactionId: credit });
  const afterPair = { a: state(ba.batchId), z: state(bz.batchId) };
  const ra = await up(a, fa); const rz = await up(z, fz);
  const reimport = { a: verdicts(ra), z: verdicts(rz), confirmA: await conf(ra, select(ra.records, cats)), confirmZ: await conf(rz, select(rz.records, cats)) };
  return { pairStatus: pair.status, pairBody: pair.status >= 300 ? pair.json?.detail : undefined, afterPair, reimport, activeA: active(a).length, activeZ: active(z).length };
});

await scenario('V-overlap-with-one-new-identical-line', async () => {
  const acc = await bank(c);
  const coffee = '2026-10-01,Cafe,-2.50';
  const a = await up(acc, csv(coffee, coffee));
  const firstPreview = verdicts(a);
  const first = await conf(a, select(a.records, cats));
  // Longer export of the same day: the two already imported plus a third coffee.
  const b = await up(acc, csv(coffee, coffee, coffee));
  const secondPreview = verdicts(b);
  // 1) the server's own rule: all three selected without override
  const noOverride = await conf(b, select(b.records, cats));
  const afterNoOverride = active(acc).length;
  // 2) what the web sends when a person ticks the three lines marked "Duplicado"
  const acc2 = await bank(c);
  const a2 = await up(acc2, csv(coffee, coffee)); await conf(a2, select(a2.records, cats));
  const b2 = await up(acc2, csv(coffee, coffee, coffee));
  const webLike = await conf(b2, b2.records.map((r) => ({ recordId: r.id, categoryId: cats.expense, ...(r.verdict === 'EXACT' ? { separateMovement: true } : {}) })));
  return { firstPreview, first, secondPreview, noOverride, afterNoOverride, webLike, afterWebLike: active(acc2).length, bankShows: 3 };
});

await scenario('W-same-file-web-like-override', async () => {
  const acc = await bank(c);
  const content = csv('2026-10-01,Renda,-700.00');
  const a = await up(acc, content); await conf(a, select(a.records, cats));
  const b = await up(acc, content);
  const r = await conf(b, [{ recordId: b.records[0].id, categoryId: cats.expense, separateMovement: true }]);
  return { preview: verdicts(b), warnings: b.warnings, result: r, copies: active(acc).length };
});

await scenario('X-same-externalid-override', async () => {
  const acc = await bank(c);
  const mapping = { ...MAP, externalId: 'ref' };
  const content = 'date,description,amount,ref\n2026-10-01,Debito direto,-50.00,FIT-1\n';
  const a = await up(acc, content, mapping); await conf(a, select(a.records, cats));
  const b = await up(acc, content, mapping);
  const r = await conf(b, [{ recordId: b.records[0].id, categoryId: cats.expense, separateMovement: true }]);
  return { preview: verdicts(b), result: r, copiesWithSameBankId: active(acc).length };
});

await scenario('Y-archive-after-import-and-old-batches', async () => {
  const acc = await bank(c);
  const b = await up(acc, csv('2026-10-01,Depois arquiva,-10.00'));
  await conf(b, select(b.records, cats));
  must(await c.post(`/accounts/${acc}/archive`), 'archive');
  const reload = await c.get(`/imports/${b.batchId}/preview`);
  const filler = await bank(c);
  const pending = await up(filler, csv('2026-09-01,Lote antigo pendente,-1.00'));
  for (let i = 0; i < 51; i++) await up(filler, csv(`2026-09-02,Enchimento ${i},-1.00`));
  const list = must(await c.get('/imports'), 'list');
  return { reloadAfterArchive: reload.status, dbAfterArchive: state(b.batchId), listLength: list.length, olderBatchesStillListed: list.some((x) => x.id === b.batchId || x.id === pending.batchId), totalBatchesInDb: db('select count(*)::int n from import_batches')[0].n };
});

await scenario('Z-original-file-and-rawdata', async () => {
  const acc = await bank(c);
  const content = 'date,description,amount\n2026-10-01,"  Texto com espacos  ",-10.00,COLUNA-A-MAIS,outra\n';
  const b = await up(acc, content);
  const row = db(`select r."rawData" raw, f.sha256, f."sizeBytes" size, f."storageKey" key from imported_records r join import_batches i on i.id=r."batchId" join file_objects f on f.id=i."fileId" where i.id='${b.batchId}'`)[0];
  return { inputLine: content.split('\n')[1], rawData: row.raw, extraCellsKept: JSON.stringify(row.raw).includes('COLUNA-A-MAIS'), storedFileBytes: row.size, inputBytes: Buffer.byteLength(content), storageKey: row.key, batchId: b.batchId };
});

await scenario('AA-encodings-and-hostile-bytes', async () => {
  const out = {};
  const cases = {
    nul: csv('2026-10-01,Com\u0000NUL,-1.00'),
    utf16ReadAsLatin1: Buffer.from('date,description,amount\n2026-10-01,Loja,-1.00\n', 'utf16le').toString('latin1'),
    loneSurrogate: csv('2026-10-01,Par solto \ud800,-1.00'),
    replacementChar: csv('2026-10-01,Caf�,-1.00'),
    huge: csv('2026-10-01,Enorme,-1000000000000000.00'),
    badLineAmongGood: csv('2026-10-01,Boa um,-1.00', '2026-10-02,Boa dois,-2.00', '2026-10-03,Enorme,-1000000000000000.00', '2026-10-04,Boa tres,-4.00'),
    yearZero: csv('0000-01-01,Ano zero,-1.00'),
  };
  for (const [name, content] of Object.entries(cases)) {
    const acc = await bank(c);
    const r = await upload(c, acc, content);
    out[name] = { status: r.status, detail: r.status >= 300 ? (r.json?.detail ?? r.text.slice(0, 160)) : r.json.records.map((x) => [x.lineNumber, x.date, x.amount, x.description, x.errors.length]), batchesStored: db(`select count(*)::int n from import_batches where "accountId"='${acc}'`)[0].n };
  }
  return out;
});

writeFileSync(new URL(only ? `../evidence/s3-rerun-${only.join('-')}.json` : '../evidence/s3-survival.json', import.meta.url), JSON.stringify(results, null, 1));
