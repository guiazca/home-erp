// Where does the 5 s interactive transaction timeout (Prisma P2028) appear with no other load?
// usage: node p2028.mjs preview     <db> <lines,...>  <parallel,...> <rounds>
//        node p2028.mjs installment <db> <counts,...> <parallel,...> <rounds> [same|different]
// Every round runs on a fresh clone, with a new API process. After each round the database must hold
// exactly what the successful requests created: no partial plan, no orphan batch, no orphan file.
import * as C from './lib/common.mjs';
import * as I from './lib/import.mjs';

const [mode, DB, sizesArg, parArg, roundsArg, spread = 'same'] = process.argv.slice(2);
const sizes = sizesArg.split(',').map(Number);
const parallels = parArg.split(',').map(Number);
const ROUNDS = Number(roundsArg);
const meta = C.loadJson(`meta-${DB}.json`);
const W = `${DB}_p`;
const file = `p2028-${mode}-${DB}${spread === 'same' ? '' : `-${spread}`}.json`;
const results = C.loadJson(file)?.results ?? [];
const history = (db) => ({ cardATx: Number(C.one(db, `select count(distinct "transactionId") from postings where "accountId"='${meta.cards[0].accountId}'`)), cardAStatements: Number(C.one(db, `select count(*) from card_statements where "cardId"='${meta.cards[0].id}'`)), importedRecords: Number(C.one(db, 'select count(*) from imported_records')) });

