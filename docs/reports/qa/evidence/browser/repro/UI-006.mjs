// UI-006: with 40 supplier bills the screen shows the OLDEST 36; the newest ones cannot be seen or compared.
import { run, setup, browser, open, finish } from './_common.mjs';
run(async () => {
  const { must } = await setup();
  const prov = await must('POST', '/providers', { name: 'Fornecedor Repro', serviceType: 'electricity' });
  const months = Array.from({ length: 40 }, (_, i) => new Date(Date.UTC(2023, 7 + i, 1)).toISOString().slice(0, 7));
  for (const [i, m] of months.entries()) await must('POST', '/bills', { providerId: prov.id, periodStart: m + '-01', periodEnd: m + '-28', issueDate: m + '-28', dueDate: m + '-28', totalAmount: `${100 + i}.00`, currency: 'EUR' });
  const history = await must('GET', `/bills/history/${prov.id}`);
  const b = await browser(); await open(b, '/servicos');
  const ui = await b.evaluate(`({ rows: document.querySelector('main table tbody').rows.length, topRow: document.querySelector('main table tbody tr').cells[0].textContent, newestBillVisible: document.querySelector('main').innerText.includes('139,00'), compareOptions: document.querySelector('#cmp-a').options.length - 1 })`);
  await finish(b, !ui.newestBillVisible, { billsCreated: 40, newestPeriod: months.at(-1), apiReturns: history.length, apiNewestPeriod: history.at(-1).periodStart, ui });
});
