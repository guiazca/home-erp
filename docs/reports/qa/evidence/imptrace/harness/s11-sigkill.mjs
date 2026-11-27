// S11: a real SIGKILL of the API in the middle of a confirmation. Phases are driven by s11-sigkill.sh.
import { writeFileSync, readFileSync } from 'node:fs';
import { session, categories, bank, upload, confirm, postingsOf, batchRow, db, must, MAP } from './lib.mjs';

const STATE = new URL('../evidence/s11-state.json', import.meta.url);
const phase = process.argv[2];
const N = 3000;
const c = await session();
if (phase === 'prepare') {
  const cats = await categories(c);
  const acc = await bank(c);
  const content = `date,description,amount\n${Array.from({ length: N }, (_, i) => `2026-10-${String((i % 28) + 1).padStart(2, '0')},Massa kill ${i},-${(i % 900) + 1}.01`).join('\n')}\n`;
  const b = must(await upload(c, acc, content, MAP), 'upload');
  writeFileSync(STATE, JSON.stringify({ acc, batchId: b.batchId, selections: b.records.map((r) => ({ recordId: r.id, categoryId: cats.expense })) }));
  console.log(b.batchId);
} else {
  const s = JSON.parse(readFileSync(STATE, 'utf8'));
  if (phase === 'send') {
    try {
      const r = await confirm(c, s.batchId, s.selections);
      console.log(JSON.stringify({ response: r.status, body: r.json }));
    } catch (error) {
      console.log(JSON.stringify({ response: 'connection lost', code: error.cause?.code ?? error.message }));
    }
  } else {
    await c.get('/auth/me').catch(() => {});
    const look = () => {
      const row = batchRow(s.batchId);
      return {
        batch: row,
        importedFlags: db(`select count(*)::int n from imported_records where "batchId"='${s.batchId}' and "isImported"`)[0].n,
        ledger: postingsOf(s.acc).filter((p) => p.record && p.status !== 'CANCELLED').length,
        flagsWithoutMovement: db(`select count(*)::int n from imported_records r where r."batchId"='${s.batchId}' and r."isImported" and not exists (select 1 from transactions t where t."importedRecordId"=r.id)`)[0].n,
        unbalancedTransactions: db(`select count(*)::int n from (select p."transactionId" from postings p join transactions t on t.id=p."transactionId" join imported_records r on r.id=t."importedRecordId" where r."batchId"='${s.batchId}' group by p."transactionId", p.currency having sum(p.amount)<>0) x`)[0].n,
        confirmAudits: db(`select count(*)::int n from audit_events where "entityId"='${s.batchId}' and action='import.confirmed'`)[0].n,
      };
    };
    const afterCrash = look();
    afterCrash.listed = must(await c.get('/imports'), 'list').find((x) => x.id === s.batchId);
    const retry = await confirm(c, s.batchId, s.selections);
    const result = { lines: N, afterCrash, retry: { status: retry.status, imported: retry.json?.imported, skipped: retry.json?.skipped, errors: retry.json?.errors?.length }, final: look() };
    console.log(JSON.stringify(result));
    writeFileSync(new URL('../evidence/s11-sigkill.json', import.meta.url), JSON.stringify(result, null, 1));
  }
}
