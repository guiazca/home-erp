import { household, cardInvariants, oracleCycle, oracleCycleOfMonth, dayIn, ymAdd, iso, dim, M, S, sum, sql, recorder } from './lib.mjs';
const R = recorder('01-card-cycles');
const h = await household();
const configs = [[1, 10], [15, 25], [20, 5], [25, 8], [28, 5], [28, 28], [28, 30], [29, 9], [30, 31], [31, 10], [31, 31]];
const months = []; for (let [y, m] = [2026, 11]; y < 2028 || (y === 2028 && m <= 4); [y, m] = ymAdd(y, m, 1)) months.push([y, m]);
const addDay = (d, n) => new Date(Date.parse(d + 'T00:00:00Z') + n * 86400000).toISOString().slice(0, 10);
let total = 0, bad = [];
const sameDay = [];
for (const [cd, dd] of configs) {
  const card = await h.card(`C${cd}-${dd}`, cd, dd);
  for (const [y, m] of months) {
    const closing = dayIn(y, m, cd);
    for (const date of [addDay(closing, -1), closing, addDay(closing, 1)]) {
      const r = await h.post('/transactions/expense', { cardId: card.id, categoryId: h.expCat, amount: '1.01', currency: 'EUR', date, description: `p ${date}` });
      const want = oracleCycle(date, cd, dd);
      const [[c, due, ps, pe]] = sql(`select "closingDate","dueDate","periodStart","periodEnd" from card_statements where id='${r.cardStatementId}'`);
      const [py, pm] = ymAdd(want.y, want.m, -1);
      const wantStart = addDay(dayIn(py, pm, cd), 1);
      total++;
      if (c !== want.closing || due !== want.due || ps !== wantStart || pe !== want.closing || !(ps <= date && date <= pe)) bad.push({ cd, dd, date, got: [c, due, ps, pe], want: [want.closing, want.due, wantStart] });
      if (due <= c) sameDay.push(`closing ${cd} due ${dd}: statement closing ${c} due ${due}`);
    }
  }
  const p = await cardInvariants(h, card);
  if (p.length) bad.push({ card: card.name, p: p.slice(0, 5) });
}
R.section(`cycle allocation: ${total} boundary purchases over ${configs.length} cards, Nov 2026..Apr 2028 (includes 29 Feb 2028)`);
R.check('closing/due/period equal to oracle and ledger invariants hold', [], bad.slice(0, 8));
R.log(`  statements whose due date is not AFTER the closing date: ${new Set(sameDay).size}`);
[...new Set(sameDay)].slice(0, 6).forEach((x) => R.log('    ' + x));
R.log('  leap sample: ' + JSON.stringify(sql(`select c."closingDay", s."closingDate", s."dueDate" from card_statements s join cards c on c.id=s."cardId" where c."householdId"='${h.hid}' and c."closingDay" in (29,31) and s."closingDate" between '2028-02-01' and '2028-02-29' order by 1`)));

R.section('installments spanning several years');
const cases = [
  { total: '1000.00', n: 3, date: '2027-12-31', cd: 31, dd: 10 },
  { total: '100.00', n: 7, date: '2027-11-30', cd: 30, dd: 31 },
  { total: '999999.99', n: 120, date: '2027-01-29', cd: 29, dd: 9 },
  { total: '1.20', n: 120, date: '2026-11-26', cd: 28, dd: 5 },
  { total: '1234.57', n: 36, date: '2028-02-29', cd: 31, dd: 31 },
  { total: '5000.01', n: 60, date: '2026-12-25', cd: 25, dd: 8 },
  { total: '0.07', n: 7, date: '2027-02-28', cd: 28, dd: 28 },
];
for (const c of cases) {
  const card = await h.card(`I${c.cd}-${c.dd}-${c.n}`, c.cd, c.dd);
  const r = await h.post('/transactions/installment-purchase', { cardId: card.id, categoryId: h.expCat, totalAmount: c.total, installmentCount: c.n, currency: 'EUR', purchaseDate: c.date, description: 'parcelas' });
  const rows = sql(`select i.sequence, i.amount, i."dueDate", s."closingDate", s."dueDate", t.date, t.status from installments i join card_statements s on s.id=i."cardStatementId" join transactions t on t."installmentId"=i.id where i."planId"='${r.planId}' order by i.sequence`);
  // oracle: exact cents split, difference at most one cent, extra cents on the LAST installments
  const cents = M(c.total) / 10000n, base = cents / BigInt(c.n), rem = Number(cents % BigInt(c.n));
  const wantAmounts = Array.from({ length: c.n }, (_, i) => S((base + (i >= c.n - rem ? 1n : 0n)) * 10000n));
  const first = oracleCycle(c.date, c.cd, c.dd);
  const wantCycles = Array.from({ length: c.n }, (_, i) => { const [y, m] = ymAdd(first.y, first.m, i); return oracleCycleOfMonth(y, m, c.cd, c.dd); });
  R.check(`${c.total}/${c.n} closing ${c.cd} due ${c.dd} bought ${c.date}: count`, c.n, rows.length);
  R.check('  sum exact', S(M(c.total)), S(sum(rows.map((x) => M(x[1])))));
  R.check('  each amount', wantAmounts, rows.map((x) => S(M(x[1]))), true);
  R.check('  each statement closing', wantCycles.map((x) => x.closing), rows.map((x) => x[3]), true);
  R.check('  each due date (installment = statement = ledger date)', wantCycles.map((x) => x.due), rows.map((x) => (x[2] === x[4] && x[4] === x[5] ? x[4] : `mismatch ${x[2]}/${x[4]}/${x[5]}`)), true);
  R.log(`  first ${rows[0][3]}/${rows[0][2]}  last ${rows.at(-1)[3]}/${rows.at(-1)[2]}  amounts ${rows[0][1]} .. ${rows.at(-1)[1]}`);
  R.check('  invariants', [], await cardInvariants(h, card));
  const listed = (await h.get(`/cards/${card.id}/statements`)).length;
  R.check('  statement list returns all (no cap)', c.n, listed);
}

R.section('installment inputs at the edges');
const card = await h.card('edges', 20, 5);
const tryInst = async (label, body) => {
  const res = await h.api.post('/transactions/installment-purchase', { cardId: card.id, categoryId: h.expCat, currency: 'EUR', purchaseDate: '2026-11-10', description: label, ...body });
  let detail = res.json?.detail ?? res.json?.message ?? res.text.slice(0, 150);
  if (res.status < 300) {
    const [[principal, financed, s]] = sql(`select p."principalAmount", p."financedAmount", (select sum(amount) from installments i where i."planId"=p.id) from installment_plans p where p.id='${res.json.planId}'`);
    detail = `principal=${principal} financed=${financed} sum(installments)=${s}; first closing=` + sql(`select min(s."closingDate") from installments i join card_statements s on s.id=i."cardStatementId" where i."planId"='${res.json.planId}'`)[0][0];
  }
  R.log(`  ${label}: HTTP ${res.status} ${JSON.stringify(detail)}`);
  return res;
};
await tryInst('total 0.05 in 12 (less than one cent each)', { totalAmount: '0.05', installmentCount: 12 });
await tryInst('total 0 in 2', { totalAmount: '0', installmentCount: 2 });
await tryInst('total 10.005 in 3 (sub-cent)', { totalAmount: '10.005', installmentCount: 3 });
await tryInst('firstStatementMonth 2020-01 (6 years before purchase)', { totalAmount: '30.00', installmentCount: 3, firstStatementMonth: '2020-01' });
R.check('edge card invariants', [], await cardInvariants(h, card));
R.done();
