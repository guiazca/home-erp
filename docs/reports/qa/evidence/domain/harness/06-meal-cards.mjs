import { household, M, S, sql, setClock, recorder } from './lib.mjs';
const R = recorder('06-meal-cards');
const h = await household();
const D = (d) => `2027-03-${String(d).padStart(2, '0')}`;
const bank = await h.account('Banco', { openingBalance: '1000' });
const people = await h.get('/people');
const me = (people.items ?? people)[0].id;
const kid = (await h.post('/people', { displayName: 'Dependente Sintetico' })).id;
const mk = async (name, extra) => (await h.post('/benefit-cards', { name, currency: 'EUR', openingBalanceDate: '2027-01-01', ...extra })).id;
const k1 = await mk('VR-1', { holderPersonId: me, openingBalance: '10.00', expectedTopUpAmount: '120.00', expectedTopUpDay: 31 });
const k2 = await mk('VA-2', { holderPersonId: me, expectedTopUpAmount: '250.00', expectedTopUpDay: 5 });
const k3 = await mk('VR-kid', { holderPersonId: kid });
const kb = (await h.post('/benefit-cards', { name: 'VR-BRL', currency: 'BRL', openingBalance: '300' })).id;
sql(`update financial_accounts set "createdAt"='2027-01-01' where id in ('${k1}','${k2}')`);
const top = (id, amount, date, key) => h.api.post(`/benefit-cards/${id}/top-ups`, { amount, date, ...(key ? { idempotencyKey: key } : {}) });
const buy = (id, amount, date, extra = {}) => h.api.post(`/benefit-cards/${id}/purchases`, { amount, date, description: extra.description ?? `compra ${amount}`, categoryId: h.expCat, ...extra });
const rev = (id, pid, amount, date, extra = {}) => h.api.post(`/benefit-cards/${id}/purchases/${pid}/reversals`, { amount, date, ...extra });
const accounts = async () => Object.fromEntries((await h.get('/accounts')).map((a) => [a.id, a.balance]));
const n = (v) => v.replace(/(\.\d\d)0000$/, '$1');

