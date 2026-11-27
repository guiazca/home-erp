// R4: a paid contract bill still counts as committed and raises a "did not arrive" alert.
// Fresh empty database; API with the clock shim (XFD_CLOCK_FILE, see _lib.setToday).
import { boot, setup, setToday, verdicts, control } from './_lib.mjs';
const fs = await import('node:fs');
fs.writeFileSync(process.env.XFD_CLOCK_FILE ?? new URL('../clock.txt', import.meta.url).pathname, '2026-03-03T12:00:00.000Z\n');
const api = await setup(boot());
await setToday(api, '2026-03-03');
const acc = await api.account('Conta');
const provider = await api.provider('Fornecedor');
async function scenario(name) {
  const category = await api.category(`Cat ${name}`);
  const contract = (await api.post('/contracts', { providerId: provider, name, contractedAmount: '39.90', priceType: 'FIXED', categoryId: category, currency: 'EUR', startDate: '2026-01-01' })).id;
  const rule = (await api.post('/recurring', { name, categoryId: category, contractId: contract, currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 10, startDate: '2026-03-01', expectedAmount: '39.90', toleranceDays: 5 })).id;
  await api.put('/budgets/limits', { month: '2026-03-01', categoryId: category, currency: 'EUR', plannedAmount: '50.00' });
  return { name, category, contract, rule };
}
const line = async (s) => (await api.get('/budgets/status?month=2026-03-01')).byCurrency[0].lines.find((l) => l.categoryId === s.category);
const events = async (s) => (await api.get('/calendar?from=2026-03-01&to=2026-03-31')).events.filter((e) => e.id.startsWith(`recurring:${s.rule}:`) || e.title.endsWith(s.name));
const show = (l) => `planned=${l.planned} spent=${l.spent} committed=${l.committed} availableAfterCommitted=${l.availableAfterCommitted}`;
const pay = async (s) => {
  const bill = await api.post('/bills', { providerId: provider, contractId: s.contract, periodStart: '2026-02-01', periodEnd: '2026-02-28', issueDate: '2026-03-01', dueDate: '2026-03-10', totalAmount: '39.90', currency: 'EUR' });
  const debit = await api.expense(acc, s.category, '39.90', '2026-03-10', `debito ${s.name}`);
  await api.post(`/bills/${bill.id}/payments`, { transactionId: debit });
  return { bill, debit };
};

const A = await scenario('Internet (so fatura)');
const B = await scenario('Controlo (cobranca ligada)');
const chargeB = (await events(B)).find((e) => e.expectedChargeId).expectedChargeId;
await setToday(api, '2026-03-10');
await pay(A);
const bPaid = await pay(B);
await api.post(`/recurring/charges/${chargeB}/match`, { transactionId: bPaid.debit });

const a = await line(A), b = await line(B);
console.log('A bill paid  :', show(a));
console.log('B + matched  :', show(b));
const evA = await events(A);
console.log('A calendar   :', evA.map((e) => `${e.source}:${e.date}:${e.status}${e.expectedChargeId ? '(actionable)' : ''}`).join(' '));
control('matched charge leaves committed', b.committed === '0.000000' && b.availableAfterCommitted === '10.100000', show(b));
const actionable = evA.some((e) => e.expectedChargeId);

await setToday(api, '2026-03-20');
const checks = await api.post('/inbox/run-checks');
const inbox = await api.get('/inbox');
const alertA = inbox.filter((i) => i.kind === 'MISSING_CHARGE' && i.title.startsWith(A.name));
const alertB = inbox.filter((i) => i.kind === 'MISSING_CHARGE' && i.title.startsWith(B.name));
console.log(`run-checks ${JSON.stringify(checks)}`);
console.log(`A alerts: ${alertA.map((i) => `${i.title} | ${i.description}`)}; B alerts: ${alertB.length}`);
console.log('A budget after the check:', show(await line(A)));
console.log('A calendar after the check:', (await events(A)).map((e) => `${e.source}:${e.date}:${e.status}${e.expectedChargeId ? '(actionable)' : ''}`).join(' '));
control('no alert for the matched one', alertB.length === 0, String(alertB.length));
// API-only way out: the charge id is still listed by GET /recurring.
const open = (await api.get('/recurring')).find((r) => r.id === A.rule).nextCharges.find((c) => c.dueDate === '2026-03-10');
const debitA = (await api.get('/transactions?search=debito%20Internet')).items[0].id;
const m = await api.raw('POST', `/recurring/charges/${open.id}/match`, { transactionId: debitA });
const stillOpen = (await api.get('/inbox')).filter((i) => i.kind === 'MISSING_CHARGE' && i.title.startsWith(A.name)).length;
console.log(`API workaround: GET /recurring shows ${open.status}; match -> ${m.status}; alerts left=${stillOpen}; calendar offers action before check: ${actionable}`);

verdicts([
  ['R4-committed', a.committed === '39.900000', `bill fully paid, yet ${show(a)}`],
  ['R4-alert', alertA.length === 1, `${alertA.length} "did not arrive" alert(s) for a paid bill`],
]);
