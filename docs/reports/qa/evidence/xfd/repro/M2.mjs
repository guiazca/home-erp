// M2: provider bill history capped at 36 returns the oldest ones. Fresh empty database.
import { boot, setup, verdicts, control } from './_lib.mjs';
const api = await setup(boot());
const bill = (providerId, i, extra = {}) => {
  const y = 2023 + Math.floor(i / 12), m = String((i % 12) + 1).padStart(2, '0');
  return api.post('/bills', { providerId, periodStart: `${y}-${m}-01`, periodEnd: `${y}-${m}-28`, issueDate: `${y}-${m}-28`, dueDate: `${y}-${m}-28`, totalAmount: `${100 + i}.00`, currency: 'EUR', ...extra });
};
const seed = async (name, n) => { const p = await api.provider(name); for (let i = 0; i < n; i++) await bill(p, i); return p; };
const months = (h) => h.map((b) => b.periodEnd.slice(0, 7));

const at36 = months(await api.get(`/bills/history/${await seed('Controlo 36', 36)}`));
control('36 bills: all returned', at36.length === 36 && at36[0] === '2023-01' && at36.at(-1) === '2025-12', `${at36.length} ${at36[0]}..${at36.at(-1)}`);

const p = await seed('Quarenta faturas', 40); // 2023-01 .. 2026-04
const h = await api.get(`/bills/history/${p}`);
const m = months(h);
const missing = ['2026-01', '2026-02', '2026-03', '2026-04'].filter((x) => !m.includes(x));
console.log(`40 bills: returned ${m.length}, ${m[0]}..${m.at(-1)}; newest missing: ${missing.join(',')}; last total shown ${h.at(-1).totalAmount} (newest saved: 139.00)`);
// A newly saved bill never shows up.
await bill(p, 40);
const after = months(await api.get(`/bills/history/${p}`));
console.log(`after saving 2026-05: present=${after.includes('2026-05')}`);
verdicts([['M2', missing.length > 0 && !after.includes('2026-05'), `history ends at ${m.at(-1)}; ${missing.length} newest hidden`]]);
