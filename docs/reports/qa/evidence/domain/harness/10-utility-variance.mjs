import { household, rng, M, S, recorder } from './lib.mjs';
const R = recorder('10-utility-variance');
const h = await household();
const mkP = async (name) => (await h.post('/providers', { name })).id;
const ym = (i) => { const y = 2024 + Math.floor(i / 12), m = (i % 12) + 1; return `${y}-${String(m).padStart(2, '0')}`; };
const bill = (providerId, i, total, extra = {}) => h.post('/bills', { providerId, periodStart: `${ym(i)}-01`, periodEnd: `${ym(i)}-28`, issueDate: `${ym(i)}-28`, dueDate: `${ym(i)}-28`, totalAmount: total, currency: 'EUR', ...extra });
// ---- exact rationals ----
const gcd = (a, b) => (b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b));
const F = (n, d = 1n) => { if (d < 0n) { n = -n; d = -d; } const g = gcd(n, d) || 1n; return [n / g, d / g]; };
const add = (a, b) => F(a[0] * b[1] + b[0] * a[1], a[1] * b[1]), neg = (a) => [-a[0], a[1]], sub = (a, b) => add(a, neg(b)), mul = (a, b) => F(a[0] * b[0], a[1] * b[1]), div = (a, b) => F(a[0] * b[1], a[1] * b[0]);
const fm = (s) => F(M(s), 1000000n);
const near = (rational, text, tolMicro = 1n) => { if (text === null) return false; const t = M(text); const diff = rational[0] * 1000000n - t * rational[1]; return (diff < 0n ? -diff : diff) <= tolMicro * rational[1]; };

R.section('seeded random decomposition (seed 9091, 60 pairs) against exact rational oracle');
const g = rng(9091); let bad = [];
for (let k = 0; k < 60; k++) {
  const p = await mkP(`EDP-${k}`);
  const mk = () => { const q = g.int(1, 900000), unit = g.int(500, 4000), tax = g.int(0, 3000), fee = g.int(0, 900); const energy = Math.round((q * unit) / 100000); return { qty: S(BigInt(q) * 1000n), total: S(BigInt(energy + tax + fee) * 10000n), tax: S(BigInt(tax) * 10000n), fee: S(BigInt(fee) * 10000n), energy: S(BigInt(energy) * 10000n) }; };
  const a = mk(), b = mk();
  const withLines = k % 3 !== 0;
  const lines = (x) => [{ description: 'energia', lineType: 'ENERGY', amount: x.energy }, ...(x.tax !== '0.000000' ? [{ description: 'iva', lineType: 'TAX', amount: x.tax }] : []), ...(x.fee !== '0.000000' ? [{ description: 'potencia', lineType: 'FIXED_FEE', amount: x.fee }] : [])];
  await bill(p, 0, a.total, { consumption: a.qty, consumptionUnit: 'kWh', ...(withLines ? { lines: lines(a) } : {}) });
  const cur = await bill(p, 1, b.total, { consumption: b.qty, consumptionUnit: 'kWh', ...(withLines ? { lines: lines(b) } : {}) });
  const v = await h.get(`/bills/${cur.id}/variance`);
  const T0 = fm(a.total), T1 = fm(b.total);
  const t0 = withLines ? add(fm(a.tax), fm(a.fee)) : F(0n), t1 = withLines ? add(fm(b.tax), fm(b.fee)) : F(0n);
  const E0 = sub(T0, t0), E1 = sub(T1, t1), q0 = fm(a.qty), q1 = fm(b.qty);
  const p0 = div(E0, q0), p1 = div(E1, q1);
  const ce = mul(sub(q1, q0), p0), pe = mul(sub(p1, p0), q1);
  const ok = near(sub(T1, T0), v.totalDelta) && near(ce, v.consumptionEffect, 2n) && near(pe, v.priceEffect, 2n) && (withLines ? near(sub(t1, t0), v.taxEffect) : v.taxEffect === null) && near(F(0n), v.unexplained, 2n) && near(sub(q1, q0), v.consumptionDelta);
  if (!ok) bad.push({ k, a, b, v: { ce: v.consumptionEffect, pe: v.priceEffect, t: v.taxEffect, u: v.unexplained } });
}
R.check('60 decompositions equal the rational oracle (±2 micro)', [], bad.slice(0, 3));

