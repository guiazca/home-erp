// FIN-005: cursor pagination of GET /transactions orders by (date, createdAt) without a unique
// tie-breaker. Rows that tie are skipped and others repeated across pages.
// usage: node FIN-005.mjs <apiBase>      (instance with registration open)
// Ties are produced through the API only: concurrent creations on the same civil date.
import { household, check, finish } from './_lib.mjs';
const { api, cat, account } = await household();
const acc = await account('Conta');
const category = cat('Outros / Diversos');
const TOTAL = 600, PARALLEL = 24;
let i = 0;
await Promise.all(Array.from({ length: PARALLEL }, async () => {
  while (i < TOTAL) { const n = i++; await api.ok('POST', '/transactions/expense', { accountId: acc, categoryId: category, amount: '1.00', currency: 'EUR', date: '2026-03-10', description: `linha ${n}` }); }
}));
const results = {};
for (const limit of [1, 2, 7, 50]) {
  const seen = [];
  let cursor;
  for (let page = 0; page < 2000; page++) {
    const r = await api.ok('GET', `/transactions?from=2026-03-10&to=2026-03-10&limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`);
    seen.push(...r.items.map((x) => x.id));
    cursor = r.nextCursor;
    if (!cursor) break;
  }
  const unique = new Set(seen).size;
  results[limit] = { rowsReturned: seen.length, distinct: unique, repeated: seen.length - unique, neverShown: TOTAL - unique };
  console.log(`limit=${limit}: ${JSON.stringify(results[limit])}`);
}
check('every movement is returned exactly once for every page size', true, Object.values(results).every((r) => r.repeated === 0 && r.neverShown === 0));
finish();
