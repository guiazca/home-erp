// S5: selection order, one link target offered to two lines, API restart and crash during confirmation.
import { writeFileSync } from 'node:fs';
import { execFileSync, execFile } from 'node:child_process';
import { session, categories, bank, creditCard, upload, confirm, fates, postingsOf, batchRow, db, must, DBNAME } from './lib.mjs';

const API = new URL('./api.sh', import.meta.url).pathname;
const c = await session();
const cats = await categories(c);
const results = {};
const only = process.env.ONLY?.split(',');
const csv = (...rows) => `date,description,amount\n${rows.join('\n')}\n`;
const up = async (acc, content) => must(await upload(c, acc, content), 'upload');
const conf = async (b, sel) => { const r = await confirm(c, b.batchId, sel); return { status: r.status, body: r.status < 300 ? r.json : (r.json?.detail ?? r.text.slice(0, 200)) }; };
const active = (acc) => postingsOf(acc).filter((p) => p.status !== 'CANCELLED');
async function scenario(name, fn) {
  if (only && !only.includes(name)) return;
  try { results[name] = await fn(); } catch (error) { results[name] = { harnessError: error.message }; }
  console.log(`\n== ${name}\n${JSON.stringify(results[name])}`);
}
/** Waits for the API using fetch retries; no shell sleep. */
async function waitReady() {
  execFileSync('curl', ['-s', '--retry', '60', '--retry-delay', '1', '--retry-connrefused', '-o', '/dev/null', 'http://127.0.0.1:3350/health/ready']);
}

await scenario('AB-selection-order', async () => {
  const out = {};
  for (const order of ['file-order', 'reverse-order']) {
    const acc = await bank(c);
    const b = await up(acc, csv('2026-10-01,Cafe,-2.50', '2026-10-01,Cafe,-2.50'));
    const sel = b.records.map((r) => ({ recordId: r.id, categoryId: cats.expense }));
    if (order === 'reverse-order') sel.reverse();
    const result = await conf(b, sel);
    out[order] = { result, ledger: active(acc).filter((p) => p.record).length, batch: batchRow(b.batchId).status };
  }
  // Only the second of two identical lines selected first, the other one later is impossible: the batch is closed.
  return out;
});

await scenario('AC-same-link-target-for-two-lines', async () => {
  const card = await creditCard(c);
  const from = await bank(c, 'EUR', '5000.00');
  must(await c.post('/transactions/expense', { cardId: card.id, categoryId: cats.expense, amount: '500.00', currency: 'EUR', date: '2026-09-10', description: 'Compra' }), 'buy');
  const st = must(await c.get(`/cards/${card.id}/statements`), 'st').find((s) => Number(s.outstanding) > 0);
  for (const day of ['05', '05']) must(await c.post('/transactions/card-payment', { cardId: card.id, fromAccountId: from, amount: '100.00', date: `2026-10-${day}`, statementId: st.id }), 'pay');
  const b = await up(from, csv('2026-10-05,PAG CARTAO,-100.00', '2026-10-05,PAG CARTAO,-100.00'));
  const offered = b.records.map((r) => r.recordedCardPayment?.linkTo);
  const result = await conf(b, b.records.map((r) => ({ recordId: r.id, linkToTransactionId: r.recordedCardPayment.linkTo })));
  const b2 = await up(card.accountId, csv('2026-10-05,PAGAMENTO,100.00', '2026-10-05,PAGAMENTO,100.00'));
  const offered2 = b2.records.map((r) => r.cardCredit?.existingPayment?.transactionId);
  const result2 = await conf(b2, b2.records.map((r) => ({ recordId: r.id, cardLine: 'PAYMENT', linkToTransactionId: r.cardCredit.existingPayment.transactionId })));
  return {
    bankSide: { sameTargetOfferedTwice: offered[0] === offered[1], ambiguousFlagShownForBankSide: 'n/a (field not present)', result, fates: fates(b.batchId).map((f) => [f.line, f.imported]) },
    cardSide: { sameTargetOfferedTwice: offered2[0] === offered2[1], ambiguous: b2.records.map((r) => r.cardCredit.existingPayment.ambiguous), result: result2, fates: fates(b2.batchId).map((f) => [f.line, f.imported]) },
  };
});

