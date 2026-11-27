// Reconciliation: expected values from the independent oracle vs database, API views and exports.
import { execFileSync } from 'node:child_process';
import { D, S, monthEnd, addYm, addDaysIso, daysBetween, ymd, parts, sum, maxB } from './base.mjs';

export class Report {
  constructor() { this.assertions = 0; this.fail = new Map(); this.counts = new Map(); }
  eq(check, where, expected, actual) {
    this.assertions += 1;
    this.counts.set(check, (this.counts.get(check) ?? 0) + 1);
    const norm = (v) => (typeof v === 'bigint' ? S(v) : v);
    const e = JSON.stringify(expected, (_k, v) => norm(v)), a = JSON.stringify(actual, (_k, v) => norm(v));
    if (e === a) return true;
    if (!this.fail.has(check)) this.fail.set(check, { count: 0, samples: [] });
    const f = this.fail.get(check);
    f.count += 1;
    if (f.samples.length < 6) f.samples.push({ where, expected: JSON.parse(e ?? 'null'), actual: JSON.parse(a ?? 'null') });
    return false;
  }
  /** money comparison: actual is the API string */
  money(check, where, expected, actualString) {
    let actual;
    try { actual = D(actualString); } catch { actual = `unparseable:${actualString}`; }
    return this.eq(check, where, S(expected ?? 0n), typeof actual === 'bigint' ? S(actual) : actual);
  }
  summary() {
    return {
      assertions: this.assertions,
      failedChecks: Object.fromEntries(this.fail),
      perCheck: Object.fromEntries([...this.counts].map(([k, n]) => [k, { n, failed: this.fail.get(k)?.count ?? 0 }])),
    };
  }
}

export const psql = (container, db, sql) =>
  execFileSync('docker', ['exec', container, 'psql', '-U', 'qa', '-d', db, '-At', '-F', '\t', '-c', sql], { encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 })
    .split('\n').filter(Boolean).map((l) => l.split('\t'));

/** Database-level invariants, independent of the oracle. */
export function dbInvariants(rep, container, db) {
  const q = (sql) => psql(container, db, sql);
  rep.eq('db.balanced-per-currency', 'all', 0, q(`select count(*) from (select "transactionId", currency, sum(amount) s from postings group by 1,2 having sum(amount) <> 0) x`).map((r) => +r[0])[0]);
  rep.eq('db.tx-without-two-postings', 'all', 0, +q(`select count(*) from transactions t where (select count(*) from postings p where p."transactionId"=t.id) < 2`)[0][0]);
  rep.eq('db.cross-household-posting', 'all', 0, +q(`select count(*) from postings p join transactions t on t.id=p."transactionId" left join financial_accounts a on a.id=p."accountId" left join categories c on c.id=p."categoryId" where (a.id is not null and a."householdId"<>t."householdId") or (c.id is not null and c."householdId"<>t."householdId")`)[0][0]);
  rep.eq('db.foreign-currency-leg-outside-cross-transfer', 'all', 0, +q(`select count(*) from postings p join transactions t on t.id=p."transactionId" join financial_accounts a on a.id=p."accountId" where p.currency<>a.currency and t.kind<>'TRANSFER'`)[0][0]);
  rep.eq('db.statement-materialised-totals', 'all', 0, +q(`select count(*) from card_statements s join cards c on c.id=s."cardId" left join lateral (select coalesce(sum(-p.amount) filter (where t.kind<>'CARD_PAYMENT'),0) total, coalesce(sum(p.amount) filter (where t.kind='CARD_PAYMENT'),0) paid from transactions t join postings p on p."transactionId"=t.id where t."cardStatementId"=s.id and p."accountId"=c."accountId" and t.status<>'CANCELLED') x on true where x.total<>s."totalAmount" or x.paid<>s."paidAmount"`)[0][0]);
  rep.eq('db.refund-links-over-limit', 'all', 0, +q(`select count(*) from (select l."creditTransactionId" id from transaction_refund_links l where "unlinkedAt" is null group by 1 having sum(l.amount) > (select max(amount) from postings p where p."transactionId"=l."creditTransactionId" and p."accountId" is not null)) x`)[0][0]);
}

export function dbBalances(rep, container, db, hh) {
  const rows = psql(container, db, `select a.id, (a."openingBalance" + coalesce((select sum(p.amount) from postings p join transactions t on t.id=p."transactionId" where p."accountId"=a.id and p.currency=a.currency and t.status<>'CANCELLED'),0))::numeric(30,6) from financial_accounts a where a."householdId"='${hh.householdId}'`);
  const { map } = hh.book.balances();
  const byId = new Map(rows.map((r) => [r[0], r[1]]));
  rep.eq('db.account-count', hh.key, hh.book.accounts.size, rows.length);
  for (const a of hh.book.accounts.values()) rep.money('db.account-balance', `${hh.key}/${a.key}`, map.get(a.key), byId.get(a.id) ?? 'missing');
  const live = +psql(container, db, `select count(*) from transactions where "householdId"='${hh.householdId}' and status<>'CANCELLED'`)[0][0];
  rep.eq('db.live-transaction-count', hh.key, hh.book.live().length, live);
}

const mapObj = (o) => Object.fromEntries(Object.entries(o).sort().map(([k, v]) => [k, S(v)]));
const strObj = (o) => Object.fromEntries(Object.entries(o).sort().map(([k, v]) => [k, S(D(v))]));

