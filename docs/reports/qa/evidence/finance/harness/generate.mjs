#!/usr/bin/env node
// Deterministic, seeded five-year synthetic data generator. Drives ONLY the HTTP API.
//
//   node generate.mjs --base http://127.0.0.1:3342 --seed 1 --scale medium --out <dir>
//     --scale  medium (~7k transactions) | large (~40k transactions) | smoke (1 year, small)
//     --concurrency 8   parallel requests for independent bulk expenses (determinism is kept)
// Needs an EMPTY instance (the first registered user becomes instance administrator,
// registration open). The tiny hand-verified set is a separate script: tiny.mjs.
// Output: <out>/state.json (oracle event log + synthetic logins) and <out>/summary.json.
// Same seed + same scale => same logical operations (see "fingerprint" in summary.json).
import { mkdirSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { makeRng, D, S, cents, monthsRange, monthEnd, ymd, parts, addDaysIso, addYm, cycleOf, closingIn, dueFor, stats, createClient, PASSWORD, minB } from './lib/base.mjs';
import { World } from './lib/world.mjs';
import { replacer } from './lib/oracle.mjs';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((p) => { const [k, ...v] = p.trim().split(' '); return [k, v.join(' ')]; }));
const BASE = args.base ?? 'http://127.0.0.1:3342';
const SEED = args.seed ?? '1';
const SCALE = args.scale ?? 'medium';
const OUT = args.out ?? `./out-${SCALE}-${SEED}`;
const CONC = Number(args.concurrency ?? 8);
const TODAY = args.today ?? '2026-11-26';
const PROFILE = {
  smoke: { from: '2025-12', bulk: 4 },
  medium: { from: '2021-12', bulk: 40 },
  large: { from: '2021-12', bulk: 560 },
}[SCALE];
if (!PROFILE) throw new Error(`unknown scale ${SCALE}`);
const MONTHS = monthsRange(PROFILE.from, TODAY.slice(0, 7));
const OPENING_DATE = `${PROFILE.from}-01`;
const t0 = Date.now();
const refused = []; // operations the API refused although the generator believed them valid

async function attempt(label, fn) {
  try { return await fn(); } catch (e) { refused.push({ label, error: String(e.message).slice(0, 400) }); return null; }
}
async function pool(items, n, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < items.length) { const k = i++; await fn(items[k]); } }));
}

const EXP_CATS = ['Alimentação / Supermercado', 'Alimentação / Restaurantes', 'Alimentação / Café', 'Transporte / Combustível', 'Saúde / Farmácia', 'Lazer / Cultura', 'Compras / Vestuário', 'Compras / Casa', 'Outros / Diversos', 'Educação / Livros'];
const FEE_CAT = 'Impostos e taxas / Taxas bancárias';

