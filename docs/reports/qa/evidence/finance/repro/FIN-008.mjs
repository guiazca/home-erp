// FIN-008: an installment purchase with more decimals than the currency allows is accepted and the
// installments add up to a DIFFERENT amount than the purchase (half-even rounding, silently).
// usage: node FIN-008.mjs <apiBase>
import { household, check, finish, D, S } from './_lib.mjs';
const { api, cat } = await household();
const mk = async (name, currency) => (await api.ok('POST', '/cards', { name, currency, closingDay: 20, dueDay: 1 })).id;
const eur = await mk('K EUR', 'EUR'), jpy = await mk('K JPY', 'JPY');
for (const [card, currency, total, count] of [[eur, 'EUR', '100.005', 3], [eur, 'EUR', '10.999999', 3], [jpy, 'JPY', '100.5', 2]]) {
  const description = `plano ${total} ${currency}`;
  const r = await api.raw('POST', '/transactions/installment-purchase', { cardId: card, categoryId: cat('Outros / Diversos'), totalAmount: total, installmentCount: count, currency, purchaseDate: '2025-03-10', description });
  if (r.status >= 400) { check(`${total} ${currency}: refused is acceptable`, true, true); continue; }
  const items = (await api.ok('GET', `/transactions?search=${encodeURIComponent(description)}`)).items;
  check(`${total} ${currency} in ${count}: sum of installments equals the amount accepted`, S(D(total)), S(items.reduce((a, x) => a + D(x.amount), 0n)));
}
finish();