export async function accounts(rep, w) {
  const book = w.book;
  const list = await w.api.ok('GET', '/accounts');
  const { map } = book.balances();
  rep.eq('api.accounts.count', w.key, book.accounts.size, list.length);
  for (const a of book.accounts.values()) {
    const got = list.find((x) => x.id === a.id);
    rep.money('api.accounts.balance', `${w.key}/${a.key}`, map.get(a.key), got?.balance ?? 'missing');
    rep.eq('api.accounts.status', `${w.key}/${a.key}`, a.status, got?.status);
  }
  const totals = await w.api.ok('GET', '/accounts/totals');
  const expected = {};
  for (const a of book.accounts.values()) if (a.type !== 'MEAL_BENEFIT') expected[a.currency] = (expected[a.currency] ?? 0n) + map.get(a.key);
  rep.eq('api.accounts.totals-by-currency', w.key, mapObj(expected), strObj(totals));
}

export async function cards(rep, w, { details = true } = {}) {
  const book = w.book;
  const list = await w.api.ok('GET', '/cards');
  for (const c of book.cards.values()) {
    const got = list.find((x) => x.id === c.id);
    const { debt, credit } = book.cardDebt(c.key);
    rep.money('api.cards.current-debt', `${w.key}/${c.key}`, debt, got?.currentDebt);
    rep.money('api.cards.credit-balance', `${w.key}/${c.key}`, credit, got?.creditBalance);
    if (c.limit !== null) rep.money('api.cards.available-limit', `${w.key}/${c.key}`, c.limit - debt, got?.availableLimit);
    const api = await w.api.ok('GET', `/cards/${c.id}/statements`);
    const exp = book.cardStatements(c.key);
    rep.eq('api.statements.closing-dates', `${w.key}/${c.key}`, exp.map((s) => s.closing), api.map((s) => s.closingDate).sort());
    for (const e of exp) {
      const g = api.find((s) => s.closingDate === e.closing);
      if (!g) continue;
      const at = `${w.key}/${c.key}/${e.closing}`;
      rep.money('api.statements.total', at, e.total, g.totalAmount ?? g.total);
      rep.money('api.statements.paid', at, e.paid, g.paidAmount ?? g.paid);
      rep.money('api.statements.outstanding', at, e.outstanding, g.outstanding);
      rep.money('api.statements.credit-brought-forward', at, e.broughtForward, g.creditBroughtForward);
      rep.money('api.statements.credit-applied', at, e.applied, g.creditApplied);
      rep.money('api.statements.credit-carried-forward', at, e.carried, g.creditCarriedForward);
      if (details && (e.total !== 0n || e.paid !== 0n)) {
        const det = await w.api.ok('GET', `/cards/statements/${g.id}`);
        const lines = det.transactions.filter((t) => t.kind !== 'CARD_PAYMENT');
        const signed = sum(lines.map((t) => D(t.amount) * (t.kind === 'INCOME' ? -1n : 1n)));
        // detail amount is the category line: purchases positive, refunds negative already or by kind
        const alt = sum(lines.map((t) => D(t.amount)));
        rep.eq('api.statement-detail.lines-add-up-to-total', at, true, signed === e.total || alt === e.total);
      }
    }
  }
}

const catName = (book, key) => book.cats.get(key)?.name ?? key;
const catIdOf = (book, key) => book.cats.get(key)?.id;

function compareByCurrency(rep, prefix, at, expected, actual, book, { categories = true } = {}) {
  const exp = Object.keys(expected).filter((c) => { const v = expected[c]; return v.income !== 0n || v.expenses !== 0n || v.refunds !== 0n || v.cats.size; }).sort();
  const act = actual.filter((c) => D(c.income) !== 0n || D(c.expenses) !== 0n || D(c.refunds) !== 0n || (c.expensesByCategory?.length ?? 0)).map((c) => c.currency).sort();
  rep.eq(`${prefix}.currencies`, at, exp, act);
  for (const cur of exp) {
    const e = expected[cur], a = actual.find((x) => x.currency === cur);
    if (!a) continue;
    rep.money(`${prefix}.income`, `${at}/${cur}`, e.income, a.income);
    rep.money(`${prefix}.expenses`, `${at}/${cur}`, e.expenses, a.expenses);
    rep.money(`${prefix}.refunds`, `${at}/${cur}`, e.refunds, a.refunds);
    rep.money(`${prefix}.gross`, `${at}/${cur}`, e.expenses + e.refunds, a.grossExpenses);
    if (a.net !== undefined) rep.money(`${prefix}.net`, `${at}/${cur}`, e.income - e.expenses, a.net);
    if (categories && a.expensesByCategory) {
      const want = [...e.cats].map(([k, v]) => `${catIdOf(book, k)}:${S(v.total)}:${S(v.refunds)}`).sort();
      const have = a.expensesByCategory.map((c) => `${c.categoryId}:${S(D(c.total))}:${S(D(c.refunds))}`).sort();
      rep.eq(`${prefix}.categories`, `${at}/${cur}`, want, have);
    }
  }
}

