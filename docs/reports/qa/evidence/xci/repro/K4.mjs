// K4 (XCI-011): two concurrent partial PATCHes store a contract that any single request would be refused for.
// usage: node K4.mjs <apiBaseUrl>   (fresh empty database)
import { hardTimeout, base, must, setup, out, finish } from '../lib/h.mjs';
hardTimeout();
const { c } = await setup(base(), 'k4');
const provider = must(await c.post('/providers', { name: 'Fornecedor Sintetico' })).id;
let n = 0;
const mk = async () => must(await c.post('/contracts', { providerId: provider, name: `Contrato ${++n}`, contractedAmount: '100.00', currency: 'EUR', startDate: '2026-01-01' })).id;
const get = async (id) => { const x = must(await c.get('/contracts')).find((k) => k.id === id); return { contracted: x.contractedAmount, discount: x.discountAmount, start: x.startDate, end: x.endDate }; };
async function trials(label, a, b, bad, count = 20) {
  let hits = 0; let sample; let lastId;
  for (let i = 0; i < count; i++) {
    const id = await mk();
    const rs = await Promise.all([c.patch(`/contracts/${id}`, a), c.patch(`/contracts/${id}`, b)]);
    const s = await get(id);
    if (rs.every((r) => r.status === 204) && bad(s)) { hits++; sample ??= { statuses: rs.map((r) => r.status), stored: s }; lastId = id; }
  }
  out(`${label}: invalid state stored`, `${hits} of ${count}`); out('sample', sample ?? null);
  // CONTROL: the same two requests one after the other, both orders: the second is refused.
  const seq = [];
  for (const [first, second] of [[a, b], [b, a]]) {
    const id = await mk();
    const r1 = await c.patch(`/contracts/${id}`, first); const r2 = await c.patch(`/contracts/${id}`, second);
    seq.push([r1.status, r2.status, r2.json?.detail]);
  }
  out(`CONTROL ${label} sequential`, seq);
  if (lastId) {
    const rename = await c.patch(`/contracts/${lastId}`, { name: `Renomeado ${n}` });
    out('afterwards: rename-only PATCH on the broken contract', [rename.status, rename.json?.detail]);
    const cur = await get(lastId);
    const fix = await c.patch(`/contracts/${lastId}`, cur.discount !== null && Number(cur.discount) > Number(cur.contracted) ? { discountAmount: '10.00' } : { endDate: null });
    out('recovery: PATCH that corrects the pair', fix.status);
  }
  return hits;
}
const d = await trials('discount > contracted amount', { discountAmount: '80.00' }, { contractedAmount: '50.00' }, (s) => Number(s.discount) > Number(s.contracted));
const e = await trials('end before start', { startDate: '2026-06-01' }, { endDate: '2026-03-01' }, (s) => s.end !== null && s.end < s.start);
// CONTROL: manual calendar events validate under a row lock.
let cal = 0;
for (let i = 0; i < 20; i++) {
  const ev = must(await c.post('/calendar/events', { title: `Evento ${i}`, kind: 'OTHER', startDate: '2026-01-01', frequency: 'MONTHLY' })).id;
  await Promise.all([c.patch(`/calendar/events/${ev}`, { startDate: '2026-06-01' }), c.patch(`/calendar/events/${ev}`, { endDate: '2026-03-01' })]);
  const r = must(await c.get(`/calendar/events/${ev}`));
  if (r.endDate && r.endDate < r.startDate) cal++;
}
out('CONTROL calendar event (row lock before validating): invalid state stored', `${cal} of 20`);
finish(d + e > 0, `discount>amount ${d}/20, end<start ${e}/20`);
