// INDEPENDENT reference oracle. Keeps its own event log and derives every figure from
// rules written in the ADRs / docs/operations (0013, 0017, 0019, 0021, 0022, 0023, 0024,
// operations 05, 08, 12, 15, 17, 19). It never imports or copies application code.
import { D, S, R, convert, divHalfEven, sum, maxB, minB, cycleOf, ymOf, monthEnd, daysBetween } from './base.mjs';

export class Book {
  constructor(baseCurrency) {
    this.baseCurrency = baseCurrency;
    this.accounts = new Map(); // key -> {key,id,name,kind,type,currency,opening,openingDate,holder,status}
    this.cards = new Map(); // key -> {key,id,accountKey,closingDay,dueDay,currency,limit,status}
    this.cats = new Map(); // key(path) -> {id,name,type}
    this.people = new Map(); // key -> id
    this.txs = new Map(); // key -> tx
    this.links = []; // {id, credit, expense, amount, active}
    this.rates = []; // {from,to,rate,date,seq,text}
    this.budgets = new Map(); // `${ym}|${catKey}|${cur}` -> micro
    this.statements = new Map(); // cardKey -> Set(closing)
    this.bills = new Map();
    this.manual = new Map();
    this.seq = 0;
    this.idx = { reversals: new Map(), byCard: new Map(), links: new Map() }; // speed only
  }

  addStatement(cardKey, closing) {
    if (!this.statements.has(cardKey)) this.statements.set(cardKey, new Set());
    this.statements.get(cardKey).add(closing);
  }

  /** tx: {key,id,kind,date,desc,lines:[{acc,amt}],cat:{cat,amt}|null,cur,statement:{card,closing}|null,reversalOf,plan,received} */
  addTx(tx) {
    tx.cancelled = false;
    tx.seq = ++this.seq;
    this.txs.set(tx.key, tx);
    this.index(tx);
    if (tx.statement) this.addStatement(tx.statement.card, tx.statement.closing);
    return tx;
  }

  index(tx) {
    const push = (m, k, v) => { if (!m.has(k)) m.set(k, []); m.get(k).push(v); };
    if (tx.reversalOf) push(this.idx.reversals, tx.reversalOf, tx);
    if (tx.statement) push(this.idx.byCard, tx.statement.card, tx);
  }
  reversalsOf(key) { return (this.idx.reversals.get(key) ?? []).filter((t) => !t.cancelled); }
  /** links grouped by expense, rebuilt only when links were added */
  linksOf(expenseKey) {
    if (this.idx.linkCount !== this.links.length) {
      this.idx.links = new Map();
      for (const l of this.links) { if (!this.idx.links.has(l.expense)) this.idx.links.set(l.expense, []); this.idx.links.get(l.expense).push(l); }
      this.idx.linkCount = this.links.length;
    }
    return (this.idx.links.get(expenseKey) ?? []).filter((l) => l.active);
  }

  cancel(key) {
    const tx = this.txs.get(key);
    tx.cancelled = true;
    // ADR-0019: cancelling a credit undoes its links.
    for (const l of this.links) if (l.active && l.credit === key) l.active = false;
  }

  live() { return [...this.txs.values()].filter((t) => !t.cancelled); }
  activeLinks() { return this.links.filter((l) => l.active); }

  accCurrency(k) { return this.accounts.get(k).currency; }

  // ---------------------------------------------------------- balances
  /** opening + own-currency movements, optionally only dated <= until */
  balances(until) {
    const out = new Map([...this.accounts.values()].map((a) => [a.key, a.opening]));
    const moved = new Set();
    for (const t of this.live()) {
      if (until && t.date > until) continue;
      for (const l of t.lines) { out.set(l.acc, out.get(l.acc) + l.amt); moved.add(l.acc); }
    }
    return { map: out, moved };
  }