function compareBase(rep, prefix, at, o, r, book) {
  rep.money(`${prefix}.base.income`, at, o.base.income, r.income);
  rep.money(`${prefix}.base.expenses`, at, o.base.expenses, r.expenses);
  rep.money(`${prefix}.base.net`, at, o.base.income - o.base.expenses, r.net);
  rep.money(`${prefix}.base.refunds`, at, o.base.refunds, r.refunds);
  rep.eq(`${prefix}.base.unconverted-count`, at, o.base.unconvertedCount, r.unconvertedCount);
  const want = Object.entries(o.base.unconverted).map(([c, u]) => `${c}:${S(u.income)}:${S(u.expenses)}`).sort();
  const have = r.unconverted.map((u) => `${u.currency}:${S(D(u.income))}:${S(D(u.expenses))}`).sort();
  rep.eq(`${prefix}.base.unconverted`, at, want, have);
  rep.eq(`${prefix}.base.categories`, at,
    [...o.base.cats].map(([k, v]) => `${catIdOf(book, k)}:${S(v.total)}`).sort(),
    r.expensesByCategory.map((c) => `${c.categoryId}:${S(D(c.total))}`).sort());
}

export async function monthly(rep, w, ym, holder) {
  const book = w.book;
  const personId = holder ? book.people.get(holder) : undefined;
  const r = await w.api.ok('GET', `/reports/monthly?month=${ym}-01${personId ? `&holderPersonId=${personId}` : ''}`);
  const o = book.month(ym, holder);
  const at = `${w.key}/${ym}${holder ? `/${holder}` : ''}`;
  const prefix = holder ? 'api.monthly-person' : 'api.monthly';
  compareByCurrency(rep, prefix, at, o.byCur, r.byCurrency, book);
  compareBase(rep, prefix, at, o, r, book);
  // per-person split of base expenses
  const idOf = (h) => (h === null ? null : book.people.get(h));
  const want = [...o.base.persons].filter(([, v]) => v !== 0n).map(([h, v]) => `${idOf(h)}:${S(v)}`).sort();
  const have = r.expensesByPerson.filter((p) => D(p.total) !== 0n).map((p) => `${p.personId}:${S(D(p.total))}`).sort();
  rep.eq(`${prefix}.expensesByPerson`, at, want, have);
  rep.eq(`${prefix}.expensesByPerson-adds-up`, at, S(o.base.expenses), S(sum(r.expensesByPerson.map((p) => D(p.total)))));
  rep.eq(`${prefix}.dailyFlow`, at,
    [...o.base.daily].sort().map(([d, v]) => `${d}:${S(v.income)}:${S(v.expenses)}`),
    r.dailyFlow.map((d) => `${d.date}:${S(D(d.income))}:${S(D(d.expenses))}`));
  return r;
}

export async function dashboardMonth(rep, w, ym) {
  const book = w.book;
  const d = await w.api.ok('GET', `/dashboard/summary?month=${ym}-01`);
  const o = book.month(ym);
  const at = `${w.key}/${ym}`;
  const flat = d.month.byCurrency.map((c) => ({ currency: c.currency, income: c.income, expenses: c.expense, grossExpenses: c.grossExpense, refunds: c.refunds, net: c.net }));
  compareByCurrency(rep, 'api.dashboard-month', at, o.byCur, flat, book, { categories: false });
  const base = o.byCur[book.baseCurrency] ?? { income: 0n, expenses: 0n, refunds: 0n };
  rep.money('api.dashboard-month.base-currency-only.income', at, base.income, d.month.income);
  rep.money('api.dashboard-month.base-currency-only.expense', at, base.expenses, d.month.expense);
  // top categories: net, positive, per currency, eight largest values (no cross-currency addition)
  const all = [];
  for (const [cur, v] of Object.entries(o.byCur)) for (const [k, c] of v.cats) if (c.total > 0n) all.push({ id: catIdOf(book, k), cur, v: c.total });
  for (const t of d.topCategories) {
    const e = all.find((x) => x.id === t.categoryId && x.cur === t.currency);
    rep.money('api.dashboard-month.top-category-amount', `${at}/${t.currency}`, e?.v ?? 0n, t.amount);
  }
  rep.eq('api.dashboard-month.top-category-count', at, Math.min(8, all.length), d.topCategories.length);
  const bal = book.dashboardBalances();
  rep.eq('api.dashboard.balancesByCurrency', at, mapObj(bal.money), strObj(d.balancesByCurrency));
  rep.eq('api.dashboard.benefitsByCurrency', at, mapObj(bal.benefits), strObj(d.benefitsByCurrency));
  return d;
}

export async function budgets(rep, w, ym) {
  const book = w.book;
  const r = await w.api.ok('GET', `/budgets/status?month=${ym}-01`);
  const o = book.budgetStatus(ym);
  const at = `${w.key}/${ym}`;
  rep.eq('api.budgets.currencies', at, Object.keys(o).sort(), [...r.currencies].sort());
  for (const [cur, e] of Object.entries(o)) {
    const a = r.byCurrency.find((x) => x.currency === cur);
    if (!a) continue;
    rep.money('api.budgets.total-spent', `${at}/${cur}`, e.totalSpent, a.totals.totalSpent);
    rep.money('api.budgets.total-gross', `${at}/${cur}`, e.totalGross, a.totals.totalGross);
    rep.money('api.budgets.total-refunded', `${at}/${cur}`, e.totalRefunded, a.totals.totalRefunded);
    rep.money('api.budgets.planned', `${at}/${cur}`, e.planned, a.totals.planned);
    rep.money('api.budgets.unbudgeted', `${at}/${cur}`, e.unbudgeted, a.totals.unbudgetedSpend);
    rep.eq('api.budgets.line-count', `${at}/${cur}`, e.lines.length, a.lines.length);
    for (const l of e.lines) {
      const g = a.lines.find((x) => x.categoryId === catIdOf(book, l.cat));
      if (!g) continue;
      rep.money('api.budgets.line.spent', `${at}/${cur}/${l.cat}`, l.spent, g.spent);
      rep.money('api.budgets.line.available', `${at}/${cur}/${l.cat}`, l.available, g.available);
      rep.eq('api.budgets.line.status', `${at}/${cur}/${l.cat}`, l.status, g.status);
      rep.eq('api.budgets.line.percent', `${at}/${cur}/${l.cat}/${S(l.spent)}`, Number(l.tenths), Math.round(Number(g.usedPercent) * 10));
    }
  }
}

