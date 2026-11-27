// FIN-006: impossible / non-civil dates are accepted and silently moved to another day or month.
// usage: node FIN-006.mjs <apiBase>
import { household, check, finish } from './_lib.mjs';
const { api, cat, account } = await household();
const acc = await account('Conta');
let n = 0;
const observed = {};
for (const date of ['2025-02-30', '2025-02-29', '2025-04-31', '2025-01-31T23:30:00-03:00', '2025-03-01T00:30:00+01:00', '2025', '2025-001', '2025-01-01T24:00']) {
  const description = `data ${n++}`;
  const r = await api.raw('POST', '/transactions/expense', { accountId: acc, categoryId: cat('Outros / Diversos'), amount: '10.00', currency: 'EUR', date, description });
  const stored = r.status < 300 ? (await api.ok('GET', `/transactions?search=${encodeURIComponent(description)}`)).items[0].date : null;
  observed[date] = r.status < 300 ? `201 stored as ${stored}` : `${r.status}`;
}
for (const [date, o] of Object.entries(observed)) {
  const impossible = /^2025-(02-29|02-30|04-31)$|^2025$|^2025-001$/.test(date);
  const wanted = impossible ? '400' : null;
  if (wanted) check(`${date} is refused`, wanted, o);
}
check('an offset date-time keeps its civil day (or is refused)', true, ['400', '201 stored as 2025-01-31'].includes(observed['2025-01-31T23:30:00-03:00']));
check('an offset date-time keeps its civil day (or is refused), positive offset', true, ['400', '201 stored as 2025-03-01'].includes(observed['2025-03-01T00:30:00+01:00']));
finish();