// ------------------------------------------------------------------ household definitions
const PLANS = {
  pt: {
    baseCurrency: 'EUR',
    people: [['spouse', 'Pessoa Ficticia B', 'conjuge'], ['viewer', 'Pessoa Ficticia C', 'avo'], ['kid1', 'Crianca Ficticia 1', 'filho'], ['kid2', 'Crianca Ficticia 2', 'filha']],
    accounts: [
      ['pt_me', { name: 'Ordem Ficticia', currency: 'EUR', opening: '3500.25', holder: 'me', country: 'PT', institution: 'Banco Ficticio Um' }],
      ['pt_spouse', { name: 'Conta B Ficticia', currency: 'EUR', opening: '1200.00', holder: 'spouse', country: 'PT', institution: 'Banco Ficticio Dois' }],
      ['pt_joint', { name: 'Conta Conjunta', currency: 'EUR', opening: '800.10', country: 'PT' }],
      // two different accounts with the SAME name, in two institutions
      ['pt_sav_me', { name: 'Poupança', type: 'SAVINGS', currency: 'EUR', opening: '10000', holder: 'me', institution: 'Banco Ficticio Um' }],
      ['pt_sav_sp', { name: 'Poupança', type: 'SAVINGS', currency: 'EUR', opening: '5000', holder: 'spouse', institution: 'Banco Ficticio Dois' }],
      ['pt_cash', { name: 'Dinheiro', type: 'CASH', currency: 'EUR', opening: '100', holder: 'kid1' }],
      ['br_me', { name: 'Conta Corrente BR', currency: 'BRL', opening: '2500.50', holder: 'me', country: 'BR', institution: 'Banco Ficticio BR' }],
      ['br_sp', { name: 'Poupança BR', type: 'SAVINGS', currency: 'BRL', opening: '-150.75', holder: 'spouse', country: 'BR' }],
      ['pt_old', { name: 'Conta Antiga', currency: 'EUR', opening: '50', holder: 'me' }],
      ['pt_pause', { name: 'Conta Pausada', currency: 'EUR', opening: '0', holder: 'spouse' }],
    ],
    cards: [
      ['visa', { name: 'Cartao Ficticio Visa', currency: 'EUR', closingDay: 31, dueDay: 8, limit: '5000', holder: 'me', payFrom: 'pt_me' }],
      ['master', { name: 'Cartao Ficticio Master', currency: 'EUR', closingDay: 15, dueDay: 25, limit: '3000', holder: 'spouse', payFrom: 'pt_spouse' }],
      ['brcard', { name: 'Cartao Ficticio BR', currency: 'BRL', closingDay: 28, dueDay: 5, limit: '8000', holder: 'me', payFrom: 'br_me' }],
    ],
    benefits: [
      ['meal', { name: 'Refeicao Ficticio', currency: 'EUR', opening: '20', holder: 'spouse', expected: '150', day: 28 }],
      ['mealbr', { name: 'Vale Ficticio BR', currency: 'BRL', opening: '0', holder: 'me' }],
    ],
    eurAccounts: ['pt_me', 'pt_spouse', 'pt_joint', 'pt_cash'],
    brlAccounts: ['br_me', 'br_sp'],
    salaries: [['pt_me', '3100.00', 25], ['pt_spouse', '2450.55', 31], ['br_me', '9800.00', 5]],
    foreign: ['BRL', 'EUR'],
    bulkShare: 1,
  },
  br: {
    baseCurrency: 'BRL',
    people: [['kid1', 'Crianca Ficticia 3', 'filho']],
    accounts: [
      ['br_me', { name: 'Corrente BR', currency: 'BRL', opening: '4000', holder: 'me', country: 'BR' }],
      ['br_joint', { name: 'Conjunta BR', currency: 'BRL', opening: '1000.01' }],
      ['pt_me', { name: 'Conta Europa', currency: 'EUR', opening: '900', holder: 'me', country: 'PT' }],
    ],
    cards: [['brcard', { name: 'Cartao BR Ficticio', currency: 'BRL', closingDay: 1, dueDay: 10, holder: 'me' }]],
    benefits: [['mealbr', { name: 'Vale BR', currency: 'BRL', holder: 'kid1' }]],
    eurAccounts: ['pt_me'], brlAccounts: ['br_me', 'br_joint'],
    salaries: [['br_me', '15250.33', 30], ['pt_me', '800.00', 1]],
    foreign: ['EUR', 'BRL'],
    bulkShare: 0.35,
  },
  solo: {
    baseCurrency: 'EUR',
    people: [],
    accounts: [['pt_me', { name: 'Ordem', currency: 'EUR', opening: '100', holder: 'me' }], ['pt_joint', { name: 'Outra', currency: 'EUR', opening: '0' }]],
    cards: [['visa', { name: 'Cartao Solo', currency: 'EUR', closingDay: 29, dueDay: 30 }]],
    benefits: [], eurAccounts: ['pt_me', 'pt_joint'], brlAccounts: [],
    salaries: [['pt_me', '1500', 28]],
    foreign: [],
    bulkShare: 0.15,
  },
};

async function setup(key, plan, rng) {
  const w = new World(BASE, key);
  await w.register({ email: `qa-${key}-${SEED}@exemplo.local`, baseCurrency: plan.baseCurrency, name: `Titular ${key}` });
  for (const [k, n, rel] of plan.people) await w.person(k, n, rel);
  for (const [k, a] of plan.accounts) await w.account(k, { ...a, openingDate: OPENING_DATE });
  for (const [k, c] of plan.cards) await w.card(k, c);
  for (const [k, b] of plan.benefits) await w.benefit(k, { ...b, openingDate: OPENING_DATE });
  return w;
}