  dashboardBalances() {
    const money = {}, benefits = {};
    const { map } = this.balances();
    for (const a of this.accounts.values()) {
      if (a.kind !== 'ASSET') continue;
      const target = a.type === 'MEAL_BENEFIT' ? benefits : money;
      target[a.currency] = (target[a.currency] ?? 0n) + map.get(a.key);
    }
    return { money, benefits };
  }

  balancesReport(ym, holder) {
    const end = monthEnd(ym);
    const { map, moved } = this.balances(end);
    const accounts = new Map(), byCurrency = {}, benefitByCurrency = {};
    let netWorth = 0n;
    for (const a of this.accounts.values()) {
      if (holder && a.holder !== holder) continue;
      if (!moved.has(a.key) && a.openingDate > end) continue;
      const bal = map.get(a.key);
      accounts.set(a.key, { bal, benefit: a.type === 'MEAL_BENEFIT' });
      const t = a.type === 'MEAL_BENEFIT' ? benefitByCurrency : byCurrency;
      t[a.currency] = (t[a.currency] ?? 0n) + bal;
      if (a.type !== 'MEAL_BENEFIT' && a.currency === this.baseCurrency) netWorth += bal;
    }
    return { accounts, byCurrency, benefitByCurrency, netWorth };
  }

  // ---------------------------------------------------------- economic lines (income / expense)
  /** One entry per economic effect. type 'income' (amount > 0) or 'expense' (signed). payers: [{acc, paid}] */
  economic(from, to) {
    const out = [];
    const linksByCredit = new Map();
    for (const l of this.activeLinks()) {
      if (!linksByCredit.has(l.credit)) linksByCredit.set(l.credit, []);
      linksByCredit.get(l.credit).push(l);
    }
    for (const t of this.live()) {
      if (t.date < from || t.date > to) continue;
      if (t.kind === 'INCOME') {
        const links = linksByCredit.get(t.key) ?? [];
        const left = -t.cat.amt - sum(links.map((l) => l.amount));
        if (left > 0n) out.push({ type: 'income', tx: t, date: t.date, cur: t.cur, cat: t.cat.cat, amt: left, payers: [{ acc: t.lines[0].acc, paid: left }] });
        for (const l of links) {
          const e = this.txs.get(l.expense);
          const total = sum(e.lines.map((x) => -x.amt));
          let rest = l.amount;
          const payers = e.lines.map((x, i) => {
            const share = i === e.lines.length - 1 ? rest : divHalfEven(-x.amt * l.amount, total);
            rest -= share;
            return { acc: x.acc, paid: -share };
          });
          // ADR-0019: month of the credit, category = CURRENT category of the expense.
          out.push({ type: 'expense', refund: true, tx: t, date: t.date, cur: t.cur, cat: e.cat.cat, amt: -l.amount, payers });
        }
      } else if (t.kind === 'EXPENSE') {
        out.push({ type: 'expense', tx: t, date: t.date, cur: t.cur, cat: t.cat.cat, amt: t.cat.amt, payers: t.lines.map((x) => ({ acc: x.acc, paid: -x.amt })) });
      } else if (t.kind === 'TRANSFER' && t.cat) {
        // ADR-0024 D15: fee is expense, once, for the holder of the account that paid it.
        out.push({ type: 'expense', fee: true, tx: t, date: t.date, cur: t.cur, cat: t.cat.cat, amt: t.cat.amt, payers: [{ acc: t.feeFrom, paid: t.cat.amt }] });
      }
    }
    return out;
  }

  /** Person view of economic lines. holder: person key. */
  personLines(lines, holder) {
    const mine = (acc) => this.accounts.get(acc).holder === holder;
    return lines.flatMap((e) => {
      const own = e.payers.filter((p) => mine(p.acc));
      if (!own.length) return [];
      if (own.length === e.payers.length) return [e];
      const amt = sum(own.map((p) => p.paid));
      return [{ ...e, amt, payers: own }];
    });
  }

