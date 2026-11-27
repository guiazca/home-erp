// T4 (XCI-004): confirming two identical legitimate lines in an order other than the file order imports only one.
// usage: node T4.mjs <apiBaseUrl>   (fresh empty database)
import { hardTimeout, base, must, setup, bankAccount, accountBalance, upload, confirm, batchStatus, brief, out, finish } from '../lib/h.mjs';
hardTimeout();
const { c, expense } = await setup(base(), 't4');
const FILE = 'date;description;amount\n10/10/2026;CAFE CENTRAL;-2,50\n10/10/2026;CAFE CENTRAL;-2,50\n';
let n = 0;
async function trial(order, separate = []) {
  const acc = await bankAccount(c, `Conta ${++n}`, 'EUR', '100.00');
  const p = await upload(c, acc, n % 2 ? FILE : FILE);
  const sel = order.map((i) => ({ recordId: p.records[i].id, categoryId: expense, ...(separate.includes(i) ? { separateMovement: true } : {}) }));
  const res = must(await confirm(c, p.batchId, sel));
  const retry = await confirm(c, p.batchId, sel);
  return { acc, p, res, balance: await accountBalance(c, acc), status: await batchStatus(c, p.batchId), retry: [retry.status, retry.json?.detail] };
}
const first = await trial([0, 1]);
out('preview', brief(first.p.records)); out('preview reason line 2', first.p.records[1].duplicateReason);
out('CONTROL file order, no flags', [first.res, first.balance]);
const web1 = await trial([0, 1], [1]);
out('CONTROL web order when line 1 is preselected or ticked first: [L1, L2+separate]', [web1.res, web1.balance]);
let lost = 0;
for (let i = 0; i < 5; i++) {
  const r = await trial([1, 0]);
  if (i === 0) out('API reverse order, no flags', { res: r.res, balance: r.balance, status: r.status, retry: r.retry });
  if (r.res.imported === 1 && r.res.errors.length === 0 && r.status === 'CONFIRMED') lost++;
}
out('reverse order losing one line', `${lost} of 5`);
let lostWeb = 0; let sample;
for (let i = 0; i < 5; i++) {
  // What the web sends when the person ticks the "Duplicado" line 2 BEFORE line 1 (or unticks and re-ticks line 1).
  const r = await trial([1, 0], [1]);
  sample ??= r;
  if (r.res.imported === 1 && r.res.errors.length === 0 && r.status === 'CONFIRMED') lostWeb++;
}
out('web order [L2+separate, L1]', { res: sample.res, balance: sample.balance, status: sample.status, retry: sample.retry });
out('web order losing one line', `${lostWeb} of 5`);
// Recovery: loading the same file again.
const again = await upload(c, sample.acc, FILE);
out('recovery preview', brief(again.records));
const plain = must(await confirm(c, again.batchId, [{ recordId: again.records[0].id, categoryId: expense }]));
out('recovery without the override flag', plain);
const again2 = await upload(c, sample.acc, FILE);
const forced = must(await confirm(c, again2.batchId, [{ recordId: again2.records[0].id, categoryId: expense, separateMovement: true }]));
out('recovery ticking one "Duplicado" line (web sends separateMovement)', [forced, await accountBalance(c, sample.acc)]);
finish(lost === 5 && lostWeb === 5, `expected balance 95.00 after two coffees of 2.50 from 100.00; got ${sample.balance} with imported=1, errors=[] and batch CONFIRMED (API ${lost}/5, web-shaped payload ${lostWeb}/5)`);
