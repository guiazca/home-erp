// UI-020: with pt-PT format, several screens show raw ISO dates and dot decimals.
import { run, setup, browser, open, finish } from './_common.mjs';
run(async () => {
  const { must, expense, account } = await setup();
  await must('POST', '/exchange-rates', { fromCurrency: 'BRL', toCurrency: 'EUR', rate: '0.1650', referenceDate: '2026-11-01', source: 'Fonte sintética' });
  const brl = await must('POST', '/accounts', { name: 'Conta BR', kind: 'ASSET', type: 'CHECKING', currency: 'BRL', openingBalance: '100.00', openingBalanceDate: '2026-01-01' });
  const month = new Date().toISOString().slice(0, 7); void account;
  await must('POST', '/transactions/expense', { accountId: brl.id, categoryId: expense[0].id, amount: '10.00', currency: 'BRL', date: month + '-02', description: 'Despesa BR' });
  const b = await browser(); const out = {};
  for (const p of ['/cambio', '/relatorio', '/relatorio-anual']) { await open(b, p); out[p] = await b.evaluate(`({ isoDates: [...new Set(document.querySelector('main').innerText.match(/\\b20\\d\\d-\\d\\d-\\d\\d\\b/g) ?? [])].slice(0, 3), dotRate: /0\\.165/.test(document.querySelector('main').innerText) })`); }
  await finish(b, Object.values(out).some((v) => v.isoDates.length || v.dotRate), out);
});
