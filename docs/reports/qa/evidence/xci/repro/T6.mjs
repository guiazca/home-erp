// T6 (XCI-006): selected lines are skipped without any reason and the batch is closed; an empty confirmation closes it too.
// usage: node T6.mjs <apiBaseUrl>   (fresh empty database)
import { randomUUID } from 'node:crypto';
import { hardTimeout, base, must, setup, bankAccount, accountBalance, upload, confirm, batchStatus, out, MAP, finish } from '../lib/h.mjs';
hardTimeout();
const { c, expense, income } = await setup(base(), 't6');
let n = 0; const silent = [];
async function scenario(label, content, selectionsOf, { account, mapping = MAP } = {}) {
  const acc = account ?? (await bankAccount(c, `Conta ${++n}`, 'EUR', '1000.00'));
  const p = await upload(c, acc, content, mapping);
  const selections = await selectionsOf(p, acc);
  const res = must(await confirm(c, p.batchId, selections));
  const status = await batchStatus(c, p.batchId);
  const retry = await confirm(c, p.batchId, p.records.map((r) => ({ recordId: r.id, categoryId: expense })));
  out(label, { sent: selections.length, ...res, status, retry: [retry.status, retry.json?.detail] });
  const isSilent = res.skipped === selections.length - res.imported && res.errors.length === 0 && status === 'CONFIRMED' && retry.status === 400;
  silent.push([label, isSilent]);
  return { acc, p };
}
const ONE = 'date;description;amount\n10/10/2026;CAFE;-10,00\n';
await scenario('S1 empty selection list', ONE, () => []);
await scenario('S2 selected line without category', ONE, (p) => [{ recordId: p.records[0].id }]);
await scenario('S3 unknown record id', ONE, () => [{ recordId: randomUUID(), categoryId: expense }]);
await scenario('S4 selected line with unreadable amount', 'date;description;amount\n10/10/2026;CAFE;abc\n', (p) => [{ recordId: p.records[0].id, categoryId: expense }]);
await scenario('S5 link to a movement that does not match', ONE, (p) => [{ recordId: p.records[0].id, linkToTransactionId: randomUUID() }]);
// S8: same line confirmed from a second preview opened earlier (duplicate refused without reason).
const a2 = await bankAccount(c, 'Conta dupla 2', 'EUR', '1000.00');
const x = await upload(c, a2, ONE); const y = await upload(c, a2, ONE);
must(await confirm(c, x.batchId, [{ recordId: x.records[0].id, categoryId: expense }]));
const ry = must(await confirm(c, y.batchId, [{ recordId: y.records[0].id, categoryId: expense }]));
out('S8 second preview of an already imported line', { ...ry, status: await batchStatus(c, y.batchId) });
silent.push(['S8', ry.skipped === 1 && ry.errors.length === 0]);
// Mixed: one valid and one silently skipped.
await scenario('S9 bank account: one line imported + one selected without category', 'date;description;amount\n10/10/2026;COMPRA;-10,00\n11/10/2026;SEM CATEGORIA;-5,00\n', (p) => [{ recordId: p.records[0].id, categoryId: expense }, { recordId: p.records[1].id }]);
// CONTROL: a refusal WITH a reason keeps the batch open.
const k = await bankAccount(c, 'Conta controlo', 'EUR', '1000.00');
const kp = await upload(c, k, ONE);
const kr = must(await confirm(c, kp.batchId, [{ recordId: kp.records[0].id, categoryId: income }]));
out('CONTROL wrong category type', { ...kr, status: await batchStatus(c, kp.batchId) });
// Recovery after S1: upload again.
const r1 = await bankAccount(c, 'Conta recuperacao', 'EUR', '1000.00');
const z = await upload(c, r1, ONE); must(await confirm(c, z.batchId, []));
const z2 = await upload(c, r1, ONE);
out('RECOVERY reload after empty confirmation', { warnings: z2.warnings, verdict: z2.records[0].verdict, confirm: must(await confirm(c, z2.batchId, [{ recordId: z2.records[0].id, categoryId: expense }])) });
out('silent+closed per scenario', silent);
finish(silent.find((s) => s[0] === 'S1 empty selection list')[1] && silent.find((s) => s[0] === 'S2 selected line without category')[1], `${silent.filter((s) => s[1]).length} of ${silent.length} scenarios skipped without reason`);