  /** policy 05: latest direct rate not after the date, at most 31 days old; same date -> latest record. */
  pickRate(from, date) {
    let best = null;
    for (const r of this.rates) {
      if (r.from !== from || r.to !== this.baseCurrency) continue;
      const age = daysBetween(r.date, date);
      if (age < 0 || age > 31) continue;
      if (!best || r.date > best.date || (r.date === best.date && r.seq > best.seq)) best = r;
    }
    return best;
  }

  aggregate(lines) {
    const byCur = {};
    const base = { income: 0n, expenses: 0n, refunds: 0n, cats: new Map(), unconverted: {}, unconvertedCount: 0, persons: new Map(), daily: new Map() };
    for (const e of lines) {
      const b = (byCur[e.cur] ??= { income: 0n, expenses: 0n, refunds: 0n, cats: new Map() });
      if (e.type === 'income') b.income += e.amt;
      else {
        b.expenses += e.amt;
        if (e.amt < 0n) b.refunds += -e.amt;
        const c = b.cats.get(e.cat) ?? { total: 0n, refunds: 0n };
        c.total += e.amt; if (e.amt < 0n) c.refunds += -e.amt;
        b.cats.set(e.cat, c);
      }
      let value = e.amt;
      if (e.cur !== this.baseCurrency) {
        const r = this.pickRate(e.cur, e.date);
        if (!r) {
          base.unconvertedCount += 1;
          const u = (base.unconverted[e.cur] ??= { income: 0n, expenses: 0n });
          u[e.type === 'income' ? 'income' : 'expenses'] += e.amt;
          continue;
        }
        value = convert(e.amt, r.rate);
      }
      const day = base.daily.get(e.date) ?? { income: 0n, expenses: 0n };
      base.daily.set(e.date, day);
      if (e.type === 'income') { base.income += value; day.income += value; continue; }
      base.expenses += value; day.expenses += value;
      if (value < 0n) base.refunds += -value;
      const c = base.cats.get(e.cat) ?? { total: 0n, refunds: 0n };
      c.total += value; if (value < 0n) c.refunds += -value;
      base.cats.set(e.cat, c);
      // per paying person, proportional; last payer takes the rounding remainder
      const total = sum(e.payers.map((p) => p.paid));
      let rest = value;
      e.payers.forEach((p, i) => {
        const share = i === e.payers.length - 1 ? rest : divHalfEven(value * p.paid, total);
        rest -= share;
        const h = this.accounts.get(p.acc).holder ?? null;
        base.persons.set(h, (base.persons.get(h) ?? 0n) + share);
      });
    }
    return { byCur, base };
  }

  month(ym, holder) {
    let lines = this.economic(`${ym}-01`, monthEnd(ym));
    if (holder) lines = this.personLines(lines, holder);
    return this.aggregate(lines);
  }

  // ---------------------------------------------------------- budgets (operations/12)
  budgetStatus(ym) {
    const out = {};
    const ensure = (cur) => (out[cur] ??= { spent: new Map(), refunded: new Map() });
    for (const e of this.economic(`${ym}-01`, monthEnd(ym))) {
      if (e.type !== 'expense') continue;
      const c = ensure(e.cur);
      c.spent.set(e.cat, (c.spent.get(e.cat) ?? 0n) + e.amt);
      if (e.amt < 0n) c.refunded.set(e.cat, (c.refunded.get(e.cat) ?? 0n) - e.amt);
    }
    const limits = [...this.budgets].filter(([k]) => k.startsWith(`${ym}|`)).map(([k, v]) => { const [, cat, cur] = k.split('|'); return { cat, cur, planned: v }; });
    for (const l of limits) ensure(l.cur);
    const result = {};
    for (const [cur, c] of Object.entries(out)) {
      const lines = limits.filter((l) => l.cur === cur).map((l) => {
        const spent = c.spent.get(l.cat) ?? 0n;
        const tenths = (spent * 1000n) / l.planned; // truncated toward zero
        const status = spent * 100n >= l.planned * 100n ? 'OVER' : spent * 100n >= l.planned * 80n ? 'NEAR' : 'OK';
        return { cat: l.cat, planned: l.planned, spent, refunded: c.refunded.get(l.cat) ?? 0n, available: l.planned - spent, tenths, status };
      });
      const budgeted = new Set(lines.map((l) => l.cat));
      const totalSpent = sum([...c.spent.values()]);
      const totalRefunded = sum([...c.refunded.values()]);
      result[cur] = {
        lines, planned: sum(lines.map((l) => l.planned)), spent: sum(lines.map((l) => l.spent)),
        unbudgeted: sum([...c.spent].filter(([k]) => !budgeted.has(k)).map(([, v]) => v)),
        totalSpent, totalRefunded, totalGross: totalSpent + totalRefunded,
      };
    }
    return result;
  }

