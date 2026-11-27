// CON-008: a client that lost the response and sends the same request again duplicates the movement (no idempotency key
// accepted on these routes). usage: node CON-008.mjs <apiBase>
import { household, must, uniq, verdict } from './_client.mjs';
const h = await household(); const accountId = await h.account(); const other = await h.account();
const d = uniq('resposta perdida');
const out = {};
for (const [label, path, body] of [
  ['expense', '/transactions/expense', { accountId, categoryId: h.expenseCat, amount: '10.00', currency: 'EUR', date: '2026-11-20', description: `${d} e` }],
  ['income', '/transactions/income', { accountId, categoryId: h.incomeCat, amount: '10.00', currency: 'EUR', date: '2026-11-20', description: `${d} i` }],
  ['transfer', '/transactions/transfer', { fromAccountId: accountId, toAccountId: other, amount: '10.00', currency: 'EUR', date: '2026-11-20', description: `${d} t` }],
]) {
  must(await h.c.post(path, body), label); // first attempt: applied, the response is considered lost
  const withKey = await h.c.post(path, { ...body, idempotencyKey: 'chave-sintetica-12345678' });
  must(await h.c.post(path, body), `${label} retry`);
  const list = must(await h.c.get(`/transactions?limit=200&search=${encodeURIComponent(body.description)}`), 'list').items;
  out[label] = { stored: list.length, idempotencyKeyAccepted: withKey.status < 300, withKeyStatus: withKey.status };
}
verdict(Object.values(out).some((v) => v.stored > 1), JSON.stringify(out));