export async function annual(rep, w, year, months) {
  const book = w.book;
  const r = await w.api.ok('GET', `/reports/annual?year=${year}`);
  let baseIncome = 0n, baseExp = 0n, unconverted = 0, running = 0n;
  const yearByCur = {};
  for (let m = 1; m <= 12; m++) {
    const ym = `${year}-${String(m).padStart(2, '0')}`;
    const o = book.month(ym);
    const at = `${w.key}/${ym}`;
    const row = r.months[m - 1];
    rep.money('api.annual.month.income', at, o.base.income, row.income);
    rep.money('api.annual.month.expenses', at, o.base.expenses, row.expenses);
    running += o.base.income - o.base.expenses;
    rep.money('api.annual.month.cumulative', at, running, row.cumulativeNet);
    baseIncome += o.base.income; baseExp += o.base.expenses; unconverted += o.base.unconvertedCount;
    for (const c of r.byCurrency) {
      const e = o.byCur[c.currency] ?? { income: 0n, expenses: 0n, refunds: 0n };
      const g = c.months[m - 1];
      rep.money('api.annual.byCurrency.month.income', `${at}/${c.currency}`, e.income, g.income);
      rep.money('api.annual.byCurrency.month.expenses', `${at}/${c.currency}`, e.expenses, g.expenses);
      rep.money('api.annual.byCurrency.month.refunds', `${at}/${c.currency}`, e.refunds, g.refunds);
    }
    for (const cur of Object.keys(o.byCur)) {
      const t = (yearByCur[cur] ??= { income: 0n, expenses: 0n, refunds: 0n, cats: new Map() });
      t.income += o.byCur[cur].income; t.expenses += o.byCur[cur].expenses; t.refunds += o.byCur[cur].refunds;
      for (const [k, v] of o.byCur[cur].cats) { const x = t.cats.get(k) ?? { total: 0n, refunds: 0n }; x.total += v.total; x.refunds += v.refunds; t.cats.set(k, x); }
    }
  }
  compareByCurrency(rep, 'api.annual.byCurrency', `${w.key}/${year}`, yearByCur, r.byCurrency, book);
  rep.money('api.annual.income', `${w.key}/${year}`, baseIncome, r.income);
  rep.money('api.annual.expenses', `${w.key}/${year}`, baseExp, r.expenses);
  rep.eq('api.annual.unconverted-count', `${w.key}/${year}`, unconverted, r.unconvertedCount);
  // previous-year comparison
  if (r.previousYear) {
    let pi = 0n, pe = 0n;
    for (let m = 1; m <= 12; m++) { const o = book.month(`${year - 1}-${String(m).padStart(2, '0')}`); pi += o.base.income; pe += o.base.expenses; }
    rep.money('api.annual.previous.income', `${w.key}/${year}`, pi, r.previousYear.income);
    rep.money('api.annual.previous.expenses', `${w.key}/${year}`, pe, r.previousYear.expenses);
  }
  // annual CSV = same figures as the JSON report
  const csv = parseCsv((await w.api.raw('GET', `/reports/export/annual?year=${year}`)).text);
  for (const row of csv) {
    if (row.section === 'month' || row.section === 'currency_month') {
      const ym = row.period;
      const o = book.month(ym);
      const e = row.section === 'month' ? { income: o.base.income, expenses: o.base.expenses, refunds: o.base.refunds } : (o.byCur[row.currency] ?? { income: 0n, expenses: 0n, refunds: 0n });
      rep.money(`csv.annual.${row.section}.income`, `${w.key}/${ym}/${row.currency}`, e.income, row.income);
      rep.money(`csv.annual.${row.section}.expenses`, `${w.key}/${ym}/${row.currency}`, e.expenses, row.expenses);
      rep.money(`csv.annual.${row.section}.gross`, `${w.key}/${ym}/${row.currency}`, e.expenses + e.refunds, row.gross_expenses);
    }
  }
  rep.eq('csv.annual.row-count', `${w.key}/${year}`, 12 + r.expensesByCategory.length + 12 * r.byCurrency.length + r.unconverted.length, csv.length);
}

export function parseCsv(text) {
  const rows = [];
  let row = [], cell = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) { if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += ch; }
    else if (ch === '"') q = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\r') { /* skip */ }
    else if (ch === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else cell += ch;
  }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i]])));
}