R.section('monthly flow with hand-computed expectations (March 2027)');
await top(k1, '120.00', D(1)); await top(k2, '250.00', D(5)); await top(k3, '80.00', D(2));
const p1 = (await buy(k1, '65.00', D(10), { otherPayment: { accountId: bank, amount: '25.00' }, description: 'misto' })).json.id; // card 40 + bank 25
const p2 = (await buy(k2, '100.00', D(11))).json.id;
const p3 = (await buy(k3, '33.33', D(12), { otherPayment: { accountId: bank, amount: '11.11' } })).json.id; // card 22.22
await rev(k1, p1, '15.00', D(13));
await h.post('/transactions/transfer', { fromAccountId: bank, toAccountId: k2, amount: '50.00', currency: 'EUR', date: D(14), description: 'carregamento proprio' });
// expected balances: k1 10+120-40+15=105 ; k2 250-100+50=200 ; k3 80-22.22=57.78 ; bank 1000-25-11.11-50=913.89
let a = await accounts();
R.check('balances k1,k2,k3,bank', ['105.00', '200.00', '57.78', '913.89'], [n(a[k1]), n(a[k2]), n(a[k3]), n(a[bank])]);
const totals = await h.get('/accounts/totals');
R.check('/accounts/totals EUR is bank only', '913.89', n(totals.EUR));
R.check('/accounts/totals has no BRL (only benefit is BRL)', undefined, totals.BRL);
const dash = await h.get('/dashboard/summary?month=2027-03-01');
R.check('dashboard bank / benefits by currency', [{ EUR: '913.89' }, { BRL: '300.00', EUR: '362.78' }], [Object.fromEntries(Object.entries(dash.balancesByCurrency).map(([k, v]) => [k, n(v)])), Object.fromEntries(Object.entries(dash.benefitsByCurrency).sort().map(([k, v]) => [k, n(v)]))]);
// expenses: 65 + 100 + 33.33 - 15 = 183.33 ; income: none
R.check('dashboard month income/expense (top-ups and self top-up excluded)', ['0.00', '183.33'], [n(dash.month.income), n(dash.month.expense)]);
const rep = await h.get('/reports/monthly?month=2027-03-01');
R.check('monthly report income/expenses/gross/refunds', ['0.00', '183.33', '198.33', '15.00'], [rep.income, rep.expenses, rep.grossExpenses, rep.refunds].map(n));
const bal = await h.get('/reports/balances?month=2027-03-01');
R.check('net worth excludes benefits', [['EUR', '913.89']], bal.byCurrency.map((x) => [x.currency, n(x.balance ?? x.total)]));
R.check('benefits listed apart', [['BRL', '300.00'], ['EUR', '362.78']], bal.benefits.byCurrency.map((x) => [x.currency, n(x.balance ?? x.total)]).sort());
const bud = await h.get('/budgets/status?month=2027-03-01');
R.check('budget spend EUR counts each purchase once, net of reversal', '183.33', n(bud.byCurrency.find((x) => x.currency === 'EUR').totals.totalSpent));
const annual = await h.get('/reports/annual?year=2027');
R.log('  annual 2027 EUR: ' + JSON.stringify((annual.byCurrency ?? []).map((x) => ({ c: x.currency, income: x.income, expenses: x.expenses }))));
const br = await h.get('/benefit-cards/report?month=2027-03-01');
for (const c of br.cards) R.check(`benefit report identity ${c.name}: open+load+other-purch+rev=close`, c.closingBalance, S(M(c.openingBalance) + M(c.topUps) + M(c.otherIn) - M(c.purchases) + M(c.reversals)), true);
R.check('benefit report: k1', ['10.00', '120.00', '0.00', '40.00', '15.00', '105.00'], ((c) => [c.openingBalance, c.topUps, c.otherIn, c.purchases, c.reversals, c.closingBalance].map(n))(br.cards.find((c) => c.id === k1)));
R.check('spending power EUR (money, benefits, total)', ['913.89', '362.78', '1276.67'], ((s) => [s.money, s.benefits, s.total].map(n))(br.spendingPower.find((x) => x.currency === 'EUR')));
R.check('report byCategory EUR = benefit-paid only (40-15+100+22.22)', '147.22', n(br.byCategory.find((x) => x.currency === 'EUR').amount));

R.section('person views: mixed payments are split, nothing counted twice');
const bankOwner = await h.account('Banco do dependente', { holderPersonId: kid, openingBalance: '100' });
const p4 = (await buy(k1, '10.00', D(20), { otherPayment: { accountId: bankOwner, amount: '3.00' }, description: 'dois titulares' })).json.id;
const mine = await h.get(`/reports/monthly?month=2027-03-01&holderPersonId=${me}`), his = await h.get(`/reports/monthly?month=2027-03-01&holderPersonId=${kid}`), all = await h.get('/reports/monthly?month=2027-03-01');
// shared bank paid 25 + 11.11 = 36.11 belongs to nobody; total 193.33
R.check('me + dependent + unowned(36.11) = total 193.33', n(all.expenses), n(S(M(mine.expenses) + M(his.expenses) + M('36.11'))));
R.log(`  me=${mine.expenses} dependent=${his.expenses} total=${all.expenses}`);
const bf = await h.get(`/benefit-cards/report?month=2027-03-01&holderPersonId=${me}`);
R.check('benefit report holder filter: only my cards', ['VA-2', 'VR-1'], bf.cards.map((c) => c.name).sort());

