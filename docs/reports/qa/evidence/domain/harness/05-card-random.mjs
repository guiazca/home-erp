import { household, cardInvariants, snapshot, rng, cents, M, S, oracleCycle, oracleCycleOfMonth, ymAdd, sql, recorder } from './lib.mjs';
const R = recorder('05-card-random');
const SEEDS = (process.env.SEEDS ?? '1101,2202,3303,4404,5505,6606').split(',').map(Number);
const OPS = Number(process.env.OPS ?? 110);
const dateOf = (n) => new Date(Date.UTC(2027, 10, 15) + n * 86400000).toISOString().slice(0, 10); // Nov 2027 .. mid 2028
for (const seed of SEEDS) {
  const g = rng(seed);
  const h = await household();
  const bank = await h.account('Banco', { openingBalance: '1000000' });
  const cd = g.pick([1, 15, 28, 29, 30, 31]), dd = g.pick([5, 10, 28, 31]);
  const card = await h.card(`R${seed}`, cd, dd);
  const live = []; // {id, kind, amount(BigInt), closing}
  const counts = {}; let refused = 0; let failed = null; let expectedBank = M('1000000');
  for (let op = 0; op < OPS && !failed; op++) {
    const kind = g.pick(['buy', 'buy', 'buy', 'refund', 'refund', 'plan', 'pay', 'pay', 'overpay', 'cancel', 'cancel', 'incomeRefund']);
    const date = dateOf(g.int(0, 220));
    let desc = `${op} ${kind}`;
    if (kind === 'buy' || kind === 'incomeRefund' || kind === 'refund') {
      const amount = cents(g.int(1, 40000));
      const body = kind === 'buy' ? ['/transactions/expense', { cardId: card.id, categoryId: h.expCat, amount, currency: 'EUR', date, description: desc }]
        : kind === 'refund' ? ['/transactions/card-refund', { cardId: card.id, categoryId: h.incCat, amount, date, description: desc, idempotencyKey: `rnd-${seed}-${op}-key` }]
        : ['/transactions/income', { accountId: card.accountId, categoryId: h.incCat, amount, currency: 'EUR', date, description: desc }];
      const r = await h.post(...body);
      live.push({ id: r.id, kind, effect: kind === 'buy' ? M(amount) : -M(amount), closing: oracleCycle(date, cd, dd).closing });
    } else if (kind === 'plan') {
      const total = cents(g.int(100, 90000)), n = g.int(2, 14);
      const r = await h.post('/transactions/installment-purchase', { cardId: card.id, categoryId: h.expCat, totalAmount: total, installmentCount: n, currency: 'EUR', purchaseDate: date, description: desc });
      const rows = sql(`select t.id, i.amount, s."closingDate" from installments i join transactions t on t."installmentId"=i.id join card_statements s on s.id=i."cardStatementId" where i."planId"='${r.planId}' order by i.sequence`);
      const first = oracleCycle(date, cd, dd);
      rows.forEach((x, k) => { const [y, m] = ymAdd(first.y, first.m, k); const want = oracleCycleOfMonth(y, m, cd, dd).closing; if (x[2] !== want) failed = `plan cycle ${x[2]} != ${want}`; live.push({ id: x[0], kind: 'inst', effect: M(x[1]), closing: want }); });
    } else if (kind === 'pay' || kind === 'overpay') {
      const sts = (await h.get(`/cards/${card.id}/statements`)).slice().reverse();
      const owing = sts.filter((s) => M(s.outstanding) > 0n);
      let body, amountM;
      if (kind === 'pay') {
        if (!owing.length) { op--; continue; }
        const target = g.next() < 0.5 ? owing[0] : g.pick(owing);
        const o = M(target.outstanding) / 10000n;
        amountM = M(cents(g.next() < 0.4 ? Number(o) : g.int(1, Number(o))));
        body = { statementId: target.id };
      } else {
        const base = owing.length ? M(owing[0].outstanding) : 0n;
        amountM = base + M(cents(g.int(1, 20000)));
        body = { allowExcess: true, idempotencyKey: `rnd-${seed}-${op}-pay` };
      }
      const r = await h.api.post('/transactions/card-payment', { cardId: card.id, fromAccountId: bank, amount: S(amountM), date, ...body });
      if (r.status !== 201) failed = `payment refused unexpectedly ${r.status} ${r.json?.detail}`;
      else {
        const [[sid]] = sql(`select s."closingDate" from transactions t join card_statements s on s.id=t."cardStatementId" where t.id='${r.json.id}'`);
        live.push({ id: r.json.id, kind: 'payment', paid: amountM, closing: sid }); expectedBank -= amountM;
      }
    } else if (kind === 'cancel') {
      if (!live.length) { op--; continue; }
      const idx = g.int(0, live.length - 1);
      const r = await h.api.del(`/transactions/${live[idx].id}`, { reason: 'aleatorio' });
      if (r.status !== 200) { failed = `cancel refused ${r.status} ${r.json?.detail}`; } else { if (live[idx].kind === 'payment') expectedBank += live[idx].paid; live.splice(idx, 1); }
    }
    counts[kind] = (counts[kind] ?? 0) + 1;
    if (!failed) {
      const p = await cardInvariants(h, card);
      // independent per-cycle sums from my own record of what I sent
      const mine = new Map();
      for (const x of live) { const v = mine.get(x.closing) ?? { total: 0n, paid: 0n }; if (x.kind === 'payment') v.paid += x.paid; else v.total += x.effect; mine.set(x.closing, v); }
      const api = await h.get(`/cards/${card.id}/statements`);
      for (const s of api) { const v = mine.get(s.closingDate) ?? { total: 0n, paid: 0n }; if (M(s.totalAmount) !== v.total || M(s.paidAmount) !== v.paid) p.push(`my record ${s.closingDate}: ${S(v.total)}/${S(v.paid)} api ${s.totalAmount}/${s.paidAmount}`); }
      for (const k of mine.keys()) if (!api.some((s) => s.closingDate === k)) p.push('missing statement ' + k);
      const accounts = await h.get('/accounts');
      if (accounts.find((a) => a.id === bank).balance !== S(expectedBank)) p.push(`bank ${accounts.find((a) => a.id === bank).balance} != ${S(expectedBank)}`);
      if (p.length) failed = `op ${op} ${kind}: ${p.slice(0, 4).join(' ; ')}`;
    }
  }
  R.check(`seed ${seed} (closing ${cd}, due ${dd}) ${OPS} ops ${JSON.stringify(counts)}: invariants after every op`, null, failed);
}

