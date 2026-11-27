// M6: impossible / offset date-times are accepted and move to another civil day. Fresh empty database.
import { boot, setup, verdicts, control } from './_lib.mjs';
const api = await setup(boot());
const acc = await api.account('Conta'); const acc2 = await api.account('Conta 2');
const cat = await api.category('Cat'); const inc = await api.category('Rec', 'INCOME');
const prov = await api.provider('Fornecedor');
const inputs = ['2026-02-28', '2026-02-30', '2026-02-29', '2026-04-31', '2026-01-31T23:30:00-03:00', '2026-03-01T00:30:00+01:00', '2026-13-01', '2026-02-32', 'nao-e-data'];
const find = async (desc) => (await api.get(`/transactions?search=${encodeURIComponent(desc)}`)).items[0]?.date;
const routes = {
  expense: async (d, k) => ({ r: await api.raw('POST', '/transactions/expense', { accountId: acc, categoryId: cat, amount: '1.00', currency: 'EUR', date: d, description: `exp-${k}-z` }), read: () => find(`exp-${k}-z`) }),
  income: async (d, k) => ({ r: await api.raw('POST', '/transactions/income', { accountId: acc, categoryId: inc, amount: '1.00', currency: 'EUR', date: d, description: `inc-${k}-z` }), read: () => find(`inc-${k}-z`) }),
  transfer: async (d, k) => ({ r: await api.raw('POST', '/transactions/transfer', { fromAccountId: acc, toAccountId: acc2, amount: '1.00', currency: 'EUR', date: d, description: `trf-${k}-z` }), read: () => find(`trf-${k}-z`) }),
};
const accepted = [];
for (const [name, call] of Object.entries(routes)) {
  let k = 0;
  for (const d of inputs) {
    const { r, read } = await call(d, k++);
    const stored = r.status < 300 ? await read() : null;
    console.log(`${name.padEnd(9)} in=${d.padEnd(27)} -> ${r.status} stored=${stored ?? '-'}`);
    if (stored && stored !== d.slice(0, 10)) accepted.push(`${name}:${d}->${stored}`);
    if (d === '2026-02-28') control(`${name} plain date kept`, stored === d, stored);
  }
}
// Other routes.
const other = {};
const b = await api.raw('POST', '/bills', { providerId: prov, periodStart: '2026-02-01', periodEnd: '2026-02-30', issueDate: '2026-04-31', dueDate: '2026-03-31T22:00:00-03:00', totalAmount: '10.00', currency: 'EUR' });
other.bill = `${b.status} periodEnd=${b.json?.periodEnd?.slice(0, 10)} issue=${b.json?.issueDate?.slice(0, 10)} due=${b.json?.dueDate?.slice(0, 10)}`;
const rec = await api.raw('POST', '/recurring', { name: 'Rec data', currency: 'EUR', frequency: 'MONTHLY', startDate: '2027-02-30', expectedAmount: '5.00' });
other.recurring = `${rec.status} startDate=${rec.json?.startDate?.slice(0, 10)} dayOfMonth=${rec.json?.dayOfMonth}`;
const a = await api.raw('POST', '/accounts', { name: 'Conta data', kind: 'ASSET', type: 'CHECKING', currency: 'EUR', openingBalance: '0', openingBalanceDate: '2026-02-30' });
other.account = `${a.status} openingBalanceDate=${a.json?.openingBalanceDate?.slice(0, 10)}`;
await api.expense(acc, cat, '7.00', '2026-03-02', 'marcador-marco');
const rep = await api.raw('GET', '/reports/monthly?month=2026-02-30');
other.report = `${rep.status} month=2026-02-30 -> flow days ${JSON.stringify(rep.json?.dailyFlow?.map((x) => x.date))}`;
const lst = await api.raw('GET', '/transactions?from=2026-02-30&to=2026-03-02&search=marcador');
other.list = `${lst.status} from=2026-02-30 items=${lst.json?.items?.length}`;
for (const [k, v] of Object.entries(other)) console.log(`${k}: ${v}`);

// Strict route as a contrast.
const strict = await api.raw('GET', '/calendar?from=2026-02-30&to=2026-03-02');
control('calendar (strict validation) refuses 2026-02-30', strict.status === 400, String(strict.status));

// Card: closing day 10.
const card = await api.post('/cards', { name: 'Cartao', currency: 'EUR', closingDay: 10, dueDay: 20 });
const statementOf = async (date) => {
  const r = await api.raw('POST', '/transactions/expense', { cardId: card.id, categoryId: cat, amount: '1.00', currency: 'EUR', date, description: `card ${date}` });
  const list = await api.get(`/cards/${card.id}/statements`);
  const s = (list.items ?? list).find((x) => x.id === r.json.cardStatementId);
  const stored = await find(`card ${date}`);
  console.log(`card in=${date.padEnd(27)} stored=${stored} statement closes ${s?.closingDate?.slice(0, 10)}`);
  return { stored, closing: s?.closingDate?.slice(0, 10) };
};
const plain = await statementOf('2026-03-10');
const midnight = await statementOf('2026-03-10T00:00:00Z');
control('date-only on closing day stays in that statement', plain.closing === '2026-03-10' && midnight.closing === '2026-03-10', `${plain.closing} ${midnight.closing}`);
const noon = await statementOf('2026-03-10T12:00:00Z');
const sec = await statementOf('2026-03-10T00:00:01Z');
await api.post('/transactions/installment-purchase', { cardId: card.id, categoryId: cat, totalAmount: '30.00', installmentCount: 3, currency: 'EUR', purchaseDate: '2026-05-10T12:00:00Z', description: 'parcelada-hora' });
const inst = (await api.get('/transactions?search=parcelada-hora')).items.map((t) => `${t.date}(compra ${t.installment.purchaseDate})`).reverse();
console.log('installments bought 2026-05-10T12:00Z, installment dates:', inst.join(' '));
const cardDefect = noon.stored === '2026-03-10' && noon.closing === '2026-04-10';
verdicts([
  ['M6-dates', accepted.length > 0, `${accepted.length} silently moved: ${accepted.join('; ')}`],
  ['M6-card-closing', cardDefect, `dated ${noon.stored} but billed on statement ${noon.closing}`],
]);
