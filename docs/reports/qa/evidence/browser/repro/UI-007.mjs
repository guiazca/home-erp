// UI-007: the transaction list stops at 100 rows, without pagination or any notice (130 expenses created).
import { run, setup, browser, open, finish } from './_common.mjs';
run(async () => {
  const { must, expense, account } = await setup();
  await must('POST', '/transactions/expense', { accountId: account.id, categoryId: expense[0].id, amount: '1.00', currency: 'EUR', date: '2026-01-02', description: 'MAIS ANTIGA' });
  for (let i = 0; i < 129; i++) await must('POST', '/transactions/expense', { accountId: account.id, categoryId: expense[0].id, amount: '1.00', currency: 'EUR', date: '2026-11-10', description: `Linha ${i}` });
  const b = await browser(); await open(b, '/transacoes');
  await b.evaluate('window.scrollTo(0, document.body.scrollHeight)'); await b.sleep(800);
  const ui = await b.evaluate(`({ rows: document.querySelectorAll('main tbody tr').length, oldestReachable: document.body.innerText.includes('MAIS ANTIGA'), moreControls: [...document.querySelectorAll('main button, main a')].map((e) => e.textContent.trim()).filter((t) => /mais|seguinte|anterior|página|carregar/i.test(t)), notice: /a mostrar|últimos 100|há mais/i.test(document.querySelector('main').innerText) })`);
  await finish(b, ui.rows === 100 && !ui.oldestReachable && ui.moreControls.length === 0 && !ui.notice, { created: 130, ui });
});
