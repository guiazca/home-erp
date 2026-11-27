// Client disconnects after sending; half-sent bodies; slow bodies. usage: node abort.mjs <api> [rounds]
import net from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { API, household, must, one, uniq, today } from './lib.mjs';
import { invariants } from './invariants.mjs';
const ROUNDS = Number(process.argv[3] ?? 20);
const hh = await household(); const c = hh.c; const A = await hh.account('A'); const card = await hh.card();
const url = new URL(API); const date = today();
const head = (path, len) => `POST /api/v1${path} HTTP/1.1\r\nHost: ${url.host}\r\nContent-Type: application/json\r\nContent-Length: ${len}\r\nCookie: ${c.cookie}\r\n\r\n`;
function send(path, payload, { upto = payload.length, then = 'destroy', after = 0 } = {}) {
  return new Promise((resolve) => {
    const s = net.connect(Number(url.port), url.hostname, () => {
      s.write(head(path, Buffer.byteLength(payload)) + payload.slice(0, upto), async () => { if (after) await delay(after); if (then === 'destroy') s.destroy(); else s.end(); resolve(); });
    });
    s.on('error', () => resolve());
  });
}
const count = (d) => Number(one(`select count(*) from transactions where "householdId"='${hh.id}' and description like '${d}%'`));
const settle = async (d, ms = 4000) => { let last = -1; for (let i = 0; i < ms / 200; i++) { await delay(200); const n = count(d); if (n === last && i > 3) return n; last = n; } return last; };
const cases = {
  'expense': () => { const d = uniq('ab-exp'); return { d, path: '/transactions/expense', body: { accountId: A, categoryId: hh.expenseCat, amount: '3.00', currency: 'EUR', date, description: d }, full: 1 }; },
  'installment 60x': () => { const d = uniq('ab-ins'); return { d, path: '/transactions/installment-purchase', body: { cardId: card.id, categoryId: hh.expenseCat, totalAmount: '60.00', installmentCount: 60, currency: 'EUR', purchaseDate: date, description: d }, full: 60 }; },
};
for (const [name, make] of Object.entries(cases)) {
  const o = { name, rounds: 0, abortRightAfterFullSend: {}, afterClientRetry: {}, halfBody: {}, bodyOneByteShort: {} };
  for (let r = 0; r < ROUNDS; r++) {
    const k = make(); const payload = JSON.stringify(k.body);
    await send(k.path, payload, { then: r % 2 ? 'destroy' : 'end' });
    const applied = await settle(k.d);
    o.abortRightAfterFullSend[`${r % 2 ? 'RST/destroy' : 'FIN'}: applied ${applied}/${k.full}`] = (o.abortRightAfterFullSend[`${r % 2 ? 'RST/destroy' : 'FIN'}: applied ${applied}/${k.full}`] ?? 0) + 1;
    const retry = await c.post(k.path, k.body); const n = await settle(k.d);
    const key = `retry ${retry.status} -> ${n}/${k.full}`; o.afterClientRetry[key] = (o.afterClientRetry[key] ?? 0) + 1;
    for (const [slot, upto] of [['halfBody', Math.floor(payload.length / 2)], ['bodyOneByteShort', payload.length - 1]]) {
      const h = make(); const p2 = JSON.stringify(h.body);
      await send(h.path, p2, { upto: upto === payload.length - 1 ? p2.length - 1 : Math.floor(p2.length / 2), after: 20 });
      const x = `applied ${await settle(h.d, 1200)}`; o[slot][x] = (o[slot][x] ?? 0) + 1;
    }
    o.rounds++;
  }
  console.log(JSON.stringify(o));
}
// slow bodies: 40 connections that never finish must not block other users
const stuck = await Promise.all(Array.from({ length: 40 }, () => new Promise((res) => { const s = net.connect(Number(url.port), url.hostname, () => { s.write(head('/transactions/expense', 500) + '{"a":', () => res(s)); }); s.on('error', () => res(s)); })));
const probes = []; for (let i = 0; i < 5; i++) { const r = await c.get('/accounts'); const w = await c.post('/transactions/expense', { accountId: A, categoryId: hh.expenseCat, amount: '1.00', currency: 'EUR', date, description: uniq('probe') }); probes.push(`${r.status}/${w.status} ${r.ms}+${w.ms}ms`); }
console.log(JSON.stringify({ name: '40 unfinished bodies held open', probes }));
stuck.forEach((s) => s.destroy()); await delay(500);
console.log('INVARIANTS', JSON.stringify(invariants(undefined, hh.id)));