R.section('order independence: same purchases/refunds/cancels/payments in seeded permutations');
for (const seed of [77, 78, 79]) {
  const g = rng(seed);
  const months = ['2027-11', '2027-12', '2028-01', '2028-02', '2028-03', '2028-04'];
  const items = [];
  for (let i = 0; i < 22; i++) items.push({ t: g.next() < 0.65 ? 'buy' : 'refund', amount: cents(g.int(100, 50000)), date: `${g.pick(months)}-${String(g.int(1, 28)).padStart(2, '0')}`, i });
  // payments target a cycle by closing date; they are applied against an existing statement
  const pays = [{ closingIdx: 0, amount: '1.00' }, { closingIdx: 1, amount: '2.50' }, { closingIdx: 2, amount: '3.25' }];
  const snaps = [];
  for (let perm = 0; perm < 6; perm++) {
    const pr = rng(seed * 100 + perm);
    const h = await household();
    const bank = await h.account('Banco');
    const card = await h.card('P', 28, 10);
    // seed the statements the payments target, with a marker purchase that is part of every run
    const order = pr.shuffle(items);
    const created = [];
    // payments are interleaved: each is applied as soon as it is legal (statement exists and still owes it)
    const pending = pr.shuffle(pays);
    const tryPay = async () => {
      const sts = (await h.get(`/cards/${card.id}/statements`)).slice().reverse();
      for (let k = pending.length - 1; k >= 0; k--) {
        const [y, m] = ymAdd(2027, 11, pending[k].closingIdx); const closing = oracleCycleOfMonth(y, m, 28, 10).closing;
        const s = sts.find((x) => x.closingDate === closing);
        if (!s || M(s.outstanding) < M(pending[k].amount) || pr.next() < 0.5) continue;
        await h.post('/transactions/card-payment', { cardId: card.id, fromAccountId: bank, amount: pending[k].amount, date: '2028-05-01', statementId: s.id });
        pending.splice(k, 1);
      }
    };
    // a fixed anchor purchase per targeted cycle so that every payment is eventually legal
    for (const d of ['2027-11-02', '2027-12-02', '2028-01-02']) await h.post('/transactions/expense', { cardId: card.id, categoryId: h.expCat, amount: '1000.00', currency: 'EUR', date: d, description: 'anchor' });
    for (const it of order) {
      const r = it.t === 'buy'
        ? await h.post('/transactions/expense', { cardId: card.id, categoryId: h.expCat, amount: it.amount, currency: 'EUR', date: it.date, description: `i${it.i}` })
        : await h.post('/transactions/card-refund', { cardId: card.id, categoryId: h.incCat, amount: it.amount, date: it.date, description: `i${it.i}`, idempotencyKey: `perm-${seed}-${perm}-${it.i}` });
      created.push({ ...it, id: r.id });
      if (it.i % 5 === 0) await h.ok('DELETE', `/transactions/${r.id}`, { reason: 'permutacao' });
      await tryPay();
    }
    for (let k = 0; k < 20 && pending.length; k++) await tryPay();
    if (pending.length) throw new Error('payments left');
    const inv = await cardInvariants(h, card);
    if (inv.length) R.check(`perm ${perm} invariants`, [], inv);
    snaps.push(await snapshot(h, card));
  }
  const strip = (s) => s.map((l) => l.replace(/ [A-Z_]+$/, ''));
  R.check(`seed ${seed}: 6 permutations give identical statements (amounts, dates)`, true, snaps.every((s) => JSON.stringify(strip(s)) === JSON.stringify(strip(snaps[0]))));
  const statusSets = new Set(snaps.map((s) => s.map((l) => l.split(' ').at(-1)).join(',')));
  R.log(`  distinct status vectors across permutations: ${statusSets.size}: ${[...statusSets].join('  |  ')}`);
}
R.done();