async function planningData(w, key, plan, rng, extra) {
  const provs = [['eletricidade', 'Eletro Ficticia', 'electricity'], ['agua', 'Aguas Ficticias', 'water'], ['net', 'Net Ficticia', 'telecom'], ['seguro', 'Seguros Ficticios', 'insurance']];
  extra.providers = {};
  for (const [k, name, serviceType] of provs) extra.providers[k] = (await w.api.ok('POST', '/providers', { name, serviceType, country: 'PT' })).id;
  const cur = plan.baseCurrency;
  const catOf = { eletricidade: 'Moradia / Eletricidade', agua: 'Moradia / Água', net: 'Telecomunicações / Internet', seguro: 'Seguros / Habitação' };
  extra.catOf = catOf;
  extra.contracts = {};
  const start = `${PROFILE.from}-01`;
  for (const [k, amount, priceType, discount] of [['eletricidade', null, 'VARIABLE', null], ['agua', null, 'VARIABLE', null], ['net', '39.90', 'FIXED', '5.00'], ['seguro', '21.35', 'FIXED', null]]) {
    const body = { providerId: extra.providers[k], name: `Contrato ${k}`, priceType, currency: cur, startDate: start, categoryId: w.cat(catOf[k]), frequency: 'MONTHLY', toleranceAmount: '0.05' };
    if (amount) body.contractedAmount = amount;
    if (discount) { body.discountAmount = discount; body.promoEndsOn = addDaysIso(`${addYm(PROFILE.from, 7)}-01`, -1); }
    extra.contracts[k] = (await w.api.ok('POST', '/contracts', body)).id;
    w.note('contract', k, amount ?? '', discount ?? '');
  }
  // historical price changes, in order, dated in the past
  extra.netPrices = [{ from: start, amount: '39.90', discount: '5.00', until: addDaysIso(`${addYm(PROFILE.from, 7)}-01`, -1) }];
  for (const [offset, amount] of [[8, '42.50'], [10, '44.99']]) {
    const from = `${addYm(PROFILE.from, offset)}-01`;
    if (from > TODAY) continue;
    await w.api.ok('PATCH', `/contracts/${extra.contracts.net}`, { contractedAmount: amount, discountAmount: null, promoEndsOn: null, priceEffectiveFrom: from, confirmPastPrice: true });
    extra.netPrices.push({ from, amount, discount: null, until: null });
    w.note('price', from, amount);
  }
  // recurrences (expected charges are only materialised from today on)
  for (const r of [
    { name: 'Renda esperada', expectedAmount: '750.00', frequency: 'MONTHLY', dayOfMonth: 1, categoryId: w.cat('Moradia / Renda'), accountId: w.acc(plan.eurAccounts[0] ?? plan.brlAccounts[0]).id, currency: w.acc(plan.eurAccounts[0] ?? plan.brlAccounts[0]).currency },
    { name: 'Streaming esperado', expectedAmount: '12.99', frequency: 'MONTHLY', dayOfMonth: 31, categoryId: w.cat('Assinaturas / Streaming'), currency: cur },
    { name: 'Seguro anual esperado', expectedAmount: '300', frequency: 'ANNUAL', dayOfMonth: 29, categoryId: w.cat('Seguros / Vida'), currency: cur },
    { name: 'Net esperada', expectedAmount: '44.99', frequency: 'MONTHLY', dayOfMonth: 12, categoryId: w.cat('Telecomunicações / Internet'), currency: cur, contractId: extra.contracts.net },
  ]) {
    await w.api.ok('POST', '/recurring', { startDate: r.name.includes('anual') ? `${addYm(PROFILE.from, 2)}-28` : `${PROFILE.from}-01`, ...r });
    w.note('recurring', r.name);
  }
  // manual calendar events with marked / moved occurrences
  const m1 = await w.manualEvent({ title: 'IMI ficticio', startDate: `${PROFILE.from}-31`.replace(/-31$/, '-31'), frequency: 'MONTHLY', amount: '15.15', currency: 'EUR', amountIsEstimate: false, kind: 'TAX' });
  const m2 = await w.manualEvent({ title: 'Seguro BR ficticio', startDate: `${PROFILE.from}-15`, frequency: 'QUARTERLY', amount: '99.90', currency: 'BRL', kind: 'INSURANCE' });
  await w.manualEvent({ title: 'Evento sem valor', startDate: '2026-11-26' });
  const nominal = (ym, day) => ymd(...parts(`${ym}-01`).slice(0, 2), day);
  await w.occurrence(m1, nominal(addYm(PROFILE.from, 3), 31), { status: 'PAID' });
  await w.occurrence(m1, nominal(addYm(PROFILE.from, 4), 31), { status: 'CANCELLED' });
  await w.occurrence(m2, `${addYm(PROFILE.from, 3)}-15`, { movedTo: `${addYm(PROFILE.from, 3)}-20` });
  // investments: registry only, must never move money
  if (key !== 'solo') {
    const pf = await w.api.ok('POST', '/investments/portfolios', { name: 'Carteira Ficticia', holderPersonId: w.book.people.get('me') });
    for (const a of [{ assetClass: 'CDB', name: 'CDB Ficticio 2028', maturityDate: '2028-01-31', indexer: 'CDI' }, { assetClass: 'ACAO', code: 'FICT3', name: 'Acao Ficticia' }, { assetClass: 'TESOURO_DIRETO', name: 'Tesouro Ficticio' }]) {
      const r = await w.api.ok('POST', '/investments/assets', a);
      if (a.assetClass === 'ACAO') { await w.api.ok('POST', `/investments/assets/${r.id}/archive`); await w.api.ok('POST', `/investments/assets/${r.id}/reactivate`); }
    }
    await w.api.ok('POST', `/investments/portfolios/${pf.id}/archive`);
    await w.api.ok('POST', `/investments/portfolios/${pf.id}/reactivate`);
    w.note('investments');
  }
}