for (const size of sizes) {
  for (const K of parallels) {
    const attempts = []; const consistency = []; let hist;
    for (let round = 1; round <= ROUNDS; round++) {
      I.cloneDb(DB, W);
      const tag = `p2028-${mode}-${DB}-${size}-x${K}-r${round}${spread === 'same' ? '' : '-d'}`;
      const srv = C.startApi(W, { tag });
      try {
        await srv.ready;
        const api = C.client();
        await C.login(api);
        await api.get('/dashboard/summary'); // warm the pool and the engine
        hist ??= history(W);
        // confirm mode: the K files are previewed first, one by one; only the K confirms run together.
        const prepared = [];
        if (mode === 'confirm') {
          for (let k = 0; k < K; k++) {
            const preview = await I.longPost(api.cookie, '/imports', { accountId: meta.cards[0].accountId, filename: `c-${size}-${k}.csv`, content: I.csv(size, 550000 + size + 10 * k + round, meta.today).content, mapping: I.MAPPING });
            if (preview.status !== 201) throw new Error(`preview failed ${preview.status}`);
            prepared.push({ batchId: preview.json.batchId, selections: preview.json.records.map((r) => ({ recordId: r.id, categoryId: meta.expCats[4] })) });
          }
        }
        const before = C.host(`${tag} before`, [srv.pid]);
        const res0 = I.residue(W);
        const inst0 = C.rows(W, 'select (select count(*) from installment_plans), (select count(*) from installments), (select count(*) from card_statements)')[0].map(Number);
        let calls;
        if (mode === 'confirm') {
          calls = prepared.map((p) => I.longPost(api.cookie, `/imports/${p.batchId}/confirm`, { selections: p.selections }));
        } else if (mode === 'preview') {
          const targets = [meta.accounts.main.id, meta.accounts.joint.id, meta.accounts.cash.id];
          calls = Array.from({ length: K }, (_, k) => I.longPost(api.cookie, '/imports', { accountId: targets[k], filename: `p-${size}-${k}.csv`, content: I.csv(size, 770000 + size + 10 * k + round, meta.today).content, mapping: I.MAPPING }));
        } else {
          calls = Array.from({ length: K }, (_, k) => {
            const card = meta.cards[spread === 'same' ? 0 : k];
            return I.longPost(api.cookie, '/transactions/installment-purchase', { cardId: card.id, categoryId: meta.expCats[4], totalAmount: `${size * 10}.00`, installmentCount: size, currency: card.currency, purchaseDate: meta.today, description: `p2028 ${round}-${k}` });
          });
        }
        const answers = await Promise.all(calls);
        const okCount = answers.filter((a) => a.status >= 200 && a.status < 300).length;
        for (const a of answers) attempts.push({ round, status: a.status, ms: Math.round(a.ms), detail: a.status < 300 ? undefined : (a.json?.detail ?? a.text.slice(0, 160)) });
        const res1 = I.residue(W);
        const inst1 = C.rows(W, 'select (select count(*) from installment_plans), (select count(*) from installments), (select count(*) from card_statements)')[0].map(Number);
        const delta = { batches: res1.batches - res0.batches, records: res1.records - res0.records, fileObjects: res1.fileObjects - res0.fileObjects, storedFiles: res1.storedFiles - res0.storedFiles, transactions: res1.transactions - res0.transactions, plans: inst1[0] - inst0[0], installments: inst1[1] - inst0[1], statements: inst1[2] - inst0[2] };
        const lineTotals = answers.map((a) => ({ imported: a.json?.imported ?? 0, skipped: a.json?.skipped ?? 0, errors: a.json?.errors?.length ?? 0 }));
        const clean = mode === 'confirm'
          ? okCount === K && delta.transactions === lineTotals.reduce((x, l) => x + l.imported, 0) && lineTotals.every((l) => l.imported === size)
          : mode === 'preview'
            ? delta.batches === okCount && delta.records === okCount * size && delta.fileObjects === okCount && delta.storedFiles === okCount && delta.transactions === 0
            : delta.plans === okCount && delta.installments === okCount * size && delta.transactions === okCount * size;
        const log = I.p2028InLog(tag);
        const unbalanced = I.unbalanced(W);
        const row = { round, okCount, delta, atomic: clean, unbalanced, p2028LogLines: log };
        if (mode === 'preview' && okCount) {
          // How long the rows of one batch took to be written inside the interactive transaction.
          row.insertPhaseMs = C.rows(W, `select round(extract(epoch from max(r."createdAt") - min(r."createdAt"))*1000) from imported_records r join import_batches b on b.id=r."batchId" where b."fileId" is not null and b."totalRecords"=${size} and b."createdAt" > now() - interval '20 minutes' group by b.id`).map((x) => Number(x[0]));
        }
        const after = C.host(`${tag} after`, [srv.pid]);
        row.foreignCpu = [before.foreignCpu, after.foreignCpu];
        consistency.push(row);
      } finally {
        await srv.stop();
        I.dropDb(W);
      }
    }
    const failed = attempts.filter((a) => a.status < 200 || a.status > 299);
    const entry = { size, parallel: K, spread, history: hist, attempts: attempts.length, failed: failed.length, statuses: failed.reduce((m, a) => ((m[`${a.status} ${a.detail}`] = (m[`${a.status} ${a.detail}`] ?? 0) + 1), m), {}), okMs: C.summary(attempts.filter((a) => a.status < 300).map((a) => a.ms)), failMs: C.summary(failed.map((a) => a.ms)), allAtomic: consistency.every((c) => c.atomic), unbalanced: Math.max(...consistency.map((c) => c.unbalanced)), p2028LogLines: consistency.reduce((a, c) => a + c.p2028LogLines, 0), insertPhaseMs: consistency.flatMap((c) => c.insertPhaseMs ?? []), maxForeignCpu: Math.max(...consistency.flatMap((c) => c.foreignCpu)), raw: attempts, rounds: consistency };
    results.push(entry);
    C.saveJson(file, { mode, db: DB, results });
    console.log(`${mode} ${DB} size=${size} x${K} ${spread}: falhas ${failed.length}/${attempts.length} okMs p50=${entry.okMs.p50} max=${entry.okMs.max} failMs p50=${entry.failMs.p50} atomic=${entry.allAtomic} unbalanced=${entry.unbalanced} p2028Log=${entry.p2028LogLines} insertPhaseMs=${entry.insertPhaseMs.join('/')} cardA=${hist.cardATx}tx/${hist.cardAStatements}st noise=${entry.maxForeignCpu} ${JSON.stringify(entry.statuses)}`);
  }
}