R.section('rules: money cannot leave a benefit card or become free income');
const before = JSON.stringify(await accounts());
const attempts = {
  income: await h.api.post('/transactions/income', { accountId: k1, categoryId: h.incCat, amount: '5', currency: 'EUR', date: D(21), description: 'x' }),
  transferOut: await h.api.post('/transactions/transfer', { fromAccountId: k1, toAccountId: bank, amount: '5', currency: 'EUR', date: D(21), description: 'x' }),
  transferOutNegativeViaCross: await h.api.post('/transactions/transfer', { fromAccountId: k1, toAccountId: kb, amount: '5', currency: 'EUR', receivedAmount: '30', receivedCurrency: 'BRL', date: D(21), description: 'x' }),
  crossIntoBenefit: await h.api.post('/transactions/transfer', { fromAccountId: bank, toAccountId: kb, amount: '5', currency: 'EUR', receivedAmount: '30', receivedCurrency: 'BRL', date: D(21), description: 'x' }),
  negativeAmountTransfer: await h.api.post('/transactions/transfer', { fromAccountId: bank, toAccountId: k1, amount: '-5', currency: 'EUR', date: D(21), description: 'x' }),
  feeFromBenefit: await h.api.post('/transactions/transfer', { fromAccountId: k1, toAccountId: bank, amount: '0.01', feeAmount: '5', feeCategoryId: h.expCat, currency: 'EUR', date: D(21), description: 'x' }),
  topUpOnBank: await h.api.post(`/benefit-cards/${bank}/top-ups`, { amount: '5', date: D(21) }),
  otherWithBenefit: await buy(k1, '20', D(21), { otherPayment: { accountId: k2, amount: '5' } }),
  otherEqualTotal: await buy(k1, '20', D(21), { otherPayment: { accountId: bank, amount: '20' } }),
  otherBRL: await buy(k1, '20', D(21), { otherPayment: { accountId: await h.account('b-brl', { currency: 'BRL', openingBalance: '0' }), amount: '5' } }),
  zeroTopUp: await top(k1, '0', D(21)),
  badDate: await top(k1, '5', '2027-02-30'),
};
for (const [k, r] of Object.entries(attempts)) R.log(`  ${k}: ${r.status} ${r.status >= 400 ? (r.json?.detail ?? '') : ''}`);
R.check('all refused except none', [], Object.entries(attempts).filter(([, r]) => r.status < 400).map(([k]) => k));
const after = await accounts(); delete after[Object.keys(after).find((id) => !(id in JSON.parse(before)))];
R.check('balances unchanged by refused attempts', JSON.parse(before), after);

R.section('reversal limits and ordering');
R.check('reversal before purchase date refused', 400, (await rev(k1, p1, '1.00', D(9))).status);
R.check('reversal above card part refused (40-15=25 left)', 400, (await rev(k1, p1, '25.01', D(22))).status);
const rs = await Promise.all(Array.from({ length: 10 }, () => rev(k1, p1, '25.00', D(22))));
R.check('10 concurrent full remaining reversals without key: exactly one', 1, rs.filter((r) => r.status === 201).length);
R.check('purchase with active reversals cannot be cancelled', 400, (await h.api.del(`/transactions/${p1}`, { reason: 'tentar' })).status);
R.check('reversing a reversal refused', 400, (await rev(k1, rs.find((r) => r.status === 201).json.id, '1', D(23))).status);
R.check('reversal through another card refused', 404, (await rev(k2, p3, '1', D(23))).status);
const cr = await h.post('/transactions/income', { accountId: bank, categoryId: h.incCat, amount: '100.00', currency: 'EUR', date: D(24), description: 'reembolso em dinheiro' });
let r = await h.api.post('/refunds/links', { creditTransactionId: cr.id, allocations: [{ expenseTransactionId: p2, amount: '90.00' }] }); R.check('link 90 of 100 to benefit purchase', 201, r.status);
R.check('reversal + links never exceed gross: reversal 10.01 refused', 400, (await rev(k2, p2, '10.01', D(25))).status);
R.check('reversal of the last 10 accepted', 201, (await rev(k2, p2, '10.00', D(25))).status);