async function run(key, plan) {
  const rng = makeRng(`${SEED}:${key}`);
  const w = await setup(key, plan, rng);
  const extra = { utilityTx: [], bills: [] };
  await planningData(w, key, plan, rng, extra);
  const book = w.book;
  const expensesPool = []; // bank expenses that can be refunded later
  const benefitPurchases = [];
  const bulk = Math.round(PROFILE.bulk * plan.bulkShare);
  const accountsFor = (cur) => (cur === 'EUR' ? plan.eurAccounts : plan.brlAccounts);
  const cardList = plan.cards.map(([k]) => k);

  for (let mi = 0; mi < MONTHS.length; mi++) {
    const ym = MONTHS[mi];
    const [y, m] = parts(`${ym}-01`);
    const last = monthEnd(ym);
    const day = (d) => ymd(y, m, d);
    const clamp = (d) => (d > TODAY ? TODAY : d);
    const rday = () => clamp(day(rng.int(1, 31)));

    // ---- manual FX rates (foreign -> base), with deliberate gaps
    for (const from of plan.foreign.filter((c) => c !== plan.baseCurrency)) {
      const gap = mi % 11 === 4 || mi % 11 === 5; // two whole months in a row without rates
      if (!gap) {
        const value = from === 'BRL' ? `0.${rng.int(15000000, 19999999)}${rng.int(1000, 9999)}` : `${rng.int(5, 6)}.${rng.int(100000000000, 999999999999)}`;
        await w.rate(from, plan.baseCurrency, value, clamp(day(rng.chance(0.5) ? 1 : 3)));
        if (rng.chance(0.25)) await w.rate(from, plan.baseCurrency, from === 'BRL' ? `0.${rng.int(15000000, 19999999)}` : `6.${rng.int(1000, 9999)}`, clamp(day(15)), 'correcao A');
        if (rng.chance(0.1)) await w.rate(from, plan.baseCurrency, from === 'BRL' ? '0.171717171717' : '5.858585858585', clamp(day(15)), 'correcao B mesma data');
      }
    }

    // ---- salaries and fixed items on month boundaries
    for (const [acc, amount, d] of plan.salaries) if (day(d) <= TODAY) await w.income({ acc, cat: 'Rendimentos / Salário', amount, date: day(d) });
    const mainAcc = plan.eurAccounts[0] ?? plan.brlAccounts[0];
    await w.expense({ acc: mainAcc, cat: 'Moradia / Renda', amount: '750.00', date: day(1) });
    if (last <= TODAY) {
      await w.expense({ acc: mainAcc, cat: 'Assinaturas / Streaming', amount: '12.99', date: last });
      if (cardList.length) await w.expense({ card: cardList[0], cat: 'Assinaturas / Software', amount: '9.99', date: last });
    }

    // ---- bulk expenses (independent, parallel)
    const jobs = [];
    for (let i = 0; i < bulk; i++) {
      const useCard = cardList.length && rng.chance(0.3);
      const cur = plan.brlAccounts.length && rng.chance(plan.baseCurrency === 'BRL' ? 0.85 : 0.2) ? 'BRL' : plan.eurAccounts.length ? 'EUR' : 'BRL';
      const date = rday();
      const cat = rng.pick(EXP_CATS);
      const amount = rng.money(0.01, rng.chance(0.03) ? 900 : 60);
      if (useCard) jobs.push({ card: rng.pick(cardList), cat, amount, date });
      else jobs.push({ acc: rng.pick(accountsFor(cur)), cat, amount, date });
    }
    const done = new Array(jobs.length);
    const before = book.txs.size;
    // keys are assigned synchronously in job order; only completion order varies with concurrency
    await pool(jobs.map((j, i) => [j, i]), CONC, async ([j, i]) => { done[i] = await attempt('bulk', () => w.expense(j)); });
    // restore the logical order in the oracle log, so that later random choices do not depend on timing
    const tail = [...book.txs].slice(before).sort((a, b) => Number(a[0].slice(1)) - Number(b[0].slice(1)));
    for (const [k] of tail) book.txs.delete(k);
    for (const [k, v] of tail) { v.seq = ++book.seq; book.txs.set(k, v); }
    expensesPool.push(...done.filter(Boolean));

    // ---- transfers: domestic, international, with and without fees
    if (plan.eurAccounts.length >= 2) {
      const from = plan.eurAccounts[0], to = key === 'pt' ? 'pt_sav_me' : plan.eurAccounts[1];
      await w.transfer({ from, to, amount: rng.money(50, 400), date: rday() });
      if (key === 'pt') {
        await w.transfer({ from: 'pt_spouse', to: 'pt_joint', amount: rng.money(50, 300), date: rday() });
        if (mi % 5 === 0) await w.transfer({ from: 'pt_sav_me', to: 'pt_sav_sp', amount: rng.money(10, 100), date: rday() });
        if (mi % 7 === 0) await w.transfer({ from: 'pt_me', to: 'pt_spouse', amount: rng.money(10, 100), fee: rng.money(0.5, 3), feeCat: FEE_CAT, date: rday() });
        if (day(2) <= TODAY) await w.transfer({ from: 'pt_me', to: 'pt_cash', amount: '60.00', date: day(2) });
      }
    }
    if (plan.eurAccounts.length && plan.brlAccounts.length) {
      const eur = plan.eurAccounts[0], brl = plan.brlAccounts[0];
      if (mi % 2 === 0) await w.transfer({ from: eur, to: brl, amount: rng.money(100, 500), received: rng.money(550, 3000), rate: '5.9123', fee: rng.money(0.99, 8), feeCat: FEE_CAT, date: rday() });
      else await w.transfer({ from: brl, to: eur, amount: rng.money(300, 1500), received: rng.money(50, 280), rate: '0.1699', fee: rng.chance(0.6) ? rng.money(2, 30) : undefined, feeCat: FEE_CAT, date: rday() });
    }
    if (plan.brlAccounts.length >= 2) await w.transfer({ from: plan.brlAccounts[0], to: plan.brlAccounts[1], amount: rng.money(20, 300), date: rday() });

    // ---- archive / reactivate
    if (key === 'pt') {
      if (mi === 3) await w.expense({ acc: 'pt_old', cat: 'Outros / Diversos', amount: '10', date: day(5) });
      if (mi === 4) await w.setArchived('pt_old', true);
      if (mi === Math.min(10, MONTHS.length - 3)) await w.setArchived('pt_pause', true);
      if (mi === Math.min(14, MONTHS.length - 2)) { await w.setArchived('pt_pause', false); await w.income({ acc: 'pt_pause', cat: 'Rendimentos / Outros rendimentos', amount: '33.33', date: day(10) }); }
    }

    // ---- installment purchases spanning years
    if (cardList.length && (mi % 2 === 0)) {
      const count = rng.pick([2, 3, 6, 7, 10, 12, 24, 36, 48]);
      const total = rng.pick(['1000.00', '100.00', '999.99', rng.money(100, 3000)]);
      const adjust = rng.chance(0.1);
      await w.installments({ card: rng.pick(cardList), cat: 'Compras / Eletrónica', total, count, date: rday(), firstStatementMonth: adjust ? addYm(ym, 2) : undefined });
    }

    // ---- bank refunds (partial, full, excess, several expenses at once, unlink)
    if (mi > 0 && expensesPool.length > 5) {
      for (let r = 0; r < 2; r++) {
        const cur = plan.brlAccounts.length && rng.chance(0.3) ? 'BRL' : plan.eurAccounts.length ? 'EUR' : 'BRL';
        const date = clamp(day(rng.int(21, 31)));
        // only the recent part of the pool, so that the harness stays linear at large scale
        const options = expensesPool.slice(-1500).filter((k) => { const t = book.txs.get(k); return !t.cancelled && t.cur === cur && t.date <= date && !t.statement && book.eligible(k) > 1_000_000n; });
        if (!options.length) continue;
        const target = rng.pick(options.slice(-200));
        const eligible = book.eligible(target);
        const mode = rng.pick(['full', 'partial', 'excess', 'multi', 'unlinked']);
        const amount = mode === 'full' ? S(eligible) : mode === 'excess' ? S(eligible + cents(rng.int(1, 5000))) : S(cents(rng.int(1, Number(eligible / 10_000n))));
        const credit = await w.income({ acc: rng.pick(accountsFor(cur)), cat: 'Rendimentos / Reembolsos', amount, date });
        if (mode === 'unlinked') continue;
        if (mode === 'multi') {
          const second = options.filter((k) => k !== target).slice(-50)[0];
          if (second) {
            const a1 = minB(book.eligible(target), D(amount) / 20_000n * 10_000n || 10_000n);
            const a2 = minB(book.eligible(second), D(amount) - a1);
            if (a2 > 0n) { await attempt('link-multi', () => w.link(credit, [[target, S(a1)], [second, S(a2)]])); continue; }
          }
        }
        const linkAmt = minB(D(amount), eligible);
        const ids = await attempt('link', () => w.link(credit, [[target, S(linkAmt)]]));
        if (ids && rng.chance(0.12)) await w.unlink(ids[0]);
      }
    }

    // ---- card purchases returns
    if (cardList.length) {
      const card = rng.pick(cardList);
      const acct = book.cards.get(card).accountKey;
      const date = rday();
      const buys = [...book.txs.values()].filter((t) => !t.cancelled && t.kind === 'EXPENSE' && !t.plan && t.lines[0].acc === acct && t.date <= date && book.eligible(t.key) > 1_000_000n);
      if (buys.length) {
        const p = rng.pick(buys.slice(-100));
        const full = rng.chance(0.4);
        await attempt('card-refund-linked', () => w.cardRefund({ card, cat: 'Rendimentos / Reembolsos', amount: full ? S(book.eligible(p.key)) : S(cents(rng.int(1, Number(book.eligible(p.key) / 10_000n)))), date, purchase: p.key }));
      }
      if (mi % 9 === 0) await w.cardRefund({ card, cat: 'Rendimentos / Reembolsos', amount: rng.money(200, 900), date: rday() }); // may exceed the statement
    }

    // ---- meal benefit cards
    for (const [bk, bdef] of plan.benefits) {
      if (day(28) <= TODAY) await w.topUp(bk, bdef.currency === 'EUR' ? '150.00' : '600.00', day(28));
      for (let i = 0; i < 4; i++) {
        const date = rday();
        const amount = rng.money(3, 45);
        const mixed = i === 3;
        const other = mixed ? { acc: bdef.currency === 'EUR' ? plan.eurAccounts[0] : plan.brlAccounts[0], amount: S(cents(rng.int(1, Number(D(amount) / 10_000n) - 1))) } : undefined;
        benefitPurchases.push(await w.purchase(bk, { amount, date, cat: 'Alimentação / Restaurantes', other }));
      }
      if (mi % 3 === 1) {
        const date = clamp(day(27));
        const options = benefitPurchases.filter((k) => { const t = book.txs.get(k); return !t.cancelled && t.benefit === bk && t.date <= date && book.eligible(k) > 1_000_000n; });
        if (options.length) {
          const p = rng.pick(options);
          const t = book.txs.get(p);
          const cardPaid = -t.lines[0].amt - book.reversalsOf(p).reduce((a, x) => a + x.lines[0].amt, 0n);
          const max = minB(cardPaid, book.eligible(p));
          if (max > 0n) await attempt('reversal', () => w.reverse(p, S(rng.chance(0.4) ? max : cents(rng.int(1, Number(max / 10_000n)))), date));
        }
      }
    }

    // ---- utility bills (electricity, water, fixed services)
    if (day(20) <= TODAY) {
      for (const kind of ['eletricidade', 'agua', 'net', 'seguro']) {
        const cur = plan.baseCurrency;
        const consumption = kind === 'eletricidade' ? rng.int(150, 420) : kind === 'agua' ? rng.int(5, 25) : null;
        let total;
        if (kind === 'net') total = [...extra.netPrices].reverse().find((p) => p.from <= last)?.amount ?? '39.90';
        else if (kind === 'seguro') total = rng.chance(0.1) ? '23.35' : '21.35';
        else total = rng.money(kind === 'agua' ? 10 : 40, kind === 'agua' ? 40 : 160);
        const dueDate = day(18);
        const body = { providerId: extra.providers[kind], contractId: extra.contracts[kind], billNumber: `FF-${kind}-${ym}`, periodStart: day(1), periodEnd: last, issueDate: day(5), dueDate, totalAmount: total, currency: cur };
        if (consumption) {
          body.consumption = String(consumption);
          body.consumptionUnit = kind === 'agua' ? 'm3' : 'kWh';
          const tax = S(cents(rng.int(100, 500)));
          body.lines = [{ description: 'Consumo ficticio', lineType: 'ENERGY', quantity: String(consumption), unit: body.consumptionUnit, amount: S(D(total) - D(tax)) }, { description: 'Taxa ficticia', lineType: 'TAX', amount: tax }];
        }
        const bill = await w.api.ok('POST', '/bills', body);
        const bkey = `${kind}-${ym}`;
        const rec = { id: bill.id, kind, ym, total: D(total), currency: cur, dueDate, payments: [], adjustments: [], consumption };
        book.bills.set(bkey, rec);
        w.note('bill', bkey, total);
        const mode = mi === MONTHS.length - 1 ? 'none' : rng.pick(['full', 'full', 'full', 'full', 'partial', 'none']);
        if (mode === 'none') continue;
        const payAcc = (cur === 'EUR' ? plan.eurAccounts : plan.brlAccounts)[0];
        const paid = mode === 'full' ? total : S(D(total) / 20_000n * 10_000n);
        const tx = await w.expense({ acc: payAcc, cat: extra.catOf[kind], amount: paid, date: day(rng.int(15, 20)), desc: `g-bill ${bkey} ${rng.int(1, 1e9)}` });
        await w.api.ok('POST', `/bills/${bill.id}/payments`, { transactionId: book.txs.get(tx).id });
        rec.payments.push({ tx, amount: D(paid) });
        w.note('billpay', bkey, paid);
        // money returned on a paid bill, then a person decides what it was
        if (mode === 'full' && mi % 8 === 2 && kind === 'eletricidade') {
          const back = S(D(total) / 40_000n * 10_000n);
          const credit = await w.income({ acc: payAcc, cat: 'Rendimentos / Reembolsos', amount: back, date: day(22) > TODAY ? TODAY : day(22) });
          await w.link(credit, [[tx, back]]);
          const decision = rng.pick(['REDUCTION', 'REOPENED', null]);
          if (decision) {
            await w.api.ok('POST', `/bills/${bill.id}/adjustments`, { kind: decision, amount: back });
            rec.adjustments.push({ kind: decision, amount: D(back) });
            w.note('adjust', bkey, decision, back);
          }
        }
      }
    }

    // ---- budgets
    for (const [cat, amount] of [['Alimentação / Supermercado', '400'], ['Alimentação / Restaurantes', '150.50'], ['Moradia / Renda', '750.00'], ['Transporte / Combustível', '1'], [FEE_CAT, '10.00']]) {
      await w.budget(ym, cat, plan.baseCurrency, amount);
    }
    if (plan.foreign.length) await w.budget(ym, 'Alimentação / Supermercado', plan.foreign.find((c) => c !== plan.baseCurrency), '1234.567891');

    // ---- card payments of the previous month's statements
    for (const card of cardList) {
      const c = book.cards.get(card);
      const prev = closingIn(addYm(ym, -1), c.closingDay);
      const st = book.cardStatements(card).find((s) => s.closing === prev);
      const payDate = clamp(day(Math.min(c.dueDay + 1, 24)));
      const from = c.currency === 'BRL' ? plan.brlAccounts[0] : plan.eurAccounts[0];
      const mode = rng.pick(['full', 'full', 'full', 'full', 'full', 'partial', 'over', 'skip', 'early']);
      if (mode === 'skip' || mi === 0) continue;
      const oldest = book.cardStatements(card).find((s) => s.outstanding > 0n);
      if (mode === 'early') {
        const cur = book.cardStatements(card).find((s) => s.closing === cycleOf(payDate, c.closingDay));
        if (cur && cur.outstanding > 0n) await attempt('pay-early', () => w.pay({ card, from, amount: S(cur.outstanding), date: payDate, statement: cur.closing }));
        continue;
      }
      if (mode === 'over') {
        if (!oldest) { await attempt('pay-advance', () => w.pay({ card, from, amount: rng.money(10, 80), date: payDate, allowExcess: true })); continue; }
        await attempt('pay-over', () => w.pay({ card, from, amount: S(oldest.outstanding + cents(rng.int(100, 9000))), date: payDate, allowExcess: true, statement: oldest.closing }));
        continue;
      }
      if (!st || st.outstanding <= 0n) {
        if (oldest && oldest.closing < prev) await attempt('pay-oldest', () => w.pay({ card, from, amount: S(oldest.outstanding), date: payDate }));
        continue;
      }
      if (oldest && oldest.closing < prev) await attempt('pay-oldest', () => w.pay({ card, from, amount: S(oldest.outstanding), date: payDate, statement: oldest.closing }));
      const now = book.cardStatements(card).find((s) => s.closing === prev);
      if (now.outstanding <= 0n) continue;
      const amount = mode === 'partial' ? S((now.outstanding / 30_000n) * 10_000n || now.outstanding) : S(now.outstanding);
      await attempt('pay', () => w.pay({ card, from, amount, date: payDate, statement: prev }));
    }

    // ---- audited cancellations and category corrections
    const recent = [...book.txs.values()].slice(-Math.max(60, bulk * 2));
    const billTx = new Set([...book.bills.values()].flatMap((b) => b.payments.map((p) => p.tx)));
    const cancellable = recent.filter((t) => !t.cancelled && !t.plan && !t.reversalOf && t.kind !== 'BENEFIT_LOAD' && !book.linksOf(t.key).length && !book.reversalsOf(t.key).length && !billTx.has(t.key) && ['pt_old', 'pt_pause'].every((a) => !t.lines.some((l) => l.acc === a)));
    for (let i = 0; i < 3 && cancellable.length; i++) {
      const t = cancellable.splice(rng.int(0, cancellable.length - 1), 1)[0];
      await w.cancel(t.key);
    }
    const recat = recent.filter((t) => !t.cancelled && t.kind === 'EXPENSE' && !t.reversalOf && !t.benefit && !book.reversalsOf(t.key).length && !t.plan);
    for (let i = 0; i < 3 && recat.length; i++) await w.recategorize(recat.splice(rng.int(0, recat.length - 1), 1)[0].key, rng.pick(EXP_CATS));

    if (mi % 12 === 0) process.stdout.write(`[${key}] ${ym} txs=${book.txs.size} ${(Date.now() - t0) / 1000}s\n`);
  }

  // ---- retroactive operations: late entries in old months, cancellation of an old installment
  for (let i = 0; i < 15; i++) {
    const ym = MONTHS[rng.int(0, Math.min(11, MONTHS.length - 1))];
    const cur = plan.eurAccounts.length ? 'EUR' : 'BRL';
    await w.expense({ acc: rng.pick(accountsFor(cur).filter((a) => a !== 'pt_old')), cat: rng.pick(EXP_CATS), amount: rng.money(1, 80), date: rng.chance(0.5) ? monthEnd(ym) : `${ym}-01` });
  }
  const plans = [...book.txs.values()].filter((t) => t.plan && !t.cancelled);
  if (plans.length > 3) for (let i = 0; i < 3; i++) { const t = rng.pick(plans.filter((x) => !x.cancelled)); await w.cancel(t.key, 'anulacao de parcela (QA)'); }
  if (key === 'pt') await w.setArchived('pt_cash', true);
  // future-dated entry (planned by the user ahead of time)
  await w.expense({ acc: plan.eurAccounts[0] ?? plan.brlAccounts[0], cat: 'Outros / Diversos', amount: '17.17', date: addDaysIso(TODAY, 20), desc: 'g-future despesa futura' });
  return w;
}