await scenario('AD-restart-between-preview-and-confirm', async () => {
  const acc = await bank(c);
  const b = await up(acc, csv('2026-10-01,Antes do reinicio,-10.00', 'xx,Linha com erro,-1.00'));
  execFileSync(API, ['stop']); await new Promise((r) => execFile('curl', ['-s', '--retry', '3', 'http://127.0.0.1:3350/health/live'], () => r()));
  execFileSync(API, ['start'], { stdio: 'ignore' }); await waitReady();
  await c.get('/auth/me').catch(() => {}); // drop the pooled socket of the old process
  const again = must(await c.get(`/imports/${b.batchId}/preview`), 'preview');
  const result = await conf(b, [{ recordId: b.records[0].id, categoryId: cats.expense }]);
  return { errorsBefore: b.records.map((r) => r.errors), errorsAfter: again.records.map((r) => r.errors), verdictsAfter: again.records.map((r) => r.verdict), warningsFieldAfter: again.warnings ?? null, summaryFieldAfter: again.summary ?? null, result, movements: active(acc).filter((p) => p.record).length };
});

await scenario('AE-crash-during-confirm', async () => {
  const acc = await bank(c);
  const N = 1200;
  const rows = Array.from({ length: N }, (_, i) => `2026-10-${String((i % 28) + 1).padStart(2, '0')},Movimento em massa ${i},-${(i % 900) + 1}.01`);
  const b = await up(acc, csv(...rows));
  const selections = b.records.map((r) => ({ recordId: r.id, categoryId: cats.expense }));
  // Fault injection in this auditor's own database: the 101st movement fails with a database
  // error, so the confirmation stops after 100 committed lines, as a lost connection or a
  // process crash would leave it. The API is then restarted.
  const poison = (sql) => execFileSync('docker', ['exec', '-i', 'home-erp-qa-imptrace-pg', 'psql', '-U', 'qa', '-d', DBNAME, '-q', '-v', 'ON_ERROR_STOP=1'], { input: sql });
  poison(`create function trc_poison() returns trigger language plpgsql as $f$ begin if new.description = 'Movimento em massa 100' then raise exception 'trc injected fault'; end if; return new; end $f$;
    create trigger trc_poison before insert on transactions for each row execute function trc_poison();`);
  let response;
  try {
    const r = await confirm(c, b.batchId, selections);
    response = { status: r.status, bodyKeys: Object.keys(r.json ?? {}), saysHowManyImported: 'imported' in (r.json ?? {}) };
  } finally {
    poison('drop trigger trc_poison on transactions; drop function trc_poison();');
  }
  execFileSync(API, ['stop']);
  execFileSync(API, ['start'], { stdio: 'ignore' }); await waitReady();
  await c.get('/auth/me').catch(() => {}); // drop the pooled socket of the old process
  const row = batchRow(b.batchId);
  const listed = must(await c.get('/imports'), 'list').find((x) => x.id === b.batchId);
  const imported = db(`select count(*)::int n from imported_records where "batchId"='${b.batchId}' and "isImported"`)[0].n;
  const ledger = active(acc).filter((p) => p.record).length;
  const audit = db(`select action from audit_events where "entityId"='${b.batchId}'`);
  const preview = must(await c.get(`/imports/${b.batchId}/preview`), 'preview');
  const verdicts = {};
  for (const r of preview.records) verdicts[r.verdict] = (verdicts[r.verdict] ?? 0) + 1;
  // Same confirmation sent again, as a person retrying would.
  const retry = await conf(b, selections);
  return {
    lines: N, response,
    afterRestart: { batchStatus: row.status, batchImportedCounter: row.imported, confirmedAt: row.confirmedAt, listedImportedRecords: listed.importedRecords, listedStatus: listed.status, importedFlagsInDb: imported, ledgerMovements: ledger, auditEvents: audit, previewVerdicts: verdicts, previewExposesImportedFlag: 'isImported' in preview.records[0] },
    retry: { status: retry.status, imported: retry.body.imported, skipped: retry.body.skipped, errors: retry.body.errors?.length },
    final: { ledgerMovements: active(acc).filter((p) => p.record).length, batch: batchRow(b.batchId) },
  };
});

writeFileSync(new URL(only ? `../evidence/s5-rerun-${only.join('-')}.json` : '../evidence/s5-order-link-restart.json', import.meta.url), JSON.stringify(results, null, 1));
