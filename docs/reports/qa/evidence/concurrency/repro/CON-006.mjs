// CON-006: partial contract updates validate against the values read BEFORE the lock: two valid requests combine into
// terms the API refuses sequentially; the audit trail records stale "previous" values. usage: node CON-006.mjs <apiBase>
import { household, must, uniq, verdict } from './_client.mjs';
const { c } = await household(); const out = { discountAboveAmount: 0, endBeforeStart: 0, brokenAuditChain: 0, rounds: 12, samples: {} };
const mk = async (extra) => { const providerId = must(await c.post('/providers', { name: uniq('F') }), 'p').id; return must(await c.post('/contracts', { providerId, name: uniq('Contrato'), currency: 'EUR', startDate: '2026-01-01', ...extra }), 'ct').id; };
const get = async (id) => must(await c.get('/contracts'), 'list').find((x) => x.id === id);
for (let r = 0; r < out.rounds; r++) {
  const a = await mk({ contractedAmount: '100.00' });
  const s1 = await Promise.all([c.patch(`/contracts/${a}`, { contractedAmount: '10.00' }), c.patch(`/contracts/${a}`, { discountAmount: '50.00' })]);
  const ca = await get(a); if (Number(ca.discountAmount) > Number(ca.contractedAmount)) { out.discountAboveAmount++; out.samples.discount = { statuses: s1.map((x) => x.status), contractedAmount: ca.contractedAmount, discountAmount: ca.discountAmount }; }
  const b = await mk({ endDate: '2026-12-31' });
  const s2 = await Promise.all([c.patch(`/contracts/${b}`, { startDate: '2026-10-01' }), c.patch(`/contracts/${b}`, { endDate: '2026-03-01' })]);
  const cb = await get(b); if (cb.endDate && cb.endDate < cb.startDate) { out.endBeforeStart++; out.samples.dates = { statuses: s2.map((x) => x.status), startDate: cb.startDate, endDate: cb.endDate }; }
  const d = await mk({ contractedAmount: '30.00' });
  await Promise.all(['31.00', '32.00'].map((v) => c.patch(`/contracts/${d}`, { contractedAmount: v })));
  const hist = must(await c.get(`/contracts/${d}/history`), 'history').map((e) => /contractedAmount: ([\d.]+) → ([\d.]+)/.exec(e.changes ?? '')).filter(Boolean).map((m) => [Number(m[1]), Number(m[2])]);
  if (hist.length === 2 && hist[0][0] === 30 && hist[1][0] === 30) { out.brokenAuditChain++; out.samples.audit = hist.map((x) => x.join('→')); }
}
const control = await mk({ contractedAmount: '100.00' }); await c.patch(`/contracts/${control}`, { contractedAmount: '10.00' }); out.sequentialControlStatus = (await c.patch(`/contracts/${control}`, { discountAmount: '50.00' })).status;
verdict(out.discountAboveAmount + out.endBeforeStart + out.brokenAuditChain > 0, JSON.stringify(out));