function multisetDiff(expected, actual) {
  const m = new Map();
  for (const k of expected) m.set(k, (m.get(k) ?? 0) + 1);
  for (const k of actual) m.set(k, (m.get(k) ?? 0) - 1);
  const missing = [], extra = [];
  for (const [k, n] of m) { if (n > 0) missing.push(`${k} x${n}`); if (n < 0) extra.push(`${k} x${-n}`); }
  return { missingCount: missing.length, extraCount: extra.length, missing: missing.slice(0, 5), extra: extra.slice(0, 5) };
}

export async function exports_(rep, w, from, to) {
  const book = w.book;
  const live = book.live().filter((t) => t.date >= from && t.date <= to);
  const accName = (k) => book.accounts.get(k).name;
  const expected = [];
  for (const t of live) {
    for (const l of t.lines) expected.push(`${t.date}|${t.kind}|${t.desc}|A:${accName(l.acc)}|${S(l.amt)}|${book.accCurrency(l.acc)}`);
    if (t.cat) expected.push(`${t.date}|${t.kind}|${t.desc}|C:${t.cat.cat === '__benefit__' ? 'Carregamentos de benefícios' : catName(book, t.cat.cat)}|${S(t.cat.amt)}|${t.cur}`);
    if (t.kind === 'TRANSFER') {
      const a = book.accCurrency(t.from), b = book.accCurrency(t.to);
      if (a !== b) { // documented counterpart legs, so that each currency closes to zero
        expected.push(`${t.date}|${t.kind}|${t.desc}|A:${accName(t.to)}|${S(t.sent)}|${a}`);
        expected.push(`${t.date}|${t.kind}|${t.desc}|A:${accName(t.from)}|${S(-t.received)}|${b}`);
      }
    }
  }
  const key = (r) => `${r.date}|${r.kind}|${r.description}|${r.account ? `A:${r.account}` : `C:${r.category}`}|${S(D(r.amount))}|${r.currency}`;
  const ledgerCsv = parseCsv((await w.api.raw('GET', `/reports/export/transactions?from=${from}&to=${to}`)).text);
  rep.eq('csv.ledger.rows', `${w.key}/${from}..${to}`, { missingCount: 0, extraCount: 0, missing: [], extra: [] }, multisetDiff(expected, ledgerCsv.map(key)));
  const json = await w.api.ok('GET', `/reports/export/transactions.json?from=${from}&to=${to}`);
  rep.eq('json.ledger.rows', `${w.key}/${from}..${to}`, { missingCount: 0, extraCount: 0, missing: [], extra: [] }, multisetDiff(expected, json.rows.map(key)));
  rep.eq('json.ledger.amounts-are-strings', w.key, 0, json.rows.filter((r) => typeof r.amount !== 'string').length);
  // simple mode: one row per transaction
  const simple = parseCsv((await w.api.raw('GET', `/reports/export/transactions?from=${from}&to=${to}&mode=simple`)).text);
  rep.eq('csv.simple.row-count', `${w.key}/${from}..${to}`, live.length, simple.length);
  const byDesc = new Map(simple.map((r) => [`${r.date}|${r.kind}|${r.description}`, r]));
  rep.eq('csv.simple.card-payments', `${w.key}/${from}..${to}`, { missingCount: 0, extraCount: 0, missing: [], extra: [] }, multisetDiff(
    live.filter((t) => t.kind === 'CARD_PAYMENT').map((t) => { const bank = t.lines.find((l) => l.amt < 0n), card = t.lines.find((l) => l.amt > 0n); return `${t.date}|${accName(bank.acc)}|${S(bank.amt)}|${accName(card.acc)}|${S(card.amt)}`; }),
    simple.filter((r) => r.kind === 'CARD_PAYMENT').map((r) => `${r.date}|${r.account}|${S(D(r.amount))}|${r.to_account}|${S(D(r.to_amount))}`)));
  for (const t of live) {
    const r = byDesc.get(`${t.date}|${t.kind}|${t.desc}`);
    if (t.kind === 'CARD_PAYMENT' || !r) continue;
    const at = `${w.key}/${t.date}/${t.desc}`;
    if (t.kind === 'TRANSFER') {
      rep.eq('csv.simple.transfer', at,
        { account: accName(t.from), amount: S(-t.sent), currency: book.accCurrency(t.from), to_account: accName(t.to), to_amount: S(t.received), to_currency: book.accCurrency(t.to), fee: t.cat ? S(t.cat.amt) : '', category: '' },
        { account: r.account, amount: r.amount && S(D(r.amount)), currency: r.currency, to_account: r.to_account, to_amount: r.to_amount && S(D(r.to_amount)), to_currency: r.to_currency, fee: r.fee_amount && S(D(r.fee_amount)), category: r.category });
    } else if (t.lines.length > 1) {
      rep.eq('csv.simple.mixed-payment', at, [t.lines.map((l) => accName(l.acc)).sort(), S(sum(t.lines.map((l) => l.amt)))], [r.account.split(' + ').sort(), r.amount && S(D(r.amount))]);
    } else {
      rep.eq('csv.simple.single', at, [accName(t.lines[0].acc), S(t.lines[0].amt), book.accCurrency(t.lines[0].acc), t.cat.cat === '__benefit__' ? 'Carregamentos de benefícios' : catName(book, t.cat.cat), ''], [r.account, r.amount && S(D(r.amount)), r.currency, r.category, r.to_account]);
    }
  }
}

