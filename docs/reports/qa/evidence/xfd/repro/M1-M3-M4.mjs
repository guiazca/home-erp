// M1 / M3 / M4: transfers with a fee, and same-named accounts. Fresh empty database.
import { boot, setup, micro, fmt, verdicts, control } from './_lib.mjs';
const base = boot();
const api = await setup(base);
const ana = await api.person('Ana QA');
const rui = await api.person('Rui QA');
const fees = await api.category('Tarifas QA');
const food = await api.category('Mercado QA');
const anaAcc = await api.account('Conta Ana', { holderPersonId: ana });
const anaSav = await api.account('Poupanca Ana', { holderPersonId: ana, type: 'SAVINGS' });
const ruiAcc = await api.account('Conta Rui', { holderPersonId: rui });
const ruiBrl = await api.account('Conta Rui BRL', { holderPersonId: rui, currency: 'BRL' });
const transfer = (from, to, amount, date, description, extra = {}) => api.post('/transactions/transfer', { fromAccountId: from, toAccountId: to, amount, currency: 'EUR', date, description, ...extra });
const withFee = { feeAmount: '2.50', feeCategoryId: fees };
const byPerson = (r) => Object.fromEntries(r.expensesByPerson.map((p) => [p.personId === ana ? 'ana' : p.personId === rui ? 'rui' : String(p.personId), p.total]));
const report = (month, holder) => api.get(`/reports/monthly?month=${month}-01${holder ? `&holderPersonId=${holder}` : ''}`);

// Control months: same holder with fee, different holders without fee.
await transfer(anaAcc, anaSav, '1000', '2026-01-10', 'Mesmo titular com tarifa', withFee);
let r = await report('2026-01');
control('same holder + fee', r.expenses === '2.500000' && byPerson(r).ana === '2.500000' && !byPerson(r).rui, JSON.stringify(byPerson(r)));
await transfer(anaAcc, ruiAcc, '1000', '2026-02-10', 'Sem tarifa');
r = await report('2026-02');
control('different holders, no fee', r.expenses === '0.000000' && r.expensesByPerson.length === 0, JSON.stringify(r.expensesByPerson));

// M1 same currency: oracle = the fee belongs to the payer only (ADR-0024 D15).
await transfer(anaAcc, ruiAcc, '1000', '2026-03-10', 'Entre titulares com tarifa', withFee);
await api.expense(ruiAcc, food, '50', '2026-03-11');
r = await report('2026-03');
const oracle = { ana: fmt(micro('2.50')), rui: fmt(micro('50')) };
const got = byPerson(r);
console.log('M1 same-ccy total', r.expenses, 'byPerson', JSON.stringify(got), 'oracle', JSON.stringify(oracle));
const sum = r.expensesByPerson.reduce((a, p) => a + micro(p.total), 0n);
console.log('M1 sum(byPerson)=', fmt(sum), 'category rows', JSON.stringify(r.expensesByCategory.map((c) => [c.name, c.total])));
for (const [who, id] of [['ana', ana], ['rui', rui]]) {
  const v = await report('2026-03', id);
  console.log(`M1 person view ${who}: expenses=${v.expenses} byPerson=${JSON.stringify(byPerson(v))}`);
}
const m1 = got.ana !== oracle.ana || got.rui !== oracle.rui;
const totalRight = r.expenses === fmt(micro('52.50')) && sum === micro('52.50');

// M1 cross currency (EUR -> BRL) with fee.
await transfer(anaAcc, ruiBrl, '500', '2026-04-10', 'Cambio com tarifa', { ...withFee, receivedAmount: '3100', receivedCurrency: 'BRL' });
r = await report('2026-04');
console.log('M1 cross-ccy total', r.expenses, 'byPerson', JSON.stringify(byPerson(r)));

// M3: transaction list.
const list = async (month) => (await api.get(`/transactions?from=${month}-01&to=${month}-28&kind=TRANSFER`)).items[0];
const noFee = await list('2026-02');
const fee = await list('2026-03');
const fx = await list('2026-04');
control('list: transfer without fee shows principal', noFee.amount === '1000.000000' && noFee.category === null, `${noFee.amount} ${JSON.stringify(noFee.category)}`);
for (const [n, t] of [['same-ccy', fee], ['cross-ccy', fx]]) console.log(`M3 ${n}: amount=${t.amount} ${t.currency} category=${t.category?.name} accounts=${JSON.stringify(t.accounts.map((a) => [a.name, a.amount]))}`);
const m3 = fee.amount === '2.500000' && fee.category?.name === 'Tarifas QA';

// M4: two accounts with the same name.
const twinA = await api.account('Conta a ordem', { holderPersonId: ana });
const twinB = await api.account('Conta a ordem', { holderPersonId: rui });
await transfer(twinA, twinB, '300', '2026-05-10', 'Entre contas homonimas');
await transfer(anaAcc, ruiAcc, '301', '2026-05-11', 'Entre nomes diferentes');
await transfer(twinA, twinB, '302', '2026-05-12', 'Homonimas com tarifa', withFee);
const twinBrl = await api.account('Conta a ordem', { holderPersonId: rui, currency: 'BRL' });
await transfer(twinA, twinBrl, '100', '2026-05-13', 'Homonimas EUR-BRL', { receivedAmount: '620', receivedCurrency: 'BRL' });
const csv = await api.get('/reports/export/transactions?month=2026-05-01&mode=simple').catch(() => null);
const exp = await api.raw('GET', '/reports/export/transactions?month=2026-05-01&mode=simple');
const text = csv ?? exp.text;
console.log('M4 simple CSV:\n' + text.trim());
const rows = Object.fromEntries(text.trim().split(/\r\n/).slice(1).map((l) => l.split(',')).map((c) => [c[3], { to: c[8], toAmount: c[9], toCcy: c[10] }]));
control('csv: different names has destination', rows['Entre nomes diferentes'].to === 'Conta Rui' && rows['Entre nomes diferentes'].toAmount === '301', JSON.stringify(rows['Entre nomes diferentes']));
const m4 = rows['Entre contas homonimas'].to === '';

verdicts([
  ['M1', m1, `expected ${JSON.stringify(oracle)}, got ${JSON.stringify(got)}; household total correct=${totalRight}`],
  ['M3', m3, `list amount=${fee.amount} category=${fee.category?.name} for a 1000.00 transfer`],
  ['M4', m4, `destination='${rows['Entre contas homonimas'].to}' amount='${rows['Entre contas homonimas'].toAmount}'`],
]);