// ------------------------------------------------------------------ members with login (household pt only)
async function members(owner) {
  const out = [];
  for (const [personKey, role] of [['spouse', 'MEMBER'], ['viewer', 'VIEWER']]) {
    const inv = await owner.api.ok('POST', '/invites', { personId: owner.book.people.get(personKey), role });
    const c = createClient(BASE);
    const email = `qa-${personKey}-${SEED}@exemplo.local`;
    await c.ok('POST', '/auth/register', { email, password: PASSWORD, displayName: `Login ${personKey}`, inviteToken: inv.token });
    const me = await c.ok('GET', '/auth/me');
    out.push({ email, role, householdId: me.household.id, readOnly: me.readOnly });
    if (role === 'VIEWER') {
      const w = await c.raw('POST', '/transactions/expense', { accountId: owner.acc('pt_me').id, categoryId: owner.cat('Outros / Diversos'), amount: '1.00', currency: 'EUR', date: TODAY, description: 'viewer must not write' });
      out.at(-1).writeStatus = w.status;
    } else {
      // a movement recorded by the second login
      const r = await c.ok('POST', '/transactions/expense', { accountId: owner.acc('pt_spouse').id, categoryId: owner.cat('Compras / Presentes'), amount: '45.67', currency: 'EUR', date: '2025-06-15', description: 'g-member presente' });
      owner.book.addTx({ key: 'tmember', id: r.id, kind: 'EXPENSE', date: '2025-06-15', desc: 'g-member presente', cur: 'EUR', lines: [{ acc: 'pt_spouse', amt: -D('45.67') }], cat: { cat: 'Compras / Presentes', amt: D('45.67') }, statement: null });
      owner.note('member-expense');
    }
  }
  return out;
}

