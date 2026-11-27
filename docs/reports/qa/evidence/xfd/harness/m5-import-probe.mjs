import { boot, setup } from './_lib.mjs';
const api = await setup(boot());
const acc = await api.account('Conta'); const cat = await api.category('Cat');
const content = 'date,description,amount\n' + Array.from({ length: 150 }, (_, i) => `2026-05-10,linha ${i},-${i + 1}.00`).join('\n') + '\n';
const batch = await api.post('/imports', { accountId: acc, filename: 'sintetico.csv', content, mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } });
const id = batch.batchId ?? batch.id;
const prev = await api.get(`/imports/${id}/preview`);
const recs = prev.records ?? prev.items;
await api.post(`/imports/${id}/confirm`, { selections: recs.map((r) => ({ recordId: r.id, categoryId: cat })) });
for (const limit of [3, 7, 10]) {
  const seen = []; let cursor = null;
  do { const r = await api.get(`/transactions?from=2026-05-10&to=2026-05-10&limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`); seen.push(...r.items.map((t) => t.id)); cursor = r.nextCursor; } while (cursor && seen.length < 400);
  console.log(`single-user import of ${recs.length}: limit=${limit} returned=${seen.length} unique=${new Set(seen).size}`);
}
