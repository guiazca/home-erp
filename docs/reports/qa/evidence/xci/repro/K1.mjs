// K1 (XCI-008): parallel creation requests produce duplicate active recurrences.
// usage: node K1.mjs <apiBaseUrl>   (fresh empty database)
import { hardTimeout, base, must, setup, bankAccount, out, finish } from '../lib/h.mjs';
hardTimeout();
const { c, expense } = await setup(base(), 'k1');
const acc = await bankAccount(c, 'Banco');
const body = (name) => ({ name, categoryId: expense, accountId: acc, expectedAmount: '30.00', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 28, startDate: '2026-11-28' });
const rulesNamed = async (name) => must(await c.get('/recurring')).filter((r) => r.name === name && r.isActive);
// CONTROL: sequential duplicate is refused.
must(await c.post('/recurring', body('Controlo')));
const seq = await c.post('/recurring', body('Controlo'));
out('CONTROL sequential second request', [seq.status, seq.json?.detail]);
async function run(parallel, trials) {
  let dupTrials = 0; const detail = [];
  for (let i = 0; i < trials; i++) {
    const name = `Internet ${parallel}-${i}`;
    const rs = await Promise.all(Array.from({ length: parallel }, () => c.post('/recurring', body(name))));
    const active = await rulesNamed(name);
    detail.push({ created201: rs.filter((r) => r.status === 201).length, conflict409: rs.filter((r) => r.status === 409).length, other: rs.filter((r) => ![201, 409].includes(r.status)).map((r) => r.status), activeRules: active.length });
    if (active.length > 1) dupTrials++;
  }
  out(`${parallel} parallel requests, ${trials} trials`, detail);
  out(`${parallel} parallel: trials with duplicates`, `${dupTrials} of ${trials}`);
  return dupTrials;
}
const two = await run(2, 10);
const ten = await run(10, 5);
const name = 'Internet 10-0';
const dup = await rulesNamed(name);
out('next charges per duplicate rule', dup.slice(0, 3).map((r) => r.nextCharges.map((x) => `${x.dueDate} ${x.expectedAmount}`)));
const cal = must(await c.get('/calendar?from=2026-11-01&to=2026-11-30'));
const mine = cal.events.filter((e) => e.title === name);
out('calendar events with that title in November', { events: mine.length, amounts: mine.map((e) => e.amount), totalsByCurrency: cal.totalsByCurrency });
// Workaround: pause the extra ones (removes their expected charges).
for (const r of dup.slice(1)) must(await c.patch(`/recurring/${r.id}`, { isActive: false }));
out('after pausing the extras', (await rulesNamed(name)).length);
finish(two + ten > 0, `2 parallel: duplicates in ${two}/10 trials; 10 parallel: ${ten}/5 trials`);