// ------------------------------------------------------------------ a few CSV imports
async function imports(w, rng) {
  const rows = Array.from({ length: 25 }, (_, i) => ({ date: `2026-0${1 + (i % 9)}-${String(3 + (i % 24)).padStart(2, '0')}`, desc: `g-import linha ${i}`, amount: i % 5 === 0 ? rng.money(10, 90) : `-${rng.money(1, 90)}` }));
  const content = ['date;description;amount', ...rows.map((r) => `${r.date};${r.desc};${r.amount.replace(/0{4}$/, '')}`)].join('\n');
  const batch = await w.api.ok('POST', '/imports', { accountId: w.acc('pt_joint').id, filename: 'sintetico.csv', content, mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } });
  const preview = await w.api.ok('GET', `/imports/${batch.batchId ?? batch.id}/preview`);
  const records = preview.records ?? preview.rows ?? preview.items;
  const selections = records.map((rec) => ({ recordId: rec.id ?? rec.recordId, categoryId: w.cat(String(rec.amount ?? rec.parsedAmount).startsWith('-') ? 'Outros / Diversos' : 'Rendimentos / Outros rendimentos') }));
  await w.api.ok('POST', `/imports/${batch.batchId ?? batch.id}/confirm`, { selections });
  for (const r of rows) {
    const amt = D(r.amount);
    const exp = amt < 0n;
    const cat = exp ? 'Outros / Diversos' : 'Rendimentos / Outros rendimentos';
    w.book.addTx({ key: w.k('imp'), id: null, kind: exp ? 'EXPENSE' : 'INCOME', date: r.date, desc: r.desc, cur: 'EUR', lines: [{ acc: 'pt_joint', amt }], cat: { cat, amt: -amt }, statement: null });
    w.note('import', r.date, r.amount);
  }
}