R.section('degradation without data');
const p1 = await mkP('sem leituras'); await bill(p1, 0, '50.00'); let b = await bill(p1, 1, '60.00'); let v = await h.get(`/bills/${b.id}/variance`);
R.check('no readings: no effects, says so', [null, null, true], [v.consumptionEffect, v.priceEffect, v.limitations.some((x) => /Sem leituras/.test(x))]);
const p2 = await mkP('zero consumo'); await bill(p2, 0, '10.00', { consumption: '0' }); b = await bill(p2, 1, '12.00', { consumption: '5' }); v = await h.get(`/bills/${b.id}/variance`);
R.check('zero previous consumption: not decomposed', [null, null], [v.consumptionEffect, v.priceEffect]);
const p3 = await mkP('anterior zero'); await bill(p3, 0, '0.00'); b = await bill(p3, 1, '80.00'); v = await h.get(`/bills/${b.id}/variance`);
R.log(`  previous total 0 -> totalDelta ${v.totalDelta}, percent ${v.totalDeltaPercent}, narrative: ${v.narrative}`);
const p4 = await mkP('readings'); await bill(p4, 0, '20.00', { previousReading: '100', currentReading: '150' }); b = await bill(p4, 1, '24.00', { previousReading: '150', currentReading: '210' }); v = await h.get(`/bills/${b.id}/variance`);
R.check('consumption derived from readings (50 -> 60)', ['10.000000', '4.000000', '0.000000'], [v.consumptionDelta, v.consumptionEffect, v.priceEffect]);

R.section('a NEW non-energy line with identical unit price: is it called a tariff change?');
const p5 = await mkP('linha nova');
const e = (amount) => ({ description: 'Energia 100 kWh x 0,20', lineType: 'ENERGY', quantity: '100', unit: 'kWh', unitPrice: '0.20', amount });
await bill(p5, 0, '20.00', { consumption: '100', lines: [e('20.00')] });
b = await bill(p5, 1, '50.00', { consumption: '100', lines: [e('20.00'), { description: 'Taxa de reposicao (unica)', lineType: 'OTHER', amount: '30.00' }] });
v = await h.get(`/bills/${b.id}/variance`);
R.log(`  priceEffect=${v.priceEffect} unexplained=${v.unexplained} limitations=${JSON.stringify(v.limitations)}`);
R.log(`  narrative: ${v.narrative}`);
R.check('unit price unchanged: one-off line must not be reported as price effect', ['0.000000', '30.000000'], [v.priceEffect, v.unexplained]);
const an = await h.post(`/bills/${b.id}/analyse`);
const item = (await h.get('/inbox')).find((i) => i.subject?.id === b.id);
R.log(`  analyse -> ${JSON.stringify(an)} alert type ${item?.evidence ? '' : ''}${JSON.stringify(item?.title)} / ${(await import('./lib.mjs')).sql(`select type from discrepancies where "billId"='${b.id}' and "detectedByRule"='bill-variance-decomposition'`)[0]?.[0]}`);

R.section('one provider, two contracts: what is the "previous bill"?');
const p6 = await mkP('Operadora com 2 contratos');
const ct = async (name, amount) => (await h.post('/contracts', { providerId: p6, name, currency: 'EUR', startDate: '2024-01-01', contractedAmount: amount })).id;
const net = await ct('Internet casa', '40.00'), mob = await ct('Movel filho', '10.00');
const netPrev = await bill(p6, 0, '40.00', { contractId: net });
const mobPrev = await bill(p6, 0, '10.00', { contractId: mob, periodEnd: `${ym(0)}-29`, dueDate: `${ym(0)}-29`, issueDate: `${ym(0)}-29` });
const netCur = await bill(p6, 1, '40.00', { contractId: net });
v = await h.get(`/bills/${netCur.id}/variance`);
R.log(`  Internet 40 -> 40; compared with ${v.previous?.id === netPrev.id ? 'Internet' : v.previous?.id === mobPrev.id ? 'MOVEL' : '?'}: ${v.narrative}`);
R.check('previous bill belongs to the same contract', netPrev.id, v.previous?.id);
const a2 = await h.post(`/bills/${netCur.id}/analyse`);
R.check('unchanged bill raises no variance alert', 0, a2.discrepancies);

R.section('history of one provider with 40 monthly bills');
const p7 = await mkP('historico longo');
for (let i = 0; i < 40; i++) await bill(p7, i, `${100 + i}.00`, { consumption: '10' });
const hist = await h.get(`/bills/history/${p7}`);
R.log(`  returned ${hist.length}: first ${hist[0].periodEnd} ${hist[0].totalAmount}, last ${hist.at(-1).periodEnd} ${hist.at(-1).totalAmount}; newest registered ${ym(39)}-28 139.00`);
R.check('history includes the newest bill', `${ym(39)}-28`, hist.at(-1).periodEnd);
R.check('average unit price of bill 0 = 100/10', '10.000000', hist[0].averageUnitPrice);

R.section('currencies are never compared');
const p8 = await mkP('moedas'); await bill(p8, 0, '10.00'); b = await bill(p8, 1, '70.00', { currency: 'BRL' }); v = await h.get(`/bills/${b.id}/variance`);
R.check('BRL bill has no EUR previous', null, v.previous);
R.done();
