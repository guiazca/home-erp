// CON-005: two DIFFERENT expenses naming the same new merchant at the same time: one is refused with an unrelated 409.
// usage: node CON-005.mjs <apiBase>
import { household, uniq, verdict } from './_client.mjs';
const h = await household(); const accountId = await h.account(); const seen = []; let refused = 0;
for (let round = 0; round < 5; round++) {
  const merchantName = uniq('Mercado Novo');
  const rs = await Promise.all(['12.50', '7.30'].map((amount) => h.c.post('/transactions/expense', { accountId, categoryId: h.expenseCat, amount, currency: 'EUR', date: '2026-11-20', description: uniq('compra distinta'), merchantName })));
  refused += rs.filter((r) => r.status >= 300).length; seen.push(rs.map((r) => `${r.status}${r.status >= 300 ? ' ' + r.json?.detail : ''}`).join(' | '));
}
verdict(refused > 0, `${refused} of 10 legitimate, different expenses refused. e.g. ${seen[0]}`);
