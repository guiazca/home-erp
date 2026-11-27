// UI-010: on phones (390 px) and at 821-900 px the amount column of the transaction list is outside the visible area,
// even with short names and descriptions.
import { run, setup, browser, open, finish } from './_common.mjs';
import { readFileSync } from 'node:fs';
const LAYOUT = readFileSync(new URL('../lib/layout.js', import.meta.url), 'utf8');
run(async () => {
  const { must, expense, account } = await setup();
  await must('POST', '/transactions/expense', { accountId: account.id, categoryId: expense[0].id, amount: '12.34', currency: 'EUR', date: '2026-11-10', description: 'Café' });
  const b = await browser(); const out = {};
  for (const w of [390, 860]) { await b.viewport(w, 800); await open(b, '/transacoes'); const m = await b.evaluate(LAYOUT); out[w] = m.tables[0] ?? { hiddenPx: 0, amountsOffscreen: 0 }; }
  await finish(b, out[390].amountsOffscreen > 0 || out[860].amountsOffscreen > 0, out);
});