R.section('idempotency');
const t = await Promise.all(Array.from({ length: 12 }, () => top(k3, '7.00', D(25), 'meal-key-000001')));
R.check('12 concurrent top-ups same key: one movement', [1, 1], [new Set(t.map((x) => x.json?.id)).size, t.filter((x) => x.json && x.json.replayed === false).length]);
R.check('same key other amount -> 409', 409, (await top(k3, '8.00', D(25), 'meal-key-000001')).status);
R.check('same key other card -> 409', 409, (await top(k2, '7.00', D(25), 'meal-key-000001')).status);
R.check('same key used for a purchase -> 409', 409, (await buy(k3, '7.00', D(25), { idempotencyKey: 'meal-key-000001' })).status);
const pk = await buy(k3, '3.00', D(26), { idempotencyKey: 'meal-key-000002' });
await h.ok('DELETE', `/transactions/${pk.json.id}`, { reason: 'anulada' });
r = await buy(k3, '3.00', D(26), { idempotencyKey: 'meal-key-000002' }); R.log(`  retry with the key of a cancelled purchase: ${r.status} ${r.json?.detail ?? ''}`);
const dup1 = await top(k3, '1.00', D(26)), dup2 = await top(k3, '1.00', D(26));
R.check('without key two equal top-ups are two movements (accepted risk, ADR-0017)', true, dup1.json.id !== dup2.json.id);

R.section('expected recurring top-ups (calendar), day 31, with controlled clock');
setClock('2027-04-15T12:00:00Z'); await h.relogin();
const cal = await h.get('/calendar?from=2027-01-01&to=2027-05-31&source=BENEFIT_TOPUP');
for (const e of cal.events) R.log(`  ${e.date} ${e.title.replace('Carregamento previsto — ', '')} ${e.status} amount ${e.amount} outstanding ${e.outstanding}`);
const ev = (date, name) => cal.events.find((e) => e.date === date && e.title.endsWith(name));
R.check('VR-1 day 31: Jan31, Feb28, Mar31, Apr30', ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30', '2027-05-31'], cal.events.filter((e) => e.title.endsWith('VR-1')).map((e) => e.date));
R.check('VR-1 March received 120 of 120 -> PAID; April forecast; February overdue', ['PAID', 'FORECAST', 'OVERDUE'], [ev('2027-03-31', 'VR-1').status, ev('2027-04-30', 'VR-1').status, ev('2027-02-28', 'VR-1').status]);
R.check('VA-2 March: load 250 -> PAID', 'PAID', ev('2027-03-05', 'VA-2').status);
R.check('benefit top-ups never in money to pay', [], cal.totalsByCurrency);
R.check('dashboard upcoming does not list top-ups', 0, (await h.get('/dashboard/summary')).upcoming.items.filter((i) => i.kind === 'BENEFIT_TOPUP').length);
setClock(''); await h.relogin();

R.section('recurrence assigned to a benefit card account');
const rr = await h.api.post('/recurring', { name: 'Refeitorio mensal', accountId: k1, categoryId: h.expCat, expectedAmount: '40.00', currency: 'EUR', frequency: 'MONTHLY', startDate: '2026-12-01', dayOfMonth: 1 });
R.log(`  create: ${rr.status}`);
const up = (await h.get('/dashboard/summary')).upcoming;
R.log(`  dashboard upcoming totals: ${JSON.stringify(up.totalByCurrency)} items: ${up.items.map((i) => `${i.kind}:${i.label}:${i.amount}`).join(', ')}`);

R.section('cancel top-up after spending; archive');
const k4 = await mk('VR-4', {});
const tu = await top(k4, '50.00', D(1)); await buy(k4, '45.00', D(2));
await h.ok('DELETE', `/transactions/${tu.json.id}`, { reason: 'carregamento errado' });
R.check('negative balance is shown, not hidden (accepted risk)', '-45.00', n((await accounts())[k4]));
await h.post(`/benefit-cards/${k4}/archive`);
for (const [label, x] of [['top-up', await top(k4, '1', D(3))], ['purchase', await buy(k4, '1', D(3))]]) R.check(`archived benefit card refuses ${label}`, 400, x.status);
R.done();