mkdirSync(OUT, { recursive: true });
const worlds = [];
for (const [key, plan] of Object.entries(PLANS)) worlds.push(await run(key, plan));
const logins = await members(worlds[0]);
await imports(worlds[0], makeRng(`${SEED}:imports`));

const seconds = (Date.now() - t0) / 1000;
const summary = {
  seed: SEED, scale: SCALE, base: BASE, seconds, requests: stats.requests, requestsPerSecond: Math.round(stats.requests / seconds),
  households: worlds.map((w) => ({ key: w.key, transactions: w.book.txs.size, live: w.book.live().length, links: w.book.links.length, rates: w.book.rates.length, bills: w.book.bills.size, fingerprint: createHash('sha256').update([...w.log].sort().join('\n')).digest('hex') })),
  totalTransactions: worlds.reduce((a, w) => a + w.book.txs.size, 0),
  logins: logins.map((l) => ({ role: l.role, readOnly: l.readOnly, viewerWriteStatus: l.writeStatus ?? null, sameHousehold: l.householdId === worlds[0].householdId })),
  refusedCount: refused.length, refused: refused.slice(0, 40),
  server5xx: stats.server5xx.slice(0, 20), server5xxCount: stats.server5xx.length,
};
writeFileSync(`${OUT}/state.json`, JSON.stringify({ seed: SEED, scale: SCALE, today: TODAY, months: MONTHS, households: worlds.map((w) => ({ key: w.key, email: w.email, householdId: w.householdId, book: w.book.toJSON() })) }, replacer));
writeFileSync(`${OUT}/summary.json`, JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