  // ---------------------------------------------------------- cards (ADR-0021)
  cardStatements(cardKey) {
    const card = this.cards.get(cardKey);
    const closings = [...(this.statements.get(cardKey) ?? [])].sort();
    const sums = new Map(closings.map((c) => [c, { total: 0n, paid: 0n }]));
    for (const t of this.idx.byCard.get(cardKey) ?? []) {
      if (t.cancelled || !t.statement) continue;
      const line = t.lines.find((l) => l.acc === card.accountKey);
      const s = sums.get(t.statement.closing);
      if (t.kind === 'CARD_PAYMENT') s.paid += line.amt; else s.total -= line.amt;
    }
    let carry = 0n;
    return closings.map((closing) => {
      const { total, paid } = sums.get(closing);
      const broughtForward = carry;
      const applied = minB(carry, maxB(0n, total - paid));
      const outstanding = maxB(0n, total - paid - applied);
      carry = carry - applied + maxB(0n, paid - total);
      return { closing, total, paid, broughtForward, applied, outstanding, carried: carry };
    });
  }

  cardDebt(cardKey) {
    const bal = this.balances().map.get(this.cards.get(cardKey).accountKey);
    return { debt: bal < 0n ? -bal : 0n, credit: bal > 0n ? bal : 0n };
  }

  // ---------------------------------------------------------- refunds
  eligible(expenseKey) {
    const e = this.txs.get(expenseKey);
    const reversed = sum(this.reversalsOf(expenseKey).map((t) => -t.cat.amt));
    const linked = sum(this.linksOf(expenseKey).map((l) => l.amount));
    return e.cat.amt - reversed - linked;
  }
  unidentified(creditKey) {
    const c = this.txs.get(creditKey);
    return -c.cat.amt - sum(this.activeLinks().filter((l) => l.credit === creditKey).map((l) => l.amount));
  }

  // ---------------------------------------------------------- serialisation
  toJSON() {
    return {
      baseCurrency: this.baseCurrency, seq: this.seq,
      accounts: [...this.accounts], cards: [...this.cards], cats: [...this.cats], people: [...this.people],
      txs: [...this.txs], links: this.links, rates: this.rates, budgets: [...this.budgets],
      statements: [...this.statements].map(([k, v]) => [k, [...v]]), bills: [...this.bills], manual: [...this.manual],
    };
  }
  static fromJSON(j) {
    const b = new Book(j.baseCurrency);
    b.seq = j.seq;
    for (const k of ['accounts', 'cards', 'cats', 'people', 'txs', 'budgets', 'bills', 'manual']) b[k] = new Map(j[k]);
    b.links = j.links; b.rates = j.rates;
    b.statements = new Map(j.statements.map(([k, v]) => [k, new Set(v)]));
    for (const t of b.txs.values()) b.index(t);
    return b;
  }
}

export const replacer = (_k, v) => (typeof v === 'bigint' ? `$big:${v}` : v);
export const reviver = (_k, v) => (typeof v === 'string' && v.startsWith('$big:') ? BigInt(v.slice(5)) : v);
export { D, S, R };
