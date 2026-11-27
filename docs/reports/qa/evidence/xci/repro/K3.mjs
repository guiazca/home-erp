// K3 (XCI-010): two DIFFERENT expenses with the same new merchant sent together: one is refused as "record already exists".
// usage: node K3.mjs <apiBaseUrl>   (fresh empty database)
import { hardTimeout, base, must, setup, bankAccount, accountBalance, out, finish } from '../lib/h.mjs';
hardTimeout();
const { c, expense, income } = await setup(base(), 'k3');
const acc1 = await bankAccount(c, 'Banco 1', 'EUR', '1000.00');
const acc2 = await bankAccount(c, 'Banco 2', 'EUR', '1000.00');
const exp = (accountId, amount, description, merchantName) => c.post('/transactions/expense', { accountId, categoryId: expense, amount, currency: 'EUR', date: '2026-11-20', description, merchantName });
const listed = async (d) => { const r = must(await c.get(`/transactions?pageSize=200&limit=200&search=${encodeURIComponent(d)}`), 200, 400); return r; };
let refused = 0; const trials = 20; let sample; let accepted = 0;
for (let i = 0; i < trials; i++) {
  const shop = `Loja Nova ${i}`;
  const [a, b] = await Promise.all([exp(i % 2 ? acc1 : acc1, '10.00', `Compra A ${i}`, shop), exp(acc2, '25.00', `Compra B ${i}`, i % 2 ? shop.toUpperCase() : shop)]);
  const st = [a.status, b.status];
  accepted += st.filter((s) => s === 201).length;
  if (st.includes(409)) { refused++; sample ??= { statuses: st, body: [a, b].find((x) => x.status === 409).json?.detail }; }
}
out('different amounts/accounts, same new merchant: trials with a 409', `${refused} of ${trials}`);
out('sample', sample);
const total = 2000 - Number(await accountBalance(c, acc1)) - Number(await accountBalance(c, acc2));
out('accepted requests / money booked (EUR)', [accepted, total.toFixed(2)]);
// Retry of the refused request.
const [x, y] = await Promise.all([exp(acc1, '1.00', 'Retry A', 'Mercearia Retry'), exp(acc2, '2.00', 'Retry B', 'Mercearia Retry')]);
const bad = x.status === 409 ? [acc1, '1.00', 'Retry A'] : y.status === 409 ? [acc2, '2.00', 'Retry B'] : null;
if (bad) out('retry of the refused expense', (await exp(...bad, 'Mercearia Retry')).status);
// CONTROLS: sequential, and parallel with an already existing merchant.
const s1 = await exp(acc1, '1.00', 'Seq A', 'Padaria Sequencial'); const s2 = await exp(acc2, '2.00', 'Seq B', 'Padaria Sequencial');
out('CONTROL sequential', [s1.status, s2.status]);
let ex = 0;
for (let i = 0; i < 10; i++) { const rs = await Promise.all([exp(acc1, '1.00', `E1 ${i}`, 'Padaria Sequencial'), exp(acc2, '2.00', `E2 ${i}`, 'Padaria Sequencial')]); if (rs.some((r) => r.status !== 201)) ex++; }
out('CONTROL parallel, merchant already exists: trials with an error', `${ex} of 10`);
let nm = 0;
for (let i = 0; i < 10; i++) { const rs = await Promise.all([exp(acc1, '1.00', `N1 ${i}`), exp(acc2, '2.00', `N2 ${i}`)]); if (rs.some((r) => r.status !== 201)) nm++; }
out('CONTROL parallel, no merchant: trials with an error', `${nm} of 10`);
finish(refused > 0, `${refused}/${trials} pairs had one legitimate expense refused with 409`);
