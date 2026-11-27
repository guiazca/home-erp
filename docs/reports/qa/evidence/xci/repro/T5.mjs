// T5 (XCI-005): a bank identifier repeated inside one file: preview says every line is new, only one is saved.
// usage: node T5.mjs <apiBaseUrl>   (fresh empty database)
import { hardTimeout, base, must, setup, bankAccount, accountBalance, upload, confirm, batchStatus, brief, out, MAP, finish } from '../lib/h.mjs';
hardTimeout();
const { c, expense } = await setup(base(), 't5');
const M = { ...MAP, externalId: 'doc' };
const FILE = 'date;description;amount;doc\n10/10/2026;TARIFA PACOTE;-10,00;000000\n11/10/2026;SUPERMERCADO;-55,30;000000\n12/10/2026;FARMACIA;-7,20;000000\n';
const acc = await bankAccount(c, 'Banco', 'EUR', '1000.00');
const p = await upload(c, acc, FILE, M);
out('preview', brief(p.records)); out('summary', p.summary); out('warnings', p.warnings);
const sel = p.records.map((r) => ({ recordId: r.id, categoryId: expense }));
const res = must(await confirm(c, p.batchId, sel));
const bal = await accountBalance(c, acc);
out('confirm (what the web sends for NEW lines: no separateMovement)', res);
out('balance (expected 1000 - 72.50 = 927.50)', bal);
out('batch', await batchStatus(c, p.batchId));
const retry = await confirm(c, p.batchId, sel.slice(1));
out('retry same batch', [retry.status, retry.json?.detail]);
const again = await upload(c, acc, FILE, M);
out('reload preview', again.records.map((r) => [r.lineNumber, r.verdict, r.duplicateReason]));
const forced = must(await confirm(c, again.batchId, again.records.slice(1).map((r) => ({ recordId: r.id, categoryId: expense, separateMovement: true }))));
out('recovery: tick lines 3 and 4 as another movement', [forced, await accountBalance(c, acc)]);
// CONTROL: distinct identifiers.
const acc2 = await bankAccount(c, 'Banco 2', 'EUR', '1000.00');
const q = await upload(c, acc2, FILE.replace('-55,30;000000', '-55,30;000001').replace('-7,20;000000', '-7,20;000002'), M);
out('CONTROL distinct ids', [must(await confirm(c, q.batchId, q.records.map((r) => ({ recordId: r.id, categoryId: expense })))), await accountBalance(c, acc2)]);
// CONTROL: same file, no identifier column mapped.
const acc3 = await bankAccount(c, 'Banco 3', 'EUR', '1000.00');
const s = await upload(c, acc3, FILE, MAP);
out('CONTROL id column not mapped', [must(await confirm(c, s.batchId, s.records.map((r) => ({ recordId: r.id, categoryId: expense })))), await accountBalance(c, acc3)]);
const defect = p.records.every((r) => r.verdict === 'NEW') && res.imported === 1 && res.skipped === 2 && res.errors.length === 0;
finish(defect, `3 lines all NEW (importable=${p.summary.importable}); confirm imported=${res.imported} skipped=${res.skipped} errors=${res.errors.length}; balance ${bal} instead of 927.50`);