/** Walk the paginated transaction list: every live movement exactly once, with the right figures. */
export async function transactionList(rep, w, { limit = 200, filters = '' } = {}) {
  const book = w.book;
  const seen = new Map();
  let cursor, dup = 0, pages = 0;
  do {
    const page = await w.api.ok('GET', `/transactions?limit=${limit}${cursor ? `&cursor=${cursor}` : ''}${filters}`);
    pages++;
    for (const i of page.items) { if (seen.has(i.id)) dup++; seen.set(i.id, i); }
    cursor = page.nextCursor;
  } while (cursor && pages < 5000);
  const live = book.live();
  rep.eq(`api.list(limit=${limit}).no-duplicates`, w.key, 0, dup);
  rep.eq(`api.list(limit=${limit}).complete`, w.key, live.length, seen.size);
  const byDesc = new Map(live.map((t) => [`${t.date}|${t.kind}|${t.desc}`, t]));
  const byId = new Map(live.filter((t) => t.id).map((t) => [t.id, t]));
  for (const i of seen.values()) {
    const t = byId.get(i.id) ?? (i.kind === 'CARD_PAYMENT' ? undefined : byDesc.get(`${i.date}|${i.kind}|${i.description}`));
    if (!t) { if (i.kind !== 'CARD_PAYMENT') rep.eq('api.list.unknown-row', w.key, null, `${i.date}|${i.kind}|${i.description}`); continue; }
    if (!t.id) t.id = i.id;
    let amount, currency = t.cur, category = null;
    if (t.kind === 'TRANSFER') { amount = t.sent; currency = book.accCurrency(t.from); }
    else if (t.kind === 'CARD_PAYMENT') amount = sum(t.lines.filter((l) => l.amt > 0n).map((l) => l.amt));
    else { amount = t.cat.amt < 0n ? -t.cat.amt : t.cat.amt; category = t.cat.cat === '__benefit__' ? 'Carregamentos de benefícios' : catName(book, t.cat.cat); }
    const label = t.kind === 'TRANSFER' ? `api.list.transfer${t.cat ? '-with-fee' : ''}${book.accCurrency(t.from) !== book.accCurrency(t.to) ? '-cross' : ''}` : 'api.list.row';
    rep.eq(`${label}.amount+currency`, `${w.key}/${t.date}/${t.desc}`, `${S(amount)} ${currency}`, `${S(D(i.amount))} ${i.currency}`);
    if (t.kind !== 'TRANSFER') rep.eq('api.list.row.category', `${w.key}/${t.desc}`, category, i.category?.name ?? null);
    // one entry per account, with the amount in the account's own currency
    const want = [...new Set(t.lines.map((l) => l.acc))].map((a) => `${book.accounts.get(a).id}`).sort();
    rep.eq('api.list.accounts', `${w.key}/${t.desc}`, want, i.accounts.map((a) => a.id).sort());
    for (const a of i.accounts) {
      const own = t.lines.filter((l) => book.accounts.get(l.acc).id === a.id);
      rep.eq('api.list.account-amount-is-own-currency-line', `${w.key}/${t.desc}`, true, own.some((l) => l.amt === D(a.amount)));
    }
  }
  return { pages, rows: seen.size };
}

export async function balancesReport(rep, w, ym, holder) {
  const book = w.book;
  const personId = holder ? book.people.get(holder) : undefined;
  const r = await w.api.ok('GET', `/reports/balances?month=${ym}-01${personId ? `&holderPersonId=${personId}` : ''}`);
  const o = book.balancesReport(ym, holder);
  const at = `${w.key}/${ym}${holder ? `/${holder}` : ''}`;
  const money = [...o.accounts].filter(([, v]) => !v.benefit);
  rep.eq('api.balances.accounts', at, money.map(([k, v]) => `${book.accounts.get(k).id}:${S(v.bal)}`).sort(), r.accounts.map((a) => `${a.accountId}:${S(D(a.balance))}`).sort());
  rep.eq('api.balances.benefit-accounts', at, [...o.accounts].filter(([, v]) => v.benefit).map(([k, v]) => `${book.accounts.get(k).id}:${S(v.bal)}`).sort(), r.benefits.accounts.map((a) => `${a.accountId}:${S(D(a.balance))}`).sort());
  rep.eq('api.balances.byCurrency', at, mapObj(o.byCurrency), Object.fromEntries(r.byCurrency.map((c) => [c.currency, S(D(c.balance))]).sort()));
  rep.money('api.balances.netWorth-base-currency-only', at, o.netWorth, r.netWorth);
}

