// M7: installment purchase with more decimals than the currency allows changes the total. Fresh empty database.
import { boot, setup, micro, fmt, verdicts, control } from './_lib.mjs';
const api = await setup(boot());
const cat = await api.category('Cat'); const acc = await api.account('Conta');
let n = 0;
async function buy(currency, total, count, extra = {}) {
  const card = await api.post('/cards', { name: `Cartao ${++n}`, currency, closingDay: 10, dueDay: 20 });
  const r = await api.raw('POST', '/transactions/installment-purchase', { cardId: card.id, categoryId: cat, totalAmount: total, installmentCount: count, currency, purchaseDate: '2026-03-05', description: `compra ${n}`, ...extra });
  if (r.status >= 300) { console.log(`${currency} ${total}/${count}: HTTP ${r.status} ${r.json?.detail}`); return null; }
  const items = (await api.get(`/transactions?accountId=${card.accountId}&limit=200`)).items;
  const sum = items.reduce((s, t) => s + micro(t.amount), 0n);
  const statements = await api.get(`/cards/${card.id}/statements`);
  const stSum = (statements.items ?? statements).reduce((s, x) => s + micro(x.totalAmount), 0n);
  const asked = extra.financedAmount ?? total;
  console.log(`${currency} total=${total}${extra.financedAmount ? ` financed=${extra.financedAmount}` : ''} n=${count}: parts=${items.map((t) => t.amount).reverse().join(',')} sum=${fmt(sum)} statements=${fmt(stSum)} diff=${fmt(sum - micro(asked))}`);
  return { sum, diff: sum - micro(asked) };
}
const c1 = await buy('EUR', '100.00', 3);
const c2 = await buy('JPY', '1000', 3);
const c3 = await buy('KWD', '10.005', 2);
control('amounts within currency precision keep the total', [c1, c2, c3].every((c) => c.diff === 0n), 'EUR/JPY/KWD');
const cases = [await buy('EUR', '100.005', 3), await buy('EUR', '100.015', 3), await buy('EUR', '99.999999', 2), await buy('JPY', '1000.5', 3), await buy('KWD', '10.0005', 2), await buy('EUR', '10.004', 1)];
await buy('EUR', '100', 3, { financedAmount: '100.009' });
// Contrast: an ordinary expense with the same input.
const id = await api.expense(acc, cat, '100.005', '2026-03-05', 'simples-100005');
const plain = (await api.get('/transactions?search=simples-100005')).items[0].amount;
console.log(`ordinary expense 100.005 stored as ${plain}`);
const changed = cases.filter((c) => c && c.diff !== 0n);
verdicts([['M7', changed.length > 0, `${changed.length} purchases accepted with a different total: diffs ${changed.map((c) => fmt(c.diff)).join(', ')}`]]);
