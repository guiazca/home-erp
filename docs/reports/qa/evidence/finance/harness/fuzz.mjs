#!/usr/bin/env node
// Property-based testing: seeded random sequences of valid AND invalid operations against the
// HTTP API; after every step the invariants are checked against the independent oracle.
//
//   node fuzz.mjs --base URL --seeds 1,2,3 --steps 60 [--container .. --db ..] [--out file] [--shrink]
// Needs registration open. Each run registers two fresh households (the second one is the
// bystander used for the isolation invariant). If the registration limiter answers 429, the
// command given in --restart is executed (restart of YOUR OWN throwaway API).
import { writeFileSync, appendFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { makeRng, D, S, cents, cycleOf, ymOf, addDaysIso, minB, maxB, stats, sum, createClient } from './lib/base.mjs';
import { World } from './lib/world.mjs';
import * as C from './lib/checks.mjs';

const args = Object.fromEntries(process.argv.slice(2).join(' ').split('--').filter(Boolean).map((p) => { const [k, ...v] = p.trim().split(' '); return [k, v.join(' ') || 'true']; }));
const BASE = args.base ?? 'http://127.0.0.1:3342';
const SEEDS = (args.seeds ?? '1,2,3').split(',');
const STEPS = (args.steps ?? '60').split(',').map(Number);
const TODAY = '2026-11-26';
/** Checks already explained by confirmed findings; recorded but they do not stop a sequence. */
const KNOWN = new Set((args.known ?? 'api.list.transfer-with-fee,api.monthly.expensesByPerson,api.monthly-person.expensesByPerson').split(',').filter(Boolean));
const isKnown = (check) => [...KNOWN].some((k) => check.startsWith(k));
let runNo = 0;

const OPS = [
  ['expense', 16], ['income', 7], ['transfer', 9], ['cardPurchase', 9], ['pay', 9], ['cardRefund', 5], ['installments', 3],
  ['cancel', 9], ['recategorize', 4], ['link', 6], ['unlink', 3], ['topUp', 3], ['benefitPurchase', 4], ['reverse', 4],
  ['archive', 3], ['rate', 3], ['budget', 3], ['pair', 5], ['importFile', 2], ['invalid', 10],
];
export function sequence(seed, steps) {
  const rng = makeRng(`seq:${seed}`);
  const total = OPS.reduce((a, [, w]) => a + w, 0);
  return Array.from({ length: steps }, (_, i) => {
    let r = rng.next() * total, type;
    for (const [t, w] of OPS) { r -= w; if (r <= 0) { type = t; break; } }
    return { type: type ?? 'expense', s: `${seed}:${i}` };
  });
}

const ACCS = ['a', 'b', 'c', 'br1', 'br2'];
async function newWorld(label) {
  for (let attempt = 0; ; attempt++) {
    const w = new World(BASE, label);
    try {
      await w.register({ email: `qa-fz-${label}-${Date.now()}-${++runNo}@exemplo.local`, baseCurrency: 'EUR', name: 'Fuzz Ficticio' });
      return w;
    } catch (e) {
      if (!args.restart || attempt > 1 || !/429/.test(e.message)) throw e;
      execFileSync('bash', ['-c', args.restart], { stdio: 'ignore' });
    }
  }
}
async function setup(seed) {
  const other = await newWorld(`x${seed}`);
  await other.account('o1', { name: 'Bystander', currency: 'EUR', opening: '111.11' });
  await other.card('ocard', { name: 'Bystander card', currency: 'EUR', closingDay: 10, dueDay: 20 });
  await other.expense({ acc: 'o1', cat: 'Outros / Diversos', amount: '1.11', date: '2025-03-03' });
  const op = await other.expense({ card: 'ocard', cat: 'Outros / Diversos', amount: '22.22', date: '2025-03-03' });
  other.foreign = { acc: other.acc('o1').id, card: other.book.cards.get('ocard').id, tx: other.book.txs.get(op).id, cat: other.cat('Outros / Diversos') };
  const w = await newWorld(`w${seed}`);
  await w.person('p1', 'P Um', 'x'); await w.person('p2', 'P Dois', 'y');
  await w.account('a', { name: 'A', currency: 'EUR', opening: '1000', holder: 'p1', openingDate: '2025-01-01' });
  await w.account('b', { name: 'B', currency: 'EUR', opening: '0', holder: 'p2', openingDate: '2025-01-01' });
  await w.account('c', { name: 'C', currency: 'EUR', opening: '-5.05', openingDate: '2025-01-01' });
  await w.account('br1', { name: 'BR1', currency: 'BRL', opening: '500', holder: 'p1', openingDate: '2025-01-01' });
  await w.account('br2', { name: 'BR2', currency: 'BRL', opening: '0', openingDate: '2025-01-01' });
  await w.card('k1', { name: 'K1', currency: 'EUR', closingDay: 31, dueDay: 8, holder: 'p1' });
  await w.card('k2', { name: 'K2', currency: 'EUR', closingDay: 15, dueDay: 25 });
  await w.benefit('m', { name: 'M', currency: 'EUR', opening: '10', openingDate: '2025-01-01', holder: 'p2' });
  await w.rate('BRL', 'EUR', '0.171234567891', '2025-03-01');
  return { w, other };
}

async function snapshot(o) {
  const parts = [];
  for (const p of ['/accounts', '/cards', '/transactions?limit=200', '/reports/monthly?month=2025-03-01', '/budgets/status?month=2025-03-01']) parts.push((await o.api.raw('GET', p)).text);
  return parts.join('\n');
}

const CATS = ['Outros / Diversos', 'Alimentação / Supermercado', 'Compras / Casa', 'Lazer / Cultura'];
const DATES = (rng) => {
  const edge = ['2025-01-31', '2025-02-28', '2025-03-01', '2025-03-15', '2025-03-16', '2025-03-31', '2025-04-01', '2025-04-15', '2025-04-30'];
  return rng.chance(0.4) ? rng.pick(edge) : addDaysIso('2025-02-01', rng.int(0, 150));
};
class Mismatch extends Error {}

/** Executes one abstract operation. Returns {desc, touched:[months]}; throws Mismatch when acceptance differs from the rules. */
async function execute(ctx, op) {
  const { w, other } = ctx;
  const rng = makeRng(`op:${op.s}`);
  const b = w.book;
  const amount = () => rng.chance(0.08) ? rng.pick(['0.01', '0.000001', '999999.999999', '1234567.89']) : rng.money(0.01, 300);
  const date = DATES(rng);
  const live = b.live();
  const archived = (k) => b.accounts.get(k).status !== 'ACTIVE';
  const touched = new Set([ymOf(date)]);
  /** run a World call and compare acceptance with the oracle's prediction (null = must be accepted) */
  async function expect(desc, rejectReason, fn) {
    ctx.last = `${desc}${rejectReason ? ` [rules say REJECT: ${rejectReason}]` : ''}`;
    const tally = (ctx.tally ??= {});
    const t = (tally[op.type] ??= { accepted: 0, refused: 0 });
    try { await fn(); t.accepted += 1; }
    catch (e) {
      t.refused += 1;
      const m = /-> (\d{3}) /.exec(e.message);
      if (!m) throw e;
      if (+m[1] >= 500) throw new Mismatch(`5xx: ${desc}: ${e.message.slice(0, 300)}`);
      if (!rejectReason) throw new Mismatch(`valid operation refused: ${desc}: ${e.message.slice(0, 400)}`);
      return;
    }
    if (rejectReason) throw new Mismatch(`accepted although the rules say it must be refused (${rejectReason}): ${desc}`);
  }
  const pickLive = (f) => { const l = live.filter(f); return l.length ? rng.pick(l) : null; };

  switch (op.type) {
    case 'expense': { const acc = rng.pick(ACCS); await expect(`expense ${acc} ${date}`, archived(acc) && 'archived account', () => w.expense({ acc, cat: rng.pick(CATS), amount: amount(), date })); break; }
    case 'income': { const acc = rng.pick([...ACCS, 'k1:acct']); const a = amount(); await expect(`income ${acc} ${a} ${date}`, archived(acc) && 'archived account', () => w.income({ acc, cat: 'Rendimentos / Reembolsos', amount: a, date })); break; }
    case 'transfer': {
      const from = rng.pick(ACCS); const to = rng.pick(ACCS.filter((x) => x !== from));
      const cross = b.accCurrency(from) !== b.accCurrency(to);
      const fee = rng.chance(0.3) ? rng.money(0.01, 5) : undefined;
      const a = amount(), received = cross ? amount() : undefined;
      await expect(`transfer ${from}->${to} ${a}/${received ?? ''} fee=${fee ?? ''} ${date}`, (archived(from) || archived(to)) && 'archived account', () => w.transfer({ from, to, amount: a, received, rate: cross && rng.chance(0.5) ? '5.5' : undefined, fee, feeCat: 'Impostos e taxas / Taxas bancárias', date })); break;
    }
    case 'cardPurchase': { const card = rng.pick(['k1', 'k2']); const a = amount(); await expect(`card purchase ${card} ${a} ${date}`, archived(`${card}:acct`) && 'archived card', () => w.expense({ card, cat: rng.pick(CATS), amount: a, date })); break; }
    case 'pay': {
      const card = rng.pick(['k1', 'k2']); const from = rng.pick(['a', 'b', 'c']);
      const sts = b.cardStatements(card);
      const owing = sts.filter((s) => s.outstanding > 0n);
      const explicit = sts.length && rng.chance(0.4) ? rng.pick(sts).closing : undefined;
      const t = w.paymentTarget(card, date, explicit);
      const mode = rng.pick(['full', 'partial', 'over', 'overNoFlag', 'random']);
      let a = mode === 'full' ? t.outstanding : mode === 'partial' ? (t.outstanding / 20_000n) * 10_000n : mode === 'random' ? D(amount()) : t.outstanding + cents(rng.int(1, 5000));
      if (a <= 0n) a = cents(rng.int(1, 5000));
      const allowExcess = mode === 'over' || (mode === 'random' && rng.chance(0.5));
      let why = archived(from) && 'archived source account';
      if (!why && !t.target && !allowExcess) why = 'nothing owed and no confirmation';
      if (!why && a > t.outstanding && !allowExcess) why = 'above outstanding without confirmation';
      if (!why && a > t.outstanding && allowExcess && t.target && t.oldest && t.oldest.closing < t.target.closing) why = 'excess on a later statement while an older one owes';
      await expect(`pay ${card} from ${from} ${S(a)} ${date} statement=${explicit ?? 'auto'} allowExcess=${allowExcess} (owing ${owing.map((s) => `${s.closing}:${S(s.outstanding)}`).join(',')})`, why, () => w.pay({ card, from, amount: S(a), date, statement: explicit, allowExcess, idem: `qa-fz-${op.s.replace(':', '-')}-${w.householdId.slice(-6)}` }));
      break;
    }
    case 'cardRefund': {
      const card = rng.pick(['k1', 'k2']);
      const acct = b.cards.get(card).accountKey;
      const p = rng.chance(0.6) ? pickLive((t) => t.kind === 'EXPENSE' && t.lines[0].acc === acct && !t.reversalOf) : null;
      const purchaseDate = p ? (p.purchaseDate ?? p.date) : null;
      const a = amount();
      let why = archived(acct) && 'archived card';
      if (!why && p && b.eligible(p.key) <= 0n) why = 'purchase fully refunded';
      if (!why && p && date < purchaseDate) why = 'refund before the purchase (C10)';
      touched.add(ymOf(date));
      if (p && !p.id) await w.resolveId(p.key);
      await expect(`card refund ${card} ${a} ${date} purchase=${p?.key ?? '-'}(${purchaseDate ?? ''})`, why, () => w.cardRefund({ card, cat: 'Rendimentos / Reembolsos', amount: a, date, purchase: p?.key })); break;
    }
    case 'installments': {
      const card = rng.pick(['k1', 'k2']); const count = rng.int(1, 14); const total = rng.money(1, 900);
      let why = archived(`${card}:acct`) && 'archived card';
      if (!why && D(total) / 10_000n < BigInt(count)) why = 'fewer cents than installments';
      await expect(`installments ${card} ${total}x${count} ${date}`, why, () => w.installments({ card, cat: rng.pick(CATS), total, count, date, firstStatementMonth: rng.chance(0.15) ? '2025-06' : undefined })); break;
    }
    case 'cancel': {
      if (!b.txs.size) return null;
      const t = rng.chance(0.85) ? pickLive(() => true) : rng.pick([...b.txs.values()]);
      if (!t) return null;
      let why = t.cancelled && 'already cancelled';
      if (!why && b.activeLinks().some((l) => l.expense === t.key)) why = 'expense with active refunds';
      if (!why && b.live().some((x) => x.reversalOf === t.key)) why = 'purchase with active reversals';
      touched.add(ymOf(t.date));
      await expect(`cancel ${t.key} ${t.kind} ${t.date}`, why, () => w.cancel(t.key)); break;
    }
    case 'recategorize': {
      const t = pickLive((x) => x.kind === 'EXPENSE' || x.kind === 'INCOME');
      if (!t) return null;
      const income = rng.chance(0.15) ? t.kind === 'EXPENSE' : t.kind === 'INCOME';
      const cat = income ? 'Rendimentos / Juros' : rng.pick(CATS);
      let why = (income !== (t.kind === 'INCOME')) && 'category of the wrong type';
      if (!why && (t.reversalOf || b.live().some((x) => x.reversalOf === t.key))) why = 'reversal or reversed purchase (ADR-0017)';
      touched.add(ymOf(t.date));
      await expect(`recategorize ${t.key} ${t.kind} -> ${cat}`, why, () => w.recategorize(t.key, cat)); break;
    }
    case 'link': {
      const credit = pickLive((t) => t.kind === 'INCOME');
      const exp = pickLive((t) => t.kind === 'EXPENSE' && (!credit || t.cur === credit.cur || rng.chance(0.1)));
      if (!credit || !exp) return null;
      const rem = b.unidentified(credit.key);
      const el = exp.reversalOf ? 0n : b.eligible(exp.key);
      const lim = minB(rem, el);
      const a = rng.chance(0.7) && lim > 0n ? (rng.chance(0.5) ? lim : maxB(1n, lim / 2n)) : maxB(rem, el) + cents(rng.int(1, 100));
      let why = null;
      if (exp.reversalOf) why = 'a reversal is not an expense';
      else if (exp.cur !== credit.cur) why = 'different currencies';
      else if (credit.date < (exp.purchaseDate ?? exp.date)) why = 'credit before purchase';
      else if (a > rem) why = 'above the credit';
      else if (a > el) why = 'above the eligible amount';
      else if (b.activeLinks().some((l) => l.credit === credit.key && l.expense === exp.key)) why = 'pair already linked';
      await w.resolveId(exp.key);
      touched.add(ymOf(credit.date));
      await expect(`link credit ${credit.key}(${credit.date} rem ${S(rem)}) -> ${exp.key}(${exp.date} eligible ${S(el)}) ${S(a)}`, why, () => w.link(credit.key, [[exp.key, S(a)]])); break;
    }
    case 'unlink': {
      if (!b.links.length) return null;
      const l = rng.pick(b.links);
      touched.add(ymOf(b.txs.get(l.credit).date));
      await expect(`unlink ${l.credit}->${l.expense} active=${l.active}`, !l.active && 'already undone', () => w.unlink(l.id)); break;
    }
    case 'topUp': { const a = amount(); await expect(`top-up ${a} ${date}`, archived('m') && 'archived card', () => w.topUp('m', a, date)); break; }
    case 'benefitPurchase': {
      const a = rng.money(1, 80);
      const other = rng.chance(0.35) ? { acc: rng.pick(['a', 'b']), amount: S(cents(rng.int(1, Number(D(a) / 10_000n) - 1 || 1))) } : undefined;
      let why = (archived('m') || (other && archived(other.acc))) && 'archived account';
      if (!why && other && D(other.amount) >= D(a)) why = 'other payment not below total';
      await expect(`benefit purchase ${a} other=${other?.amount ?? ''} ${date}`, why, () => w.purchase('m', { amount: a, date, cat: rng.pick(CATS), other })); break;
    }
    case 'reverse': {
      const p = pickLive((t) => t.benefit && !t.reversalOf);
      if (!p) return null;
      const reversedCard = sum(b.reversalsOf(p.key).map((x) => x.lines[0].amt));
      const cardLeft = -p.lines[0].amt - reversedCard;
      const left = minB(cardLeft, b.eligible(p.key));
      const a = rng.chance(0.7) && left > 0n ? (rng.chance(0.5) ? left : maxB(1n, left / 2n)) : maxB(left, 0n) + cents(rng.int(1, 100));
      const d2 = rng.chance(0.85) && date < p.date ? p.date : date;
      let why = archived('m') && 'archived card';
      if (!why && d2 < p.date) why = 'before the purchase';
      if (!why && a > cardLeft) why = 'above what the card paid';
      if (!why && a > b.eligible(p.key)) why = 'reversals + refunds above the purchase';
      touched.add(ymOf(d2));
      await expect(`reverse ${p.key} ${S(a)} ${d2} (left ${S(left)})`, why, () => w.reverse(p.key, S(a), d2)); break;
    }
    case 'archive': {
      const k = rng.pick(['a', 'b', 'c', 'br1', 'br2', 'k1:acct', 'k2:acct', 'm']);
      if (archived(k)) { await expect(`reactivate ${k}`, null, () => w.setArchived(k, false)); }
      else if (rng.chance(0.5)) await expect(`archive ${k}`, null, () => w.setArchived(k, true));
      else for (const x of [...b.accounts.values()].filter((v) => v.status !== 'ACTIVE')) await expect(`reactivate ${x.key}`, null, () => w.setArchived(x.key, false));
      break;
    }
    case 'rate': { const v = `0.${rng.int(10000000, 29999999)}`; await expect(`rate ${v} ${date}`, null, () => w.rate('BRL', 'EUR', v, date)); break; }
    case 'budget': { const v = rng.money(1, 500); const cur = rng.pick(['EUR', 'BRL']); await expect(`budget ${v} ${cur} ${date}`, null, () => w.budget(ymOf(date), rng.pick(CATS), cur, v)); break; }
    case 'pair': {
      // two halves recorded as expense + income, then confirmed as one transfer (or card payment)
      const from = rng.pick(['a', 'b', 'c']);
      const toCard = rng.chance(0.35);
      const to = toCard ? 'k1:acct' : rng.pick(['a', 'b', 'c'].filter((x) => x !== from));
      if (archived(from) || archived(to)) return null;
      const a = rng.money(1, 200);
      const d2 = addDaysIso(date, rng.int(0, 3));
      touched.add(ymOf(d2));
      const dk = await w.expense({ acc: from, cat: 'Outros / Diversos', amount: a, date });
      const ck = await w.income({ acc: to, cat: 'Rendimentos / Outros rendimentos', amount: a, date: d2 });
      const body = { debitTransactionId: b.txs.get(dk).id, creditTransactionId: b.txs.get(ck).id };
      let statement, why = null, advanceClosing;
      if (toCard) {
        // what each statement would owe once the card credit being replaced is gone
        b.txs.get(ck).cancelled = true;
        const after = b.cardStatements('k1');
        b.txs.get(ck).cancelled = false;
        const oldest = after.find((s) => s.outstanding > 0n);
        if (oldest) {
          const target = rng.chance(0.8) ? oldest : rng.pick(after);
          statement = target.closing;
          body.statementId = await w.statementId('k1', statement);
          const excess = D(a) > target.outstanding;
          if (excess && rng.chance(0.7)) body.allowExcess = true;
          if (excess && !body.allowExcess) why = 'above outstanding without confirmation';
          else if (excess && oldest.closing < target.closing) why = 'excess on a later statement';
        } else { body.allowExcess = true; const [y, mm] = cycleOf(date, 31).split('-').map(Number); const prev = new Date(Date.UTC(y, mm - 1, 0)); advanceClosing = prev.toISOString().slice(0, 10); }
      }
      await expect(`pair ${from}->${to} ${a} ${date}/${d2} statement=${statement ?? ''} excess=${!!body.allowExcess}`, why, async () => {
        const r = await w.api.ok('POST', '/transfers/pair', body);
        b.cancel(dk); b.cancel(ck);
        const key = w.k('pr');
        if (toCard) {
          b.addTx({ key, id: r.transferId, kind: 'CARD_PAYMENT', date, desc: 'Pagamento de fatura — K1', cur: 'EUR', lines: [{ acc: 'k1:acct', amt: D(a) }, { acc: from, amt: -D(a) }], cat: null, statement: { card: 'k1', closing: statement ?? advanceClosing } });
        } else {
          const desc = `Transferência: ${b.txs.get(dk).desc}`;
          b.addTx({ key, id: r.transferId, kind: 'TRANSFER', date, desc, cur: 'EUR', lines: [{ acc: from, amt: -D(a) }, { acc: to, amt: D(a) }], cat: null, feeFrom: from, statement: null, sent: D(a), received: D(a), from, to });
        }
      });
      break;
    }
    case 'importFile': {
      const acc = rng.pick(['a', 'b', 'c']);
      const lines = Array.from({ length: rng.int(1, 4) }, (_, i) => ({ date: DATES(rng), desc: `imp ${op.s} ${i}`, amt: `${rng.chance(0.5) ? '-' : ''}${rng.money(1, 90).replace(/0{4}$/, '')}` }));
      const twice = rng.chance(0.5);
      const content = ['date;description;amount', ...lines.map((l) => `${l.date};${l.desc};${l.amt}`)].join('\n');
      const make = () => w.api.ok('POST', '/imports', { accountId: w.acc(acc).id, filename: 'f.csv', content, mapping: { date: 'date', description: 'description', amount: 'amount', dateFormat: 'ISO', decimalSeparator: '.' } });
      for (const l of lines) touched.add(ymOf(l.date));
      await expect(`import ${acc} ${content.replaceAll('\n', ' / ')} twice=${twice}`, archived(acc) && 'archived account', async () => {
        const batch = await make();
        const id = batch.batchId ?? batch.id;
        const pv = await w.api.ok('GET', `/imports/${id}/preview`);
        const recs = pv.records ?? pv.rows ?? pv.items;
        const sels = recs.map((r, i) => ({ recordId: r.id ?? r.recordId, categoryId: w.cat(lines[i].amt.startsWith('-') ? 'Outros / Diversos' : 'Rendimentos / Outros rendimentos') }));
        const res = await w.api.ok('POST', `/imports/${id}/confirm`, { selections: sels });
        const made = res.created ?? res.imported ?? res.importedCount;
        for (const l of lines) {
          const a = D(l.amt); const key = w.k('im');
          b.addTx({ key, id: null, kind: a < 0n ? 'EXPENSE' : 'INCOME', date: l.date, desc: l.desc, cur: 'EUR', lines: [{ acc, amt: a }], cat: { cat: a < 0n ? 'Outros / Diversos' : 'Rendimentos / Outros rendimentos', amt: -a }, statement: null });
        }
        void made;
        if (twice) {
          // confirming the same batch again, and uploading the same file again with the same selections, must add nothing
          await w.api.raw('POST', `/imports/${id}/confirm`, { selections: sels });
          const again = await make();
          const pv2 = await w.api.ok('GET', `/imports/${again.batchId ?? again.id}/preview`);
          const recs2 = pv2.records ?? pv2.rows ?? pv2.items;
          await w.api.raw('POST', `/imports/${again.batchId ?? again.id}/confirm`, { selections: recs2.map((r, i) => ({ recordId: r.id ?? r.recordId, categoryId: sels[i].categoryId })) });
        }
      });
      break;
    }
    case 'invalid': {
      const before = JSON.stringify((await w.api.raw('GET', '/accounts')).json) + (await w.api.raw('GET', '/transactions?limit=200')).text;
      const A = w.acc('a').id, E = w.cat('Outros / Diversos'), I = w.cat('Rendimentos / Juros');
      const K = b.cards.get('k1').id, KA = w.acc('k1:acct').id, M = w.acc('m').id;
      const base = { accountId: A, categoryId: E, amount: '5.00', currency: 'EUR', date: '2025-03-10', description: 'invalid' };
      const bad = [
        ['negative amount', 'POST', '/transactions/expense', { ...base, amount: '-5' }],
        ['zero amount', 'POST', '/transactions/expense', { ...base, amount: '0.00' }],
        ['7 decimals', 'POST', '/transactions/expense', { ...base, amount: '1.0000001' }],
        ['number instead of string', 'POST', '/transactions/expense', { ...base, amount: 5 }],
        ['wrong currency', 'POST', '/transactions/expense', { ...base, currency: 'BRL' }],
        ['income category on expense', 'POST', '/transactions/expense', { ...base, categoryId: I }],
        ['foreign account', 'POST', '/transactions/expense', { ...base, accountId: other.foreign.acc }],
        ['foreign category', 'POST', '/transactions/expense', { ...base, categoryId: other.foreign.cat }],
        ['foreign card', 'POST', '/transactions/expense', { ...base, accountId: undefined, cardId: other.foreign.card }],
        ['foreign cancel', 'DELETE', `/transactions/${other.foreign.tx}`, { reason: 'ataque' }],
        ['foreign recategorize', 'PATCH', `/transactions/${other.foreign.tx}/category`, { categoryId: E }],
        ['foreign refund detail', 'GET', `/transactions/${other.foreign.tx}/refunds`, undefined],
        ['unknown field', 'POST', '/transactions/expense', { ...base, householdId: other.householdId }],
        ['transfer to self', 'POST', '/transactions/transfer', { fromAccountId: A, toAccountId: A, amount: '1', currency: 'EUR', date: '2025-03-10', description: 'x' }],
        ['transfer to foreign', 'POST', '/transactions/transfer', { fromAccountId: A, toAccountId: other.foreign.acc, amount: '1', currency: 'EUR', date: '2025-03-10', description: 'x' }],
        ['transfer from card', 'POST', '/transactions/transfer', { fromAccountId: KA, toAccountId: A, amount: '1', currency: 'EUR', date: '2025-03-10', description: 'x' }],
        ['transfer to card', 'POST', '/transactions/transfer', { fromAccountId: A, toAccountId: KA, amount: '1', currency: 'EUR', date: '2025-03-10', description: 'x' }],
        ['transfer out of benefit', 'POST', '/transactions/transfer', { fromAccountId: M, toAccountId: A, amount: '1', currency: 'EUR', date: '2025-03-10', description: 'x' }],
        ['income on benefit', 'POST', '/transactions/income', { accountId: M, categoryId: I, amount: '1', currency: 'EUR', date: '2025-03-10', description: 'x' }],
        ['pay card from benefit', 'POST', '/transactions/card-payment', { cardId: K, fromAccountId: M, amount: '1', date: '2025-03-10', allowExcess: true, idempotencyKey: 'invalid-key-000001' }],
        ['pay card from card', 'POST', '/transactions/card-payment', { cardId: K, fromAccountId: KA, amount: '1', date: '2025-03-10', allowExcess: true, idempotencyKey: 'invalid-key-000002' }],
        ['over-payment without key', 'POST', '/transactions/card-payment', { cardId: K, fromAccountId: A, amount: '1', date: '2025-03-10', allowExcess: true }],
        ['short cancel reason', 'DELETE', `/transactions/${other.foreign.tx}`, { reason: '' }],
        ['installments 0', 'POST', '/transactions/installment-purchase', { cardId: K, categoryId: E, totalAmount: '10', installmentCount: 0, currency: 'EUR', purchaseDate: '2025-03-10', description: 'x' }],
        ['bad month report', 'GET', '/reports/monthly?month=2025-13-01', undefined],
        ['bad uuid', 'DELETE', '/transactions/not-a-uuid', { reason: 'abc' }],
        // known invalid-input defects (see findings FIN-*): enabled with --strictDates / --strictPlans
        ...(args.strictDates ? [['impossible date 2025-02-30', 'POST', '/transactions/expense', { ...base, date: '2025-02-30' }], ['ISO week date', 'POST', '/transactions/expense', { ...base, date: '2025-W05' }]] : []),
        ...(args.strictPlans ? [['installment total 0', 'POST', '/transactions/installment-purchase', { cardId: K, categoryId: E, totalAmount: '0', installmentCount: 2, currency: 'EUR', purchaseDate: '2025-03-10', description: 'x' }]] : []),
      ];
      const [label, method, path, body] = rng.pick(bad);
      ctx.last = `invalid: ${label}`;
      const r = await w.api.raw(method, path, body);
      if (r.status >= 500) throw new Mismatch(`5xx: invalid input "${label}" -> ${r.status} ${r.text.slice(0, 300)}`);
      const t = ((ctx.tally ??= {}).invalid ??= { accepted: 0, refused: 0 });
      t[r.status >= 400 ? 'refused' : 'accepted'] += 1;
      if (r.status < 400) throw new Mismatch(`invalid input accepted: "${label}" -> ${r.status} ${r.text.slice(0, 300)}`);
      const after = JSON.stringify((await w.api.raw('GET', '/accounts')).json) + (await w.api.raw('GET', '/transactions?limit=200')).text;
      if (after !== before) throw new Mismatch(`refused request changed state: ${label}`);
      break;
    }
  }
  return { touched: [...touched] };
}

async function invariants(ctx, touched, deep) {
  const rep = new C.Report();
  const { w } = ctx;
  await C.accounts(rep, w);
  await C.cards(rep, w, { details: deep });
  for (const ym of touched) { await C.monthly(rep, w, ym); await C.dashboardMonth(rep, w, ym); await C.budgets(rep, w, ym); }
  if (deep) {
    for (const ym of ['2025-02', '2025-03', '2025-04', '2025-06']) {
      await C.monthly(rep, w, ym); await C.balancesReport(rep, w, ym); await C.benefitReport(rep, w, ym);
      for (const p of ['p1', 'p2']) { await C.monthly(rep, w, ym, p); await C.balancesReport(rep, w, ym, p); }
    }
    await C.annual(rep, w, 2025);
    await C.exports_(rep, w, '2025-01-01', '2025-12-31');
    await C.transactionList(rep, w, { limit: 7 });
    await C.calendar(rep, w, '2025-01-01', '2025-12-31', TODAY);
    await C.refundDetails(rep, w, 20);
  }
  if (args.container) { C.dbInvariants(rep, args.container, args.db); w.householdId && C.dbBalances(rep, args.container, args.db, w); }
  return rep;
}

/** Runs a list of operations; stops at the first unexplained violation. */
export async function runOps(seed, ops, { quiet = false, deepEvery = 15 } = {}) {
  const ctx = await setup(String(seed).replace(/\W/g, ''));
  const bystander = await snapshot(ctx.other);
  const trace = [];
  const known = new Map();
  let executed = 0, assertions = 0;
  for (let i = 0; i < ops.length; i++) {
    const fivexx = stats.server5xx.length;
    let failure = null;
    try {
      const r = await execute(ctx, ops[i]);
      if (!r) continue;
      executed++;
      trace.push(`${i}: ${ctx.last}`);
      const deep = i % deepEvery === deepEvery - 1 || i === ops.length - 1;
      const rep = await invariants(ctx, ops[i].type === 'invalid' ? [] : r.touched, deep);
      assertions += rep.assertions;
      const unexplained = [...rep.fail].filter(([k]) => !isKnown(k));
      for (const [k, v] of rep.fail) if (isKnown(k)) known.set(k, (known.get(k) ?? 0) + v.count);
      if (unexplained.length) failure = { kind: 'invariant', checks: unexplained.map(([k, v]) => ({ check: k, sample: v.samples[0] })) };
      if (!failure && (await snapshot(ctx.other)) !== bystander) failure = { kind: 'isolation', checks: [{ check: 'other household changed' }] };
      if (!failure && stats.server5xx.length > fivexx) failure = { kind: '5xx', checks: [{ check: JSON.stringify(stats.server5xx.at(-1)).slice(0, 500) }] };
    } catch (e) {
      trace.push(`${i}: ${ctx.last}`);
      failure = e instanceof Mismatch ? { kind: e.message.startsWith('5xx') ? '5xx' : 'acceptance', checks: [{ check: e.message.slice(0, 600) }] } : { kind: 'harness', checks: [{ check: String(e.stack ?? e).slice(0, 900) }] };
    }
    if (failure) return { ok: false, step: i, op: ops[i], executed, assertions, failure, trace, known: Object.fromEntries(known) };
  }
  void quiet;
  return { ok: true, executed, assertions, trace, known: Object.fromEntries(known), tally: ctx.tally };
}

/** delta debugging: smallest subsequence that still fails in the same way */
export async function shrink(seed, ops, signature) {
  const sig = (r) => (r.ok ? null : `${r.failure.kind}:${r.failure.checks[0].check.slice(0, 40).replace(/[0-9a-f-]{8,}|\d+/g, '#')}`);
  let current = ops, chunk = Math.max(1, Math.floor(ops.length / 2)), runs = 0, lastRun = null;
  while (chunk >= 1 && runs < 140) {
    let removed = false;
    for (let start = 0; start < current.length && runs < 140; ) {
      const candidate = [...current.slice(0, start), ...current.slice(start + chunk)];
      runs++;
      const r = await runOps(`${seed}s${runs}`, candidate, { deepEvery: 1 });
      if (sig(r) === signature) { current = candidate.slice(0, r.step + 1); lastRun = r; removed = true; }
      else start += chunk;
    }
    if (!removed) chunk = Math.floor(chunk / 2);
  }
  return { ops: current, runs, trace: lastRun?.trace, failure: lastRun?.failure, signature };
}

const results = [];
const isMain = process.argv[1].endsWith('fuzz.mjs');
if (isMain) {
  for (const steps of STEPS) for (const seed of SEEDS) {
    const ops = sequence(seed, steps);
    const t0 = Date.now();
    const r = await runOps(`${seed}n${steps}`, ops);
    const row = { seed, steps, seconds: (Date.now() - t0) / 1000, ok: r.ok, executed: r.executed, assertions: r.assertions, known: r.known, tally: r.tally };
    if (!r.ok) {
      Object.assign(row, { failedAtStep: r.step, failure: r.failure, trace: r.trace.slice(-25) });
      if (args.shrink) {
        const signature = `${r.failure.kind}:${r.failure.checks[0].check.slice(0, 40).replace(/[0-9a-f-]{8,}|\d+/g, '#')}`;
        row.shrunk = await shrink(`${seed}n${steps}`, ops.slice(0, r.step + 1), signature);
      }
    }
    results.push(row);
    console.log(`seed=${seed} steps=${steps} ${r.ok ? 'OK' : `FAIL@${r.step} ${r.failure.kind}: ${r.failure.checks.map((c) => c.check).join('; ').slice(0, 250)}`} executed=${r.executed} assertions=${r.assertions} ${row.seconds}s`);
    if (row.shrunk) console.log(`   shrunk to ${row.shrunk.ops.length} ops in ${row.shrunk.runs} runs:\n   ${(row.shrunk.trace ?? r.trace.slice(-6)).join('\n   ')}`);
    if (args.out) writeFileSync(args.out, JSON.stringify({ base: BASE, known: [...KNOWN], server5xx: stats.server5xx.slice(0, 30), results }, null, 2));
  }
}