export async function benefitReport(rep, w, ym) {
  const book = w.book;
  const r = await w.api.ok('GET', `/benefit-cards/report?month=${ym}-01`);
  const end = monthEnd(ym), start = `${ym}-01`;
  const endBal = book.balances(end).map;
  for (const c of r.cards) {
    const a = [...book.accounts.values()].find((x) => x.id === c.id);
    const month = book.live().filter((t) => t.date >= start && t.date <= end && t.lines.some((l) => l.acc === a.key));
    const lineSum = (f) => sum(month.filter(f).flatMap((t) => t.lines.filter((l) => l.acc === a.key).map((l) => l.amt)));
    const at = `${w.key}/${ym}/${a.key}`;
    rep.money('api.benefit-report.closing', at, endBal.get(a.key), c.closingBalance);
    rep.money('api.benefit-report.topups', at, lineSum((t) => t.kind === 'BENEFIT_LOAD'), c.topUps);
    rep.money('api.benefit-report.purchases', at, -lineSum((t) => t.kind === 'EXPENSE' && !t.reversalOf), c.purchases);
    rep.money('api.benefit-report.reversals', at, lineSum((t) => !!t.reversalOf), c.reversals);
    rep.money('api.benefit-report.opening', at, endBal.get(a.key) - lineSum(() => true), c.openingBalance);
  }
  for (const p of r.spendingPower) {
    const rows = [...book.accounts.values()].filter((a) => a.kind === 'ASSET' && a.currency === p.currency && (a.openingDate <= end || book.balances(end).moved.has(a.key)));
    rep.money('api.benefit-report.spending-money', `${w.key}/${ym}/${p.currency}`, sum(rows.filter((a) => a.type !== 'MEAL_BENEFIT').map((a) => endBal.get(a.key))), p.money);
    rep.money('api.benefit-report.spending-benefits', `${w.key}/${ym}/${p.currency}`, sum(rows.filter((a) => a.type === 'MEAL_BENEFIT').map((a) => endBal.get(a.key))), p.benefits);
  }
}

// ------------------------------------------------------------------ calendar
function manualOccurrences(e, from, to) {
  const out = [];
  const stepMonths = { MONTHLY: 1, BIMONTHLY: 2, QUARTERLY: 3, SEMIANNUAL: 6, ANNUAL: 12 }[e.frequency];
  const nominal = [];
  if (!e.frequency) nominal.push(e.startDate);
  else if (stepMonths) {
    const [y, m, d] = parts(e.startDate);
    for (let i = 0; i < 400; i += stepMonths) { const x = ymd(y, m + i, d); if (x > addDaysIso(to, 800)) break; nominal.push(x); }
  } else {
    const step = e.frequency === 'WEEKLY' ? 7 : 14;
    for (let x = e.startDate; x <= addDaysIso(to, 800); x = addDaysIso(x, step)) nominal.push(x);
  }
  for (const n of nominal) {
    if (e.endDate && n > e.endDate) continue;
    const o = e.overrides[n] ?? {};
    const date = o.movedTo ?? n;
    if (date >= from && date <= to) out.push({ nominal: n, date, status: o.status ?? null });
  }
  return out;
}

function billStandingOracle(book, rec) {
  let billed = rec.total, paid = 0n;
  for (const p of rec.payments) {
    const t = book.txs.get(p.tx);
    if (t.cancelled) continue;
    paid += p.amount;
    // money returned on the debit: first what no bill claimed, then what the bill got above its total (ADR-0022)
    const returned = sum(book.activeLinks().filter((l) => l.expense === p.tx).map((l) => l.amount));
    const free = maxB(0n, t.cat.amt - p.amount);
    const excess = maxB(0n, p.amount - rec.total);
    const rest = maxB(0n, returned - free);
    paid -= rest < excess ? rest : excess;
  }
  // ADR-0022.7: decisions that the returned money no longer covers are withdrawn, newest first
  const returnedPending = sum(rec.payments.filter((p) => !book.txs.get(p.tx).cancelled).map((p) => {
    const t = book.txs.get(p.tx);
    const returned = sum(book.activeLinks().filter((l) => l.expense === p.tx).map((l) => l.amount));
    const rest = maxB(0n, returned - maxB(0n, t.cat.amt - p.amount) - maxB(0n, p.amount - rec.total));
    return rest < p.amount ? rest : p.amount;
  }));
  let decided = 0n;
  for (const a of rec.adjustments) { if (decided + a.amount > returnedPending) break; decided += a.amount; if (a.kind === 'REDUCTION') { billed -= a.amount; paid -= a.amount; } else paid -= a.amount; }
  return { billed, paid, outstanding: maxB(0n, billed - paid) };
}

