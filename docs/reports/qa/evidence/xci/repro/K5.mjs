// K5 (XCI-012): generating charges while the rule is being edited can leave two charges in one month, or charges on a paused rule.
// usage: node K5.mjs <apiBaseUrl>   (fresh empty database). Verdict uses GET /recurring and /calendar; read-only SQL on my own database gives full counts.
import { hardTimeout, base, must, setup, bankAccount, out, sql, finish } from '../lib/h.mjs';
hardTimeout(140_000);
const { c, expense } = await setup(base(), 'k5');
const acc = await bankAccount(c, 'Banco');
let n = 0;
const mk = async () => must(await c.post('/recurring', { name: `Regra ${++n}`, categoryId: expense, accountId: acc, expectedAmount: '30.00', currency: 'EUR', frequency: 'MONTHLY', dayOfMonth: 28, startDate: '2026-11-28' }));
const rows = (id) => sql(`select "dueDate"||' '||status from expected_charges where "ruleId"='${id}' order by "dueDate"`).split('\n').filter(Boolean);
const doubled = (list) => { const m = {}; for (const r of list) m[r.slice(0, 7)] = (m[r.slice(0, 7)] ?? 0) + 1; return Object.values(m).filter((v) => v > 1).length; };
const patch = (id, b) => c.patch(`/recurring/${id}`, b);
const gen = (id) => c.post(`/recurring/${id}/generate`, {});
// Removing future rows through the API (pause + resume) gives generate something to write, as the periodic top-up does when a new period comes in.
const results = {};
async function variant(label, ops, { prepare, trials = 20 } = {}) {
  let dbl = 0, paused = 0, errors = 0; let sample;
  for (let i = 0; i < trials; i++) {
    const rule = await mk();
    if (prepare) await prepare(rule.id);
    const rs = await Promise.all(ops(rule.id));
    errors += rs.filter((r) => r.status >= 300).length;
    const state = must(await c.get('/recurring')).find((r) => r.id === rule.id);
    const list = rows(rule.id);
    const d = doubled(list) > 0, p = !state.isActive && list.some((r) => r.endsWith('EXPECTED'));
    if (d) dbl++; if (p) paused++;
    if ((d || p) && !sample) sample = { id: rule.id, isActive: state.isActive, dayOfMonth: state.dayOfMonth, charges: list, nextChargesFromApi: state.nextCharges.map((x) => x.dueDate) };
  }
  results[label] = { doubleMonth: `${dbl}/${trials}`, chargesOnPausedRule: `${paused}/${trials}`, httpErrors: errors };
  out(label, results[label]); if (sample) out('  sample', sample);
  return { dbl, paused, sample };
}
const all = [];
all.push(await variant('V1 PATCH day 28->10 + POST generate', (id) => [patch(id, { dayOfMonth: 10 }), gen(id)]));
all.push(await variant('V2 PATCH day 28->10 + 6 x POST generate', (id) => [gen(id), gen(id), gen(id), patch(id, { dayOfMonth: 10 }), gen(id), gen(id), gen(id)]));
all.push(await variant('V3 PATCH pause + 6 x POST generate', (id) => [gen(id), gen(id), gen(id), patch(id, { isActive: false }), gen(id), gen(id), gen(id)]));
all.push(await variant('V4 web-reachable: two PATCHes with different days (10 and 15)', (id) => [patch(id, { dayOfMonth: 10 }), patch(id, { dayOfMonth: 15 })]));
all.push(await variant('V5 web-reachable: PATCH day + PATCH pause', (id) => [patch(id, { dayOfMonth: 10 }), patch(id, { isActive: false })]));
all.push(await variant('V6 web-reachable: PATCH pause + PATCH day (other order)', (id) => [patch(id, { isActive: false }), patch(id, { dayOfMonth: 10 })]));
const ctl = await variant('CONTROL sequential edit, generate, pause, generate', () => [], { prepare: async (id) => { must(await patch(id, { dayOfMonth: 10 })); must(await gen(id)); must(await patch(id, { isActive: false })); must(await gen(id)); }, trials: 5 });
// Does the leftover reach the screens, and can it be removed?
const dblSample = all.map((a) => a.sample).find((s) => s && doubled(s.charges) > 0);
if (dblSample) {
  const month = dblSample.charges.map((r) => r.slice(0, 7)).find((m, i, a) => a.indexOf(m) !== i);
  const last = new Date(Date.UTC(+month.slice(0, 4), +month.slice(5, 7), 0)).getUTCDate();
  const cal = must(await c.get(`/calendar?from=${month}-01&to=${month}-${last}`)).events.filter((e) => e.id.includes(dblSample.id));
  out('calendar for the doubled month', cal.map((e) => [e.date, e.amount, e.status]));
  must(await gen(dblSample.id)); must(await patch(dblSample.id, { toleranceDays: 6 }));
  out('after generate again + unrelated edit: months still doubled', doubled(rows(dblSample.id)));
  must(await patch(dblSample.id, { dayOfMonth: 20 }));
  out('after changing the day again (sequential): months doubled', doubled(rows(dblSample.id)));
}
const pausedSample = all.map((a) => a.sample).find((s) => s && !s.isActive);
if (pausedSample) {
  const cal = must(await c.get('/calendar?from=2026-12-01&to=2027-02-28')).events.filter((e) => e.id.includes(pausedSample.id));
  out('calendar entries of a PAUSED rule with leftover charges', cal.map((e) => [e.date, e.status]));
  must(await patch(pausedSample.id, { isActive: true })); must(await patch(pausedSample.id, { isActive: false }));
  out('after resume + pause (sequential): EXPECTED rows left', rows(pausedSample.id).filter((r) => r.endsWith('EXPECTED')).length);
}
const bad = all.some((a) => a.dbl || a.paused);
finish(bad, JSON.stringify(results));
