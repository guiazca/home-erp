// How often do rows created by ONE ordinary import confirmation tie on (date, createdAt)?
import { household } from '../repro/_lib.mjs';
const { api, cat, account } = await household();
const acc = await account('Importa');
const content = ['date;description;amount', ...Array.from({ length: 400 }, (_, i) => `2026-03-10;imp ${i};-${i + 1}.00`)].join('\n');
const b = await api.ok('POST', '/imports', { accountId: acc, filename: 'x.csv', content, mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } });
const pv = await api.ok('GET', `/imports/${b.batchId ?? b.id}/preview`);
await api.ok('POST', `/imports/${b.batchId ?? b.id}/confirm`, { selections: (pv.records ?? pv.rows ?? pv.items).map((r) => ({ recordId: r.id ?? r.recordId, categoryId: cat('Outros / Diversos') })) });
for (const limit of [1, 7, 100]) {
  const seen = []; let cursor;
  do { const r = await api.ok('GET', `/transactions?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}`); seen.push(...r.items.map((x) => x.id)); cursor = r.nextCursor; } while (cursor && seen.length < 2000);
  console.log(`limit=${limit} returned=${seen.length} distinct=${new Set(seen).size} of 400`);
}