export async function calendar(rep, w, from, to, today) {
  const book = w.book;
  const r = await w.api.ok('GET', `/calendar?from=${from}&to=${to}`);
  const at = `${w.key}/${from}..${to}`;
  const ids = r.events.map((e) => e.id);
  rep.eq('api.calendar.unique-ids', at, ids.length, new Set(ids).size);
  // card statements
  const wantS = [];
  for (const c of book.cards.values()) {
    for (const s of book.cardStatements(c.key)) {
      const [y, m] = parts(s.closing);
      const due = c.dueDay > c.closingDay ? ymd(y, m, c.dueDay) : ymd(y, m + 1, c.dueDay);
      if (due < from || due > to || s.total <= 0n) continue;
      const settled = s.paid + s.applied;
      const status = s.outstanding === 0n ? 'PAID' : due < today ? 'OVERDUE' : settled > 0n ? 'PARTIALLY_PAID' : s.closing < today ? 'CONFIRMED' : 'FORECAST';
      wantS.push(`${due}|${book.accounts.get(c.accountKey).name}|${S(s.total)}|${S(s.outstanding)}|${status}|${c.currency}`);
    }
  }
  const haveS = r.events.filter((e) => e.source === 'CARD_STATEMENT').map((e) => `${e.date}|${e.title.replace('Fatura — ', '')}|${S(D(e.amount))}|${S(D(e.outstanding))}|${e.status}|${e.currency}`);
  rep.eq('api.calendar.card-statements', at, { missingCount: 0, extraCount: 0, missing: [], extra: [] }, multisetDiff(wantS, haveS));
  // installments: each live one appears once and never adds to the total (it is inside its statement)
  const wantI = book.live().filter((t) => t.plan && t.date >= from && t.date <= to).map((t) => `${t.date}|${t.planDesc} (${t.seqInPlan}/${t.planCount})|${S(t.cat.amt)}`);
  const haveI = r.events.filter((e) => e.source === 'INSTALLMENT').map((e) => `${e.date}|${e.title}|${S(D(e.amount))}`);
  rep.eq('api.calendar.installments', at, { missingCount: 0, extraCount: 0, missing: [], extra: [] }, multisetDiff(wantI, haveI));
  rep.eq('api.calendar.installments-not-counted-twice', at, 0, r.events.filter((e) => e.source === 'INSTALLMENT' && e.countsInTotal).length);
  // bills
  const wantB = [];
  for (const [, b] of book.bills) {
    if (b.dueDate < from || b.dueDate > to) continue;
    const s = billStandingOracle(book, b);
    const status = s.outstanding === 0n ? 'PAID' : b.dueDate < today ? 'OVERDUE' : s.paid > 0n ? 'PARTIALLY_PAID' : 'CONFIRMED';
    wantB.push(`${b.id}|${S(s.billed)}|${S(s.outstanding)}|${status}|${b.currency}`);
  }
  const haveB = r.events.filter((e) => e.source === 'BILL').map((e) => `${e.id.slice(5)}|${S(D(e.amount))}|${S(D(e.outstanding))}|${e.status}|${e.currency}`);
  rep.eq('api.calendar.bills', at, { missingCount: 0, extraCount: 0, missing: [], extra: [] }, multisetDiff(wantB, haveB));
  // manual events
  const wantM = [];
  for (const e of book.manual.values()) for (const o of manualOccurrences(e, from, to)) {
    const status = o.status ?? (o.date < today ? 'OVERDUE' : e.amount && e.amountIsEstimate === false ? 'CONFIRMED' : 'FORECAST');
    wantM.push(`${e.title}|${o.date}|${e.amount ? S(D(e.amount)) : null}|${status}`);
  }
  const haveM = r.events.filter((e) => e.source === 'MANUAL').map((e) => `${e.title}|${e.date}|${e.amount ? S(D(e.amount)) : null}|${e.status}`);
  rep.eq('api.calendar.manual', at, { missingCount: 0, extraCount: 0, missing: [], extra: [] }, multisetDiff(wantM, haveM));
  // recurring: no occurrence before today other than materialised ones (none exist before today here)
  rep.eq('api.calendar.recurring-not-invented-in-the-past', at, 0, r.events.filter((e) => e.source === 'RECURRING' && e.date < today).length);
  // totals per currency = what the events say, never mixing currencies
  const totals = new Map();
  for (const e of r.events) if (e.direction === 'OUT' && e.countsInTotal && e.currency && !['PAID', 'CANCELLED', 'INFO'].includes(e.status)) totals.set(e.currency, (totals.get(e.currency) ?? 0n) + (e.outstanding === null ? 0n : D(e.outstanding)));
  rep.eq('api.calendar.totalsByCurrency', at, [...totals].sort().map(([c, v]) => `${c}:${S(v)}`), r.totalsByCurrency.map((t) => `${t.currency}:${S(D(t.toPay))}`));
  return r;
}

export async function dashboardUpcoming(rep, w, today) {
  const d = await w.api.ok('GET', '/dashboard/summary');
  const cal = await w.api.ok('GET', `/calendar?from=${today}&to=${addDaysIso(today, 30)}`);
  const due = cal.events.filter((e) => e.direction === 'OUT' && !['PAID', 'CANCELLED', 'INFO'].includes(e.status));
  rep.eq('api.dashboard.upcoming-equals-calendar', w.key, due.map((e) => `${e.source}|${e.date}|${e.outstanding}`).sort(), d.upcoming.items.map((i) => `${i.kind}|${i.dueDate}|${i.amount}`).sort());
  const totals = {};
  for (const e of due) if (e.countsInTotal && e.outstanding) totals[e.currency] = (totals[e.currency] ?? 0n) + D(e.outstanding);
  rep.eq('api.dashboard.upcoming-totals', w.key, mapObj(Object.fromEntries(Object.entries(totals).filter(([, v]) => v > 0n))), strObj(d.upcoming.totalByCurrency));
  // card summary: the oldest statement still asking for money
  for (const c of w.book.cards.values()) {
    if (c.status !== 'ACTIVE') continue;
    const g = d.cards.find((x) => x.id === c.id);
    const oldest = w.book.cardStatements(c.key).find((s) => s.outstanding > 0n);
    if (oldest) rep.eq('api.dashboard.card-current-statement', `${w.key}/${c.key}`, `${oldest.closing}:${S(oldest.outstanding)}`, g?.currentStatement ? `${g.currentStatement.closingDate}:${S(D(g.currentStatement.outstanding))}` : null);
  }
}

export async function refundDetails(rep, w, max = 60) {
  const book = w.book;
  const expenses = [...new Set(book.activeLinks().map((l) => l.expense))].slice(0, max);
  for (const e of expenses) {
    const t = book.txs.get(e);
    const r = await w.api.ok('GET', `/transactions/${t.id}/refunds`);
    rep.money('api.refund-detail.net', `${w.key}/${t.desc}`, book.eligible(e), r.net);
  }
}
