// UI-016 (WCAG 1.4.3): text of archived accounts/cards is drawn with opacity .7 and falls below 4.5:1.
import { run, setup, browser, open, finish } from './_common.mjs';
import { readFileSync } from 'node:fs';
const CHECK = readFileSync(new URL('../lib/a11y.js', import.meta.url), 'utf8');
run(async () => {
  const { must, account } = await setup();
  const card = await must('POST', '/cards', { name: 'Cartão Repro', currency: 'EUR', closingDay: 25, dueDay: 8, creditLimit: '500.00' });
  await must('POST', `/accounts/${account.id}/archive`); await must('POST', `/cards/${card.id}/archive`);
  const b = await browser(); const out = {};
  for (const theme of ['light', 'dark']) for (const p of ['/contas', '/cartoes']) { await b.theme(theme); await open(b, p); out[`${theme} ${p}`] = (await b.evaluate(CHECK)).textFailures.map((f) => ({ sample: f.sample, ratio: f.ratio, opacity: f.opacity })); }
  await finish(b, Object.values(out).some((v) => v.some((f) => f.opacity < 1)), out);
});
