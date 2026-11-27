// UI-028: money is formatted through a JavaScript number (format.ts: Number(amount)), so very large stored amounts
// are DISPLAYED one cent off. The oracle is the exact decimal string stored by the API.
import { run, setup, browser, open, setField, finish } from './_common.mjs';
run(async () => {
  const { must, expense, account } = await setup();
  await must('POST', '/transactions/expense', { accountId: account.id, categoryId: expense[0].id, amount: '99999999999999.99', currency: 'EUR', date: '2026-11-10', description: 'GIGANTE' });
  const stored = (await must('GET', '/transactions?search=GIGANTE')).items[0].amount;
  const b = await browser(); await open(b, '/transacoes'); await setField(b, 'Pesquisar', 'GIGANTE'); await b.sleep(1500);
  const shown = await b.evaluate(`document.querySelector('main tbody tr td.num').textContent`);
  const [int, frac] = stored.split('.'); const exact = `${int},${frac.slice(0, 2)}`; const digits = shown.replace(/[^0-9,]/g, '');
  await finish(b, digits !== exact, { storedByApi: stored, expectedDigits: exact, shown });
});
